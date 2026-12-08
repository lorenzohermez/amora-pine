"""Tests du moteur d'Amora Pine (exécutables sans Pygame)."""

from __future__ import annotations

import os
import subprocess
import sys
from dataclasses import replace
from datetime import datetime
from itertools import combinations
from pathlib import Path

import pytest

import engine
from engine import (
    GameOverError,
    GameSession,
    Hypothesis,
    SecretError,
    all_placements,
    check_solution,
    format_game_code,
    generate_board,
    hidden_gems,
    is_deducible,
    mix_colors,
    normalize_seed,
    parse_game_code,
    probe_cell,
    random_seed,
    trace_ray,
    validate_placement,
)
from history import QueryKind
from models import (
    BASE_GEMS,
    GEM_SPECS,
    PORTS,
    Board,
    CellContent,
    CellShape,
    Coord,
    GameOptions,
    GameStatus,
    GemKind,
    IssueCode,
    NoteMark,
    Orientation,
    Piece,
    Pigment,
    WaveColor,
    shape_of,
)

ROOT = Path(__file__).resolve().parent.parent
ALL_OPTIONS = [GameOptions(diamond=d, black_body=n) for d in (False, True) for n in (False, True)]

BLUE = GemKind.BLUE_TRIANGLE
WHITE = GemKind.WHITE_TRIANGLE
RED = GemKind.RED_PARALLELOGRAM
YELLOW = GemKind.YELLOW_TRIANGLE
RHOMBUS = GemKind.WHITE_RHOMBUS
DIAMOND = GemKind.DIAMOND
BLACK = GemKind.BLACK_BODY


def piece(kind: GemKind, col: int, row: int, turns: int = 0, mirrored: bool = False) -> Piece:
    return Piece(kind, Coord(col, row), Orientation(turns, mirrored))


def board(*pieces: Piece) -> Board:
    return Board(tuple(pieces))


def answer(b: Board, entry: str) -> tuple[str | None, WaveColor | None]:
    result = trace_ray(b, entry).result
    return result.exit, result.color


def codes(pieces: list[Piece]) -> set[IssueCode]:
    return {issue.code for issue in validate_placement(pieces)}


# ----------------------------------------------------------------------- Couleurs

R, Y, B, W = Pigment.RED, Pigment.YELLOW, Pigment.BLUE, Pigment.WHITE


@pytest.mark.parametrize(
    "pigments, expected",
    [
        ((), WaveColor.TRANSPARENT),
        ((R,), WaveColor.RED),
        ((Y,), WaveColor.YELLOW),
        ((B,), WaveColor.BLUE),
        ((W,), WaveColor.WHITE),
        ((R, W), WaveColor.PINK),
        ((Y, W), WaveColor.LIGHT_YELLOW),
        ((B, W), WaveColor.LIGHT_BLUE),
        ((R, Y), WaveColor.ORANGE),
        ((R, B), WaveColor.VIOLET),
        ((Y, B), WaveColor.GREEN),
        ((R, Y, W), WaveColor.LIGHT_ORANGE),
        ((R, B, W), WaveColor.LIGHT_VIOLET),
        ((Y, B, W), WaveColor.LIGHT_GREEN),
        ((R, Y, B), WaveColor.BLACK),
        ((R, Y, B, W), WaveColor.GRAY),
    ],
)
def test_color_mix(pigments: tuple[Pigment, ...], expected: WaveColor) -> None:
    assert mix_colors(pigments) is expected
    assert mix_colors(reversed(pigments)) is expected
    assert mix_colors(pigments + pigments) is expected  # un second contact ne compte pas


def test_color_table_covers_every_combination() -> None:
    colors = {mix_colors(c) for n in range(5) for c in combinations(Pigment, n)}
    assert colors == set(WaveColor)


# ----------------------------------------------------------------------- Géométrie


