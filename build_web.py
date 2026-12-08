"""Assemble la version navigateur dans ``app/`` puis la construit avec pygbag.

python build_web.py           construit le site dans app/build/web
python build_web.py --serve   construit et sert sur http://localhost:8000
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
SHARED_SOURCES = ("models.py", "engine.py", "history.py", "ui_pygame.py")


def assemble() -> None:
    """Copie uniquement le nécessaire : pygbag embarque tout le contenu du dossier."""
    shutil.rmtree(APP, ignore_errors=True)
    APP.mkdir()
    for name in SHARED_SOURCES:
        shutil.copy(ROOT / name, APP / name)
    shutil.copy(ROOT / "web" / "main.py", APP / "main.py")


def main(arguments: list[str]) -> int:
    assemble()
    command = [sys.executable, "-m", "pygbag", "--ume_block", "0"]
    if "--serve" not in arguments:
        command.append("--build")
    return subprocess.call([*command, str(APP)])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
