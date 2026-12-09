"""Génère tests/fixtures/python_reference.json avec le moteur Python d'origine.

Usage : python tools/gen_python_reference.py CHEMIN_DU_PROJET_PYTHON [SORTIE.json]

Le fichier produit contient, pour des seeds variées : la suite de nombres de `random()`,
la forme normalisée des seeds, les mines générées et les réponses aux 36 ondes. Les tests
TypeScript vérifient que le port reproduit tout, au bit près. Ce script n'est utile que pour
régénérer le fichier ; il suppose le dossier du jeu Python (engine.py, models.py, history.py).
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(root))

from engine import (  # noqa: E402
    format_game_code,
    generate_board,
    is_deducible,
    normalize_seed,
    parse_game_code,
    trace_ray,
)
from models import PORTS, GameOptions  # noqa: E402

SEEDS = (
    ["AMORA", "PARTAGE", "défi-42", "42", "A", "K7Q2MX", "abc", "  mine  ", "é", "é"]
    + [f"SEED{n}" for n in range(40)]
    + ["日本語", "😀 jeu", "ß", "Ünïcode", "x" * 32, "2" * 31 + "Z"]
)
RANDOM_SEEDS = ["AMORA", "A", "défi-42", "日本語", "x" * 32, "K7Q2MX", "0", "😀", "ÀÉÎÕÜ" * 5]
NORMALIZE = [
    "  abc  ", "﻿abc\r\n", "é", "é", "ß", "ﬁn", "a b", "a​b",
    "tab\tsep", "ΐ", "İ", " ", "42", 42,
]
CODES = ["abc", "abc#d", "ABC#N", "abc#dn", "team#1", "x#NDND", "  y#d  ", "a#b#d"]


def piece_data(piece):  # type: ignore[no-untyped-def]
    return {
        "kind": piece.kind.value,
        "col": piece.origin.col,
        "row": piece.origin.row,
        "turns": piece.orientation.quarter_turns,
        "mirrored": piece.orientation.mirrored,
    }


def normalized(value):  # type: ignore[no-untyped-def]
    try:
        return normalize_seed(value)
    except ValueError:
        return None


def parsed(code):  # type: ignore[no-untyped-def]
    try:
        seed, options = parse_game_code(code)
    except ValueError:
        return None
    return {"seed": seed, "diamond": options.diamond, "blackBody": options.black_body}


boards = []
for seed in SEEDS:
    for diamond in (False, True):
        for black_body in (False, True):
            options = GameOptions(diamond=diamond, black_body=black_body)
            board = generate_board(seed, options)
            boards.append(
                {
                    "seed": seed,
                    "diamond": diamond,
                    "blackBody": black_body,
                    "code": format_game_code(seed, options),
                    "pieces": [piece_data(p) for p in board.pieces],
                    "deducible": is_deducible(board.pieces),
                    "waves": [
                        [r.result.entry, r.result.exit, r.result.color.name if r.result.color else None]
                        for r in (trace_ray(board, port.label) for port in PORTS)
                    ],
                }
            )

data = {
    "random": [
        {"seed": s, "values": [g.random() for g in [random.Random(normalize_seed(s))] for _ in range(1500)]}
        for s in RANDOM_SEEDS
    ],
    "normalize": [{"input": v, "output": normalized(v)} for v in NORMALIZE],
    "codes": [{"input": c, "output": parsed(c)} for c in CODES],
    "boards": boards,
}
target = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("tests/fixtures/python_reference.json")
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"{len(boards)} mines, {len(data['random'])} suites aléatoires -> {target}")