@pytest.mark.parametrize(
    "kind, area, orientations",
    [(BLUE, 4, 4), (WHITE, 4, 4), (RED, 2, 4), (YELLOW, 2, 4), (RHOMBUS, 2, 1),
     (DIAMOND, 1, 4), (BLACK, 2, 2)],
)
def test_tangram_shapes(kind: GemKind, area: int, orientations: int) -> None:
    cells = shape_of(kind, Orientation()).cells
    assert sum(1.0 if part is CellShape.FULL else 0.5 for *_, part in cells) == area
    distinct = {shape_of(kind, Orientation(t, m)).cells for t in range(4) for m in (False, True)}
    assert len(distinct) == orientations


def test_orientation_operations() -> None:
    start = Orientation()
    assert start.rotated().rotated().rotated().rotated() == start
    for turns in range(4):
        for mirrored in (False, True):
            orientation = Orientation(turns, mirrored)
            assert orientation.flipped().flipped() == orientation
            before = shape_of(RED, orientation)
            after = shape_of(RED, orientation.flipped())
            expected = {(before.width - 1 - x, y, p.mirrored()) for x, y, p in before.cells}
            assert set(after.cells) == expected


def test_port_labels() -> None:
    assert len(PORTS) == 36
    assert [p.label for p in PORTS] == [str(n) for n in range(1, 19)] + list("ABCDEFGHIJKLMNOPQR")


def test_cell_labels() -> None:
    assert Coord(0, 0).label == "A1"
    assert Coord(3, 4).label == "E4"
    assert Coord(9, 7).label == "H10"
    with pytest.raises(ValueError):
        _ = Coord(10, 0).label


# ----------------------------------------------------------------------- Ondes


@pytest.mark.parametrize(
    "entry, exit_",
    [("1", "I"), ("10", "R"), ("I", "1"), ("A", "11"), ("H", "18"), ("14", "D")],
)
def test_empty_board_is_crossed_in_straight_line(entry: str, exit_: str) -> None:
    assert answer(board(), entry) == (exit_, WaveColor.TRANSPARENT)


@pytest.mark.parametrize(
    "entry, exit_",
    [("1", "B"), ("B", "1"), ("A", "2"), ("2", "A"), ("11", "3"), ("12", "4"), ("I", "I")],
)
def test_slopes_turn_and_flat_faces_reflect(entry: str, exit_: str) -> None:
    assert answer(board(piece(BLUE, 0, 0)), entry) == (exit_, WaveColor.BLUE)


@pytest.mark.parametrize("entry", ["I", "J", "K", "L"])
def test_immediate_return_to_entry(entry: str) -> None:
    b = board(piece(BLUE, 0, 6))  # base posée contre le bord inférieur
    assert answer(b, entry) == (entry, WaveColor.BLUE)


def test_two_gems_mix_their_colors_along_the_path() -> None:
    b = board(piece(BLUE, 0, 2), piece(RHOMBUS, 0, 0))
    assert not validate_placement(b.pieces)
    trace = trace_ray(b, "C")
    assert (trace.result.exit, trace.result.color) == ("12", WaveColor.LIGHT_BLUE)
    assert trace.hits == (BLUE, RHOMBUS)
    assert [(p.x, p.y, p.color) for p in trace.path] == [
        (0.0, 2.5, WaveColor.TRANSPARENT),
        (1.5, 2.5, WaveColor.BLUE),
        (1.5, 1.5, WaveColor.LIGHT_BLUE),
        (10.0, 1.5, WaveColor.LIGHT_BLUE),
    ]
    assert answer(b, "12") == ("C", WaveColor.LIGHT_BLUE)


def test_same_color_twice_counts_once() -> None:
    b = board(piece(WHITE, 0, 2), piece(RHOMBUS, 0, 0))
    assert answer(b, "C") == ("12", WaveColor.WHITE)


def test_deflection_then_flat_face_comes_back_to_entry() -> None:
    b = board(piece(BLUE, 0, 2), piece(YELLOW, 0, 0, turns=2))
    assert not validate_placement(b.pieces)
    trace = trace_ray(b, "C")
    assert (trace.result.exit, trace.result.color) == ("C", WaveColor.GREEN)
    assert trace.hits == (BLUE, YELLOW, BLUE)


