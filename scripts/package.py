"""Build a complete Chrome download and an optional helper-only update."""

import json
import re
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "dist" / "RedditMarkdown.zip"
HELPER_ARCHIVE = ROOT / "dist" / "RedditMarkdown-MCP.zip"


def versioned_manifest(source, tag):
    # Chrome compares up to four integers. Keep qualifiers in the display name.
    version = tag.removeprefix("v")
    match = re.fullmatch(
        r"([0-9]+(?:\.[0-9]+){0,3})(?:-[A-Za-z0-9.-]+)?(?:\+[A-Za-z0-9.-]+)?",
        version,
    )
    if not match:
        raise ValueError(f"Expected a version tag such as v1.2.3, got {tag!r}")

    numeric = match[1]
    parts = numeric.split(".")
    if all(p == "0" for p in parts) or any(
        int(p) > 65535 or str(int(p)) != p for p in parts
    ):
        raise ValueError(f"Invalid Chrome version: {numeric}")

    manifest = json.loads(source)
    if version == manifest["version"] and "version_name" not in manifest:
        return source
    manifest["version"] = numeric
    if numeric != version:
        manifest["version_name"] = version
    else:
        manifest.pop("version_name", None)
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()


def build(tag, output=ARCHIVE):
    files = subprocess.check_output(
        ["git", "ls-files", "-z", "--", "extension/"], cwd=ROOT
    ).decode().split("\0")
    contents = helper_files()
    contents["mcp/README.md"] = contents.pop("README.md")
    for path in files:
        if path:
            contents[path.removeprefix("extension/")] = (ROOT / path).read_bytes()
    contents["manifest.json"] = versioned_manifest(contents["manifest.json"], tag)
    write_zip(output, contents)


def helper_files():
    contents = {
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "README.md": (ROOT / "mcp" / "README.md").read_bytes(),
    }
    # Only ship the installer, runtime and locked package definitions.
    for name in ("setup.mjs", "install.ps1", "ipc.js", "native.js", "server.js",
                 "package.json", "package-lock.json"):
        contents[f"mcp/{name}"] = (ROOT / "mcp" / name).read_bytes()
    return contents


def build_helper(output=HELPER_ARCHIVE):
    write_zip(output, helper_files(), folder="RedditMarkdown-MCP")


def write_zip(output, contents, folder="RedditMarkdown"):
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w") as archive:
        for name, data in sorted(contents.items()):
            # Fixed timestamps and file modes keep repeat builds consistent.
            entry = ZipInfo(f"{folder}/{name}")
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/package.py v1.2.3")
    build(sys.argv[1])
    build_helper()
    print(ARCHIVE)
    print(HELPER_ARCHIVE)
