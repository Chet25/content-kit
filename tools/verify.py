"""Check an extracted, trusted release for missing or changed package files."""

import argparse
import hashlib
import json
from pathlib import Path


def inspect_folder(root):
    root = root.resolve()
    manifest = root / "bundle.json"
    if not manifest.is_file():
        return ["missing: bundle.json"]
    try:
        data = json.loads(manifest.read_bytes())
        files = data["files"]
        if (
            not isinstance(files, dict)
            or not {"registry.json", "START-HERE.md"} <= files.keys()
        ):
            return ["invalid: bundle.json"]
        issues = []
        for name, digest in sorted(files.items()):
            file = root / name
            if not file.resolve().is_relative_to(root) or Path(name).is_absolute():
                issues.append("invalid path: " + name)
            elif not file.is_file():
                issues.append("missing: " + name)
            elif (
                file.stat().st_size != data["bytes"][name]
                or hashlib.sha256(file.read_bytes()).hexdigest() != digest
            ):
                issues.append("changed: " + name)
        if not issues:
            registry = json.loads((root / "registry.json").read_bytes())
            expected = registry["profiles"][data["profile"]]["includes"]
            if registry["release"] != data["version"] or expected != data["components"]:
                issues.append("profile mismatch: bundle.json")
        return issues
    except (OSError, ValueError, KeyError, TypeError, RuntimeError):
        return ["invalid or unreadable package"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path, default=Path.cwd())
    issues = inspect_folder(parser.parse_args().folder)
    if issues:
        print(*issues, sep="\n")
        print("Obtain a complete copy of the same release from the approved source.")
        raise SystemExit(1)
    print("Package files match bundle.json. Verify the ZIP digest separately.")