def test_diamond_deflects_without_coloring() -> None:
    b = board(piece(DIAMOND, 4, 3))
    assert answer(b, "5") == ("D", WaveColor.TRANSPARENT)
    assert answer(b, "M") == ("M", WaveColor.TRANSPARENT)  # base plane


@pytest.mark.parametrize("entry", ["5", "6", "D", "14", "M", "N"])
def test_black_body_absorbs(entry: str) -> None:
    trace = trace_ray(board(piece(BLACK, 4, 3)), entry)
    assert trace.result.absorbed
    assert trace.result.exit is None and trace.result.color is None


def test_unknown_port() -> None:
    with pytest.raises(ValueError):
        trace_ray(board(), "S")


@pytest.mark.parametrize("options", ALL_OPTIONS)
def test_waves_are_reversible(options: GameOptions) -> None:
    for seed in range(60):
        b = generate_board(seed, options)
        for port in PORTS:
            exit_, color = answer(b, port.label)
            if exit_ is not None:
                assert answer(b, exit_) == (port.label, color)


# ----------------------------------------------------------------------- Schémas du livret

C = WaveColor

# Plateau illustré dans « Déroulement de la partie ».
RULEBOOK_BOARD = (
    piece(RED, 0, 1),
    piece(BLUE, 7, 0, turns=3),
    piece(RHOMBUS, 1, 4),
    piece(YELLOW, 3, 6, turns=1),
    piece(WHITE, 6, 6, turns=2),
)


def test_rulebook_board_is_a_legal_placement() -> None:
    # Le blanc est entièrement masqué vu de gauche : la règle e vise « tous les bords ».
    assert not validate_placement(RULEBOOK_BOARD, BASE_GEMS)


@pytest.mark.parametrize(
    "entry, exit_, color", [("I", "I", C.RED), ("15", "8", C.LIGHT_VIOLET)]
)
def test_rulebook_dialogue(entry: str, exit_: str, color: WaveColor) -> None:
    assert answer(board(*RULEBOOK_BOARD), entry) == (exit_, color)


# Une ligne par schéma « Couleurs des gemmes » : pièces reportées sur la grille, entrée,
# sortie, puis la teinte du rayon après chaque changement, telle qu'elle est dessinée.
FIGURES = {
    "b-orange": ([piece(RED, 1, 1), piece(YELLOW, 3, 2, turns=2)],
                 "12", "D", [C.RED, C.ORANGE]),
    "b-violet": ([piece(RED, 1, 3), piece(BLUE, 4, 3)],
                 "L", "6", [C.RED, C.VIOLET]),
    "b-vert": ([piece(BLUE, 0, 3), piece(YELLOW, 4, 3, turns=2)],
               "3", "6", [C.BLUE, C.GREEN]),
    "b-noir": ([piece(BLUE, 2, 1, turns=2), piece(RED, 4, 4), piece(YELLOW, 6, 1, turns=2)],
               "E", "7", [C.RED, C.VIOLET, C.BLACK]),
    "c-rose": ([piece(RED, 3, 5), piece(RHOMBUS, 2, 2)],
               "F", "14", [C.RED, C.PINK]),
    "c-jaune-clair": ([piece(YELLOW, 1, 2, turns=3), piece(WHITE, 3, 2, turns=2)],
                      "3", "M", [C.YELLOW, C.LIGHT_YELLOW]),
    "c-bleu-clair": ([piece(BLUE, 1, 4), piece(RHOMBUS, 5, 3)],
                     "4", "N", [C.BLUE, C.LIGHT_BLUE]),
    "c-gris": ([piece(RED, 0, 1), piece(YELLOW, 1, 3, turns=3), piece(WHITE, 3, 2, turns=2),
                piece(BLUE, 6, 3)],
               "12", "13", [C.RED, C.ORANGE, C.BLACK, C.GRAY]),
    "c-vert-clair": ([piece(YELLOW, 1, 3, turns=3), piece(BLUE, 5, 4), piece(RHOMBUS, 5, 1)],
                     "3", "13", [C.YELLOW, C.GREEN, C.LIGHT_GREEN]),
    "d-jaune-clair": ([piece(WHITE, 1, 2, turns=2), piece(YELLOW, 6, 2, turns=3)],
                      "L", "L", [C.WHITE, C.LIGHT_YELLOW]),
    "d-violet": ([piece(BLUE, 1, 3), piece(RED, 6, 2, turns=1)],
                 "4", "4", [C.BLUE, C.VIOLET]),
    "d-vert-clair": ([piece(WHITE, 0, 2), piece(BLUE, 4, 3), piece(YELLOW, 5, 0),
                      piece(RHOMBUS, 8, 0)],
                     "4", "Q", [C.WHITE, C.LIGHT_BLUE, C.LIGHT_GREEN]),
}


