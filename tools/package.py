#!/usr/bin/env python3
"""Validate and package a release.   python tools/package.py

Produces in dist/:
    skip-to-zip-extension-vX.Y.Z.zip   the extension only (manifest.json at the zip root)
                                       -> unzip + "Load unpacked", or upload to the Web Store
    skip-zip-complete-vX.Y.Z.zip       everything: extension zip, AHK edition, docs, tools, tests
    SHA256SUMS.txt                     checksums for both

Refuses to build if the manifest is invalid, a referenced file is missing,
or the data files fail tools/smoke_test.py.
"""
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
DIST = ROOT / "dist"
JUNK = re.compile(r"(__pycache__|\.DS_Store|Thumbs\.db|node_modules|\.pyc$|\.log$)")


def die(msg):
    sys.exit(f"BUILD FAILED: {msg}")


def validate_extension():
    mpath = EXT / "manifest.json"
    if not mpath.exists():
        die("extension/manifest.json missing")
    m = json.loads(mpath.read_text(encoding="utf-8"))
    for key in ("manifest_version", "name", "version"):
        if not m.get(key):
            die(f"manifest.json missing '{key}'")
    if m["manifest_version"] != 3:
        die("manifest_version must be 3")
    if not re.fullmatch(r"\d+(\.\d+){0,3}", m["version"]):
        die(f"bad version {m['version']!r}")

    referenced = {"data/zips.json"}
    referenced.add(m.get("background", {}).get("service_worker", ""))
    referenced.add(m.get("action", {}).get("default_popup", ""))
    referenced.update(m.get("icons", {}).values())
    referenced.update(m.get("action", {}).get("default_icon", {}).values())
    for cs in m.get("content_scripts", []):
        referenced.update(cs.get("js", []))
        referenced.update(cs.get("css", []))
    popup = EXT / m["action"]["default_popup"]
    if popup.exists():
        for ref in re.findall(r'(?:src|href)="([^"#]+)"', popup.read_text(encoding="utf-8")):
            if not ref.startswith(("http", "data:")):
                referenced.add(ref)
    missing = sorted(r for r in referenced if r and not (EXT / r).exists())
    if missing:
        die(f"referenced files missing: {missing}")
    if m.get("host_permissions") or "<all_urls>" in m.get("permissions", []):
        die("unexpected host permissions: this extension is meant to be offline")
    return m


def files_under(base):
    for p in sorted(base.rglob("*")):
        if p.is_file() and not JUNK.search(str(p.relative_to(base))):
            yield p


def write_zip(zip_path, entries):
    """entries: iterable of (Path on disk, arcname with forward slashes)."""
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for src, arc in entries:
            info = zipfile.ZipInfo(arc, date_time=(2026, 1, 1, 0, 0, 0))  # reproducible
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, src.read_bytes())


def sha256(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main():
    r = subprocess.run([sys.executable, str(ROOT / "tools" / "smoke_test.py")], capture_output=True, text=True)
    print(r.stdout.strip())
    if r.returncode != 0:
        die("data smoke test failed")

    manifest = validate_extension()
    ver = manifest["version"]
    DIST.mkdir(exist_ok=True)

    ext_zip = DIST / f"skip-to-zip-extension-v{ver}.zip"
    write_zip(ext_zip, ((p, p.relative_to(EXT).as_posix()) for p in files_under(EXT)))

    with zipfile.ZipFile(ext_zip) as z:           # verify what we just wrote
        names = z.namelist()
        if "manifest.json" not in names:
            die("manifest.json is not at the zip root")
        if any("\\" in n for n in names):
            die("backslashes in zip entry names")
        if z.testzip() is not None:
            die("zip failed integrity test")

    complete = DIST / f"skip-zip-complete-v{ver}.zip"
    top = f"skip-zip-v{ver}"
    entries = [(ext_zip, f"{top}/{ext_zip.name}")]
    for folder in ("extension", "ahk", "docs", "tools", "tests", "data"):
        base = ROOT / folder
        if base.exists():
            for p in files_under(base):
                rel = p.relative_to(ROOT).as_posix()
                if rel.startswith("tests/") and rel.endswith("popup.png"):
                    continue
                entries.append((p, f"{top}/{rel}"))
    for name in ("README.md", "CHANGELOG.md", "LICENSE", "NOTICE.md", "PRIVACY.md", "SECURITY.md", "CONTRIBUTING.md"):
        if (ROOT / name).exists():
            entries.append((ROOT / name, f"{top}/{name}"))
    write_zip(complete, entries)

    sums = DIST / "SHA256SUMS.txt"
    sums.write_text("".join(f"{sha256(p)}  {p.name}\n" for p in (ext_zip, complete)), encoding="utf-8")

    for p in (ext_zip, complete):
        print(f"Built {p.relative_to(ROOT)}  ({p.stat().st_size/1024/1024:.2f} MB)")
        print(f"  SHA256 {sha256(p)}")


if __name__ == "__main__":
    main()
