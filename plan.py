"""Offline design checks. No installation, network access or host changes."""

import argparse
import base64
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def closure(registry, roots):
    ordered = []

    def visit(key, chain):
        if key in chain:
            raise ValueError("cycle: " + " -> ".join(chain + [key]))
        if key in ordered:
            return
        node = registry["components"].get(key)
        if node is None:
            raise ValueError("missing component: " + " -> ".join(chain + [key]))
        for dep in node["requires"]:
            visit(dep, chain + [key])
        ordered.append(key)

    for root in roots:
        visit(root, [])
    return ordered


def inspect_bundle(registry, profile, present=None):
    if profile not in registry["profiles"]:
        raise ValueError("unknown profile: " + profile)
    required = closure(registry, registry["profiles"][profile]["roots"])
    missing = sorted(set(required) - set(present)) if present is not None else None
    nodes = registry["components"]
    unreleased = [key for key in required if nodes[key]["status"] != "released"]
    artifact = registry["profiles"][profile].get("artifact")
    return dict(
        artifact=artifact,
        profile=profile,
        required=required,
        missing=missing,
        unreleased=unreleased,
        installable=bool(artifact and missing == []),
        specs=sorted({nodes[key]["spec"] for key in required}),
        next_step=(
            "Check " + artifact + " against bundle.json and follow START-HERE.md."
            if artifact
            else "Planned profile. No download available."
        ),
    )


def validate_document(doc):
    from jsonschema import Draft202012Validator

    Draft202012Validator(read(ROOT / "contracts/document.schema.json")).validate(doc)
    for group in ("blocks", "assets"):
        ids = [row["id"] for row in doc[group]]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate " + group[:-1] + " ID")
    assets = {a["id"] for a in doc["assets"]}
    for block in doc["blocks"]:
        data = block["data"]
        if block["type"] == "image" and data["assetId"] not in assets:
            raise ValueError("unknown asset: " + data["assetId"])
        if block["type"] == "opaque":
            try:
                if data["encoding"] == "json":
                    json.loads(data["payload"])
                else:
                    base64.b64decode(data["payload"], validate=True)
            except (ValueError, RecursionError) as error:
                raise ValueError("invalid opaque data: " + block["id"]) from error


if __name__ == "__main__":
    reg = read(ROOT / "registry.json")
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("profile", choices=sorted(reg["profiles"]))
    cli.add_argument("--have", nargs="*", help="component IDs in a proposed bundle")
    args = cli.parse_args()
    print(json.dumps(inspect_bundle(reg, args.profile, args.have), indent=2))