@pytest.mark.parametrize("figure", FIGURES)
def test_rulebook_color_figures(figure: str) -> None:
    pieces, entry, exit_, colors = FIGURES[figure]
    assert not {IssueCode.OVERLAP, IssueCode.SIDE_CONTACT, IssueCode.OUT_OF_BOUNDS} & codes(pieces)
    trace = trace_ray(board(*pieces), entry)
    assert (trace.result.exit, trace.result.color) == (exit_, colors[-1])
    shades = [p.color for p in trace.path if p.color is not C.TRANSPARENT]
    assert list(dict.fromkeys(shades)) == colors


def test_rulebook_placement_figures() -> None:
    # c : la gemme dépasse du plateau.
    assert IssueCode.OUT_OF_BOUNDS in codes([piece(BLUE, -1, 5, turns=2)])
    # d, croix : côte à côte le long d'une diagonale.
    assert IssueCode.OVERLAP in codes([piece(RHOMBUS, 4, 5), piece(RED, 5, 6)])
    # d, rond : contact par un seul point.
    assert not validate_placement([piece(RED, 5, 6), piece(WHITE, 8, 4, turns=3)])


def test_flipping_can_be_forbidden(monkeypatch: pytest.MonkeyPatch) -> None:
    strict = {**GEM_SPECS, RED: replace(GEM_SPECS[RED], flippable=False)}
    monkeypatch.setattr(engine, "GEM_SPECS", strict)
    all_placements.cache_clear()
    try:
        assert not any(p.orientation.mirrored for p in all_placements(RED))
        assert len({p.shape.cells for p in all_placements(RED)}) == 2
        assert not Hypothesis(BASE_GEMS).flip(RED)
    finally:
        monkeypatch.undo()
        all_placements.cache_clear()


# ----------------------------------------------------------------------- Cases


def test_probe_cell() -> None:
    b = board(piece(RED, 0, 0), piece(DIAMOND, 5, 5), piece(BLACK, 7, 2))
    assert probe_cell(b, Coord(0, 0)).content is CellContent.RED
    assert probe_cell(b, Coord(5, 5)).content is CellContent.DIAMOND
    assert probe_cell(b, Coord(8, 2)).content is CellContent.ABSORBED
    assert probe_cell(b, Coord(9, 7)).content is CellContent.EMPTY
    with pytest.raises(ValueError):
        probe_cell(b, Coord(-1, 0))


# ----------------------------------------------------------------------- Placement


def test_out_of_bounds() -> None:
    assert IssueCode.OUT_OF_BOUNDS in codes([piece(BLUE, 8, 0)])


def test_touching_the_border_is_allowed() -> None:
    assert not validate_placement([piece(BLUE, 6, 6), piece(BLACK, 0, 0)])


def test_overlap() -> None:
    assert IssueCode.OVERLAP in codes([piece(BLUE, 0, 0), piece(RED, 1, 1)])


def test_complementary_halves_of_one_cell_are_refused() -> None:
    # Les deux pièces se partagent la diagonale de la case (1, 0).
    assert IssueCode.OVERLAP in codes([piece(YELLOW, 0, 0), piece(DIAMOND, 1, 0)])


