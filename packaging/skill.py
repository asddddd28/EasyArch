"""Build the offline Skill that ships inside EasyArch and as a release asset."""
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo

source = Path(__file__).resolve().parents[1] / "skills" / "easyarch"
members = ("SKILL.md", "agents/openai.yaml", "references/development.md",
           "references/project.md", "scripts/inspect-project.mjs")

with ZipFile(sys.argv[1], "w") as archive:
    for name in members:
        entry = ZipInfo(f"easyarch/{name}")
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (source / name).read_text(encoding="utf-8").encode("utf-8"))
