"""Historique des questions posées pendant une partie."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from typing import Callable, Iterator

from models import CellAnswer, CellContent, Coord, RayResult, WaveColor

Clock = Callable[[], datetime]


class QueryKind(Enum):
    WAVE = "Onde"
    CELL = "Case"
    PROPOSAL = "Proposition"


@dataclass(frozen=True)
class HistoryEntry:
    """Un tour de jeu : exactement un des champs ``wave``, ``cell``, ``proposal_correct``."""

    turn: int
    timestamp: datetime
    wave: RayResult | None = None
    cell: CellAnswer | None = None
    proposal_correct: bool | None = None

    @property
    def kind(self) -> QueryKind:
        if self.wave is not None:
            return QueryKind.WAVE
        if self.cell is not None:
            return QueryKind.CELL
        return QueryKind.PROPOSAL

    @property
    def color(self) -> WaveColor | None:
        return self.wave.color if self.wave is not None else None

    def involves_port(self, label: str) -> bool:
        return self.wave is not None and label in (self.wave.entry, self.wave.exit)

    def summary(self) -> str:
        if self.wave is not None:
            if self.wave.color is None:
                return f"{self.wave.entry} : signal absorbé"
            return f"{self.wave.entry} -> {self.wave.exit} : {self.wave.color.label}"
        if self.cell is not None:
            return f"{self.cell.cell.label} : {self.cell.content.label}"
        return f"Proposition : {'correcte' if self.proposal_correct else 'incorrecte'}"


class History:
    """Journal ordonné des tours, avec recherche et filtrage."""

    def __init__(self, clock: Clock = datetime.now) -> None:
        self._clock = clock
        self._entries: list[HistoryEntry] = []

    def __len__(self) -> int:
        return len(self._entries)

    def __iter__(self) -> Iterator[HistoryEntry]:
        return iter(self._entries)

    @property
    def entries(self) -> tuple[HistoryEntry, ...]:
        return tuple(self._entries)

    def _append(self, entry: HistoryEntry) -> HistoryEntry:
        self._entries.append(entry)
        return entry

    def add_wave(self, result: RayResult) -> HistoryEntry:
        return self._append(HistoryEntry(len(self) + 1, self._clock(), wave=result))

    def add_cell(self, answer: CellAnswer) -> HistoryEntry:
        return self._append(HistoryEntry(len(self) + 1, self._clock(), cell=answer))

    def add_proposal(self, correct: bool) -> HistoryEntry:
        return self._append(
            HistoryEntry(len(self) + 1, self._clock(), proposal_correct=correct)
        )

    def get(self, turn: int) -> HistoryEntry | None:
        return self._entries[turn - 1] if 1 <= turn <= len(self._entries) else None

    def wave_at_port(self, label: str) -> HistoryEntry | None:
        """Onde déjà connue à ce point (comme entrée ou comme sortie)."""
        return next((e for e in self._entries if e.involves_port(label)), None)

    def find_cell(self, cell: Coord) -> HistoryEntry | None:
        return next(
            (e for e in self._entries if e.cell is not None and e.cell.cell == cell), None
        )

    def probed_cells(self) -> dict[Coord, CellContent]:
        return {e.cell.cell: e.cell.content for e in self._entries if e.cell is not None}

    def filter(
        self,
        kind: QueryKind | None = None,
        color: WaveColor | None = None,
        port: str | None = None,
    ) -> list[HistoryEntry]:
        return [
            e
            for e in self._entries
            if (kind is None or e.kind is kind)
            and (color is None or e.color is color)
            and (port is None or e.involves_port(port))
        ]

    def colors_seen(self) -> list[WaveColor]:
        """Couleurs d'onde déjà observées, dans l'ordre de première apparition."""
        return list(dict.fromkeys(e.color for e in self._entries if e.color is not None))