def test_side_contact() -> None:
    assert IssueCode.SIDE_CONTACT in codes([piece(BLACK, 0, 0), piece(YELLOW, 2, 0)])


def test_corner_to_corner_contact_is_allowed() -> None:
    assert not validate_placement([piece(BLACK, 0, 0), piece(YELLOW, 2, 1)])


def test_corner_to_side_contact_is_allowed() -> None:
    assert not validate_placement([piece(DIAMOND, 0, 0, turns=2), piece(BLACK, 0, 1)])


def test_hidden_gem() -> None:
    pieces = [
        piece(BLUE, 1, 1, turns=2),
        piece(WHITE, 1, 3, turns=1),
        piece(RED, 8, 3, turns=1, mirrored=True),
        piece(RHOMBUS, 3, 3),
        piece(DIAMOND, 3, 7, turns=2),
    ]
    assert hidden_gems(pieces) == [RHOMBUS]
    assert codes(pieces) == {IssueCode.HIDDEN}


def test_missing_duplicate_and_unexpected() -> None:
    issues = validate_placement(
        [piece(BLUE, 0, 0), piece(BLUE, 5, 5), piece(DIAMOND, 8, 0)], BASE_GEMS
    )
    found = {i.code for i in issues}
    assert {IssueCode.MISSING, IssueCode.DUPLICATE, IssueCode.UNEXPECTED} <= found


def test_all_placements_stay_inside() -> None:
    for kind in GemKind:
        assert all(c.is_inside for p in all_placements(kind) for c in p.cells())


# ----------------------------------------------------------------------- Seeds


def test_same_seed_same_board() -> None:
    for options in ALL_OPTIONS:
        assert generate_board("défi-42", options) == generate_board("défi-42", options)


def test_seed_normalisation() -> None:
    assert generate_board(42) == generate_board("42") == generate_board("  42 ")
    assert generate_board("abc") == generate_board("ABC")
    assert normalize_seed("e\u0301") == normalize_seed("\u00e9")
    assert normalize_seed("\ufeffabc\r\n") == "ABC"
    with pytest.raises(ValueError):
        normalize_seed("   ")


def test_different_seeds_give_different_boards() -> None:
    assert len({generate_board(seed) for seed in range(50)}) == 50


def test_reference_board_is_stable() -> None:
    """Garde-fou : une modification du tirage casserait les défis entre amis."""
    assert generate_board("ORAPA") == board(
        piece(BLUE, 5, 0, turns=3),
        piece(WHITE, 0, 2, turns=2),
        piece(RED, 6, 6, mirrored=True),
        piece(YELLOW, 2, 5, turns=2),
        piece(RHOMBUS, 4, 6),
    )


def test_determinism_across_processes() -> None:
    script = "from engine import generate_board; print(generate_board('PARTAGE'))"
    outputs = {
        subprocess.run(
            [sys.executable, "-c", script],
            cwd=ROOT,
            env={**os.environ, "PYTHONHASHSEED": hash_seed},
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        for hash_seed in ("1", "2")
    }
    assert len(outputs) == 1


@pytest.mark.parametrize("options", ALL_OPTIONS)
def test_generated_boards_follow_the_rules(options: GameOptions) -> None:
    for seed in range(150):
        assert not validate_placement(generate_board(seed, options).pieces, options.gem_kinds)


def test_indistinguishable_boards_are_detected_and_never_generated() -> None:
    # Le corps noir empêche de savoir dans quel sens est posé le parallélogramme.
    ambiguous = [
        piece(BLUE, 7, 3, turns=3),
        piece(WHITE, 4, 0),
        piece(RED, 5, 3),
        piece(YELLOW, 3, 5, turns=3),
        piece(RHOMBUS, 4, 4),
        piece(BLACK, 1, 3, turns=1),
    ]
    twin = [*ambiguous[:2], piece(RED, 5, 3, mirrored=True), *ambiguous[3:]]
    assert not validate_placement(ambiguous) and not validate_placement(twin)
    for entry in (p.label for p in PORTS):
        assert answer(board(*ambiguous), entry) == answer(board(*twin), entry)
    assert not is_deducible(ambiguous)
    generated = generate_board(40, GameOptions(black_body=True))
    assert generated != board(*ambiguous) and is_deducible(generated.pieces)


def test_game_code_round_trip() -> None:
    for options in ALL_OPTIONS:
        assert parse_game_code(format_game_code("mine7", options)) == ("MINE7", options)
    assert format_game_code("x", GameOptions(diamond=True, black_body=True)) == "X#DN"
    assert parse_game_code("abc#d", GameOptions(black_body=True))[1] == GameOptions(diamond=True)
    assert parse_game_code("abc", GameOptions(black_body=True))[1].black_body
    assert parse_game_code("team#1") == ("TEAM#1", GameOptions())
    with pytest.raises(ValueError):
        parse_game_code("#D")


def test_random_seed() -> None:
    seeds = {random_seed() for _ in range(30)}
    assert len(seeds) > 25 and all(len(s) == 6 for s in seeds)


# ----------------------------------------------------------------------- Solution


def fill(session: GameSession, pieces: tuple[Piece, ...]) -> None:
    session.hypothesis.clear()
    for p in pieces:
        assert session.hypothesis.place(p)


def new_session(**kwargs: object) -> GameSession:
    options = GameOptions(**kwargs)  # type: ignore[arg-type]
    return GameSession("ORAPA", options, clock=lambda: datetime(2026, 1, 1, 12, 0))


def test_check_solution() -> None:
    secret = generate_board("ORAPA")
    assert check_solution(secret, secret.pieces)
    assert not check_solution(secret, secret.pieces[:-1])

    # Le parallélogramme tourné d'un demi-tour occupe exactement les mêmes cases.
    red = secret.pieces[2]
    twin = Piece(RED, red.origin, red.orientation.rotated().rotated())
    assert check_solution(secret, (*secret.pieces[:2], twin, *secret.pieces[3:]))

    blue, white = secret.pieces[:2]
    swapped = (
        Piece(BLUE, white.origin, white.orientation),
        Piece(WHITE, blue.origin, blue.orientation),
        *secret.pieces[2:],
    )
    assert not check_solution(secret, swapped)


# ----------------------------------------------------------------------- Partie


def test_known_questions_are_free() -> None:
    session = new_session()
    first, is_new = session.fire("A")
    assert is_new and first.turn == 1 and first.wave is not None
    assert session.fire("A") == (first, False)
    assert first.wave.exit is not None
    assert session.fire(first.wave.exit) == (first, False)  # onde réversible
    cell, is_new = session.probe(Coord(3, 4))
    assert is_new and cell.turn == 2
    assert session.probe(Coord(3, 4)) == (cell, False)
    assert len(session.history) == 2


def test_solution_stays_secret_while_playing() -> None:
    session = new_session()
    with pytest.raises(SecretError):
        session.solution()
    with pytest.raises(SecretError):
        session.reveal_trace("A")
    session.give_up()
    assert session.status is GameStatus.LOST
    assert session.reveal_trace("A").result.entry == "A"
    assert session.solution() == generate_board("ORAPA")


def test_invalid_proposal_costs_nothing() -> None:
    session = new_session()
    outcome = session.submit()
    assert not outcome.accepted and {i.code for i in outcome.issues} == {IssueCode.MISSING}
    assert session.attempts_left == 2 and len(session.history) == 0


def test_correct_proposal_wins() -> None:
    session = new_session()
    fill(session, generate_board("ORAPA").pieces)
    assert session.submit().correct
    assert session.status is GameStatus.WON
    assert session.history.entries[-1].proposal_correct
    with pytest.raises(GameOverError):
        session.fire("A")
    with pytest.raises(GameOverError):
        session.submit()


@pytest.mark.parametrize("max_attempts", [1, 2])
def test_wrong_proposals_lose(max_attempts: int) -> None:
    session = new_session(max_attempts=max_attempts)
    fill(session, generate_board("AUTRE").pieces)
    for attempt in range(max_attempts):
        assert session.status is GameStatus.PLAYING
        outcome = session.submit()
        assert outcome.accepted and not outcome.correct
        assert session.attempts_left == max_attempts - attempt - 1
    assert session.status is GameStatus.LOST


def test_history_filtering() -> None:
    session = new_session()
    wave, _ = session.fire("1")
    session.probe(Coord(1, 2))
    history = session.history
    assert [e.kind for e in history] == [QueryKind.WAVE, QueryKind.CELL]
    assert history.filter(kind=QueryKind.WAVE) == [wave]
    assert history.filter(color=wave.color) == [wave]
    assert history.filter(port="1") == [wave]
    assert history.colors_seen() == [wave.color]
    assert history.get(1) is wave and history.get(3) is None
    assert history.probed_cells()[Coord(1, 2)] is CellContent.WHITE
    assert wave.summary().startswith("1 -> ")
    assert wave.timestamp == datetime(2026, 1, 1, 12, 0)


# ----------------------------------------------------------------------- Hypothèses


def test_preview_stays_inside_the_board() -> None:
    hypothesis = Hypothesis(BASE_GEMS)
    for col in range(10):
        for row in range(8):
            ghost, fits = hypothesis.preview(BLUE, Coord(col, row))
            assert fits and all(c.is_inside for c in ghost.cells())


def test_preview_covers_the_hovered_cell() -> None:
    hypothesis = Hypothesis(list(GemKind))
    target = Coord(5, 4)
    for kind in GemKind:
        for _ in range(2):
            for _ in range(4):
                assert target in hypothesis.preview(kind, target)[0].cells()
                hypothesis.rotate(kind)
            hypothesis.flip(kind)


def test_place_pick_and_overlap() -> None:
    hypothesis = Hypothesis(BASE_GEMS)
    assert hypothesis.place(piece(BLUE, 0, 0))
    assert not hypothesis.place(piece(RED, 0, 1))
    assert not hypothesis.place(piece(DIAMOND, 8, 7))  # extension absente
    assert hypothesis.piece_at(Coord(1, 1)) == piece(BLUE, 0, 0)
    assert hypothesis.place(piece(BLUE, 5, 5))  # déplacement
    assert hypothesis.piece_at(Coord(1, 1)) is None
    assert hypothesis.remove(BLUE) is not None
    assert hypothesis.unplaced() == BASE_GEMS


@pytest.mark.parametrize("kind", [BLUE, RED, YELLOW, RHOMBUS, DIAMOND, BLACK])
def test_four_rotations_return_to_start(kind: GemKind) -> None:
    hypothesis = Hypothesis(list(GemKind))
    start = piece(kind, 3, 3)
    assert hypothesis.place(start)
    for _ in range(4):
        assert hypothesis.rotate(kind)
    assert hypothesis.piece(kind) == start


def test_rotation_refused_when_it_would_overlap() -> None:
    hypothesis = Hypothesis(BASE_GEMS)
    assert hypothesis.place(piece(BLUE, 0, 0))
    assert hypothesis.place(piece(WHITE, 0, 2))
    assert not hypothesis.rotate(BLUE)
    assert hypothesis.piece(BLUE) == piece(BLUE, 0, 0)
    assert hypothesis.orientation(BLUE) == Orientation()


def test_notes_cycle() -> None:
    hypothesis = Hypothesis(BASE_GEMS)
    cell = Coord(2, 2)
    seen = []
    for _ in range(len(NoteMark)):
        hypothesis.cycle_note(cell)
        seen.append(hypothesis.note(cell))
    assert seen[-1] is NoteMark.NONE and len(set(seen)) == len(NoteMark)
    assert hypothesis.notes() == {}


# ----------------------------------------------------------------------- Architecture


def test_engine_does_not_import_pygame() -> None:
    script = "import sys, engine, history, models; sys.exit('pygame' in sys.modules)"
    assert subprocess.run([sys.executable, "-c", script], cwd=ROOT).returncode == 0
