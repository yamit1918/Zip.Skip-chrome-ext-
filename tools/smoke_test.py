#!/usr/bin/env python3
"""Smoke test for the generated data files. Run before every release:

    python tools/smoke_test.py

Why bother: a shifted CSV column, a BOM, truncated ZIPs or an empty import can
"succeed" and then quietly fill real applications with the wrong city. This
fails loudly instead.  Exit code 0 = PASS, 1 = FAIL.
"""
import json
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from states import STATE_NAMES  # noqa: E402

MIN_ROWS = 30000
# (zip, city, state) known-good anchors spanning the country, plus edge cases.
ANCHORS = [
    ("76102", "Fort Worth", "TX"),
    ("84075", "Syracuse", "UT"),
    ("10001", "New York", "NY"),
    ("90210", "Beverly Hills", "CA"),
    ("60601", "Chicago", "IL"),
    ("02108", "Boston", "MA"),       # leading zero
    ("00601", "Adjuntas", "PR"),     # leading zeros + territory
    ("99501", "Anchorage", "AK"),
    ("96701", "Aiea", "HI"),
    ("25301", "Charleston", "WV"),   # West Virginia must not be confused with Virginia
    ("97201", "Portland", "OR"),
    ("09001", "APO", "AE"),          # military mail
]

failures = []


def check(cond, msg):
    if not cond:
        failures.append(msg)
        print("FAIL:", msg)


def main():
    db_path = ROOT / "data" / "zips.db"
    json_path = ROOT / "extension" / "data" / "zips.json"
    tsv_path = ROOT / "ahk" / "zips.tsv"
    for p in (db_path, json_path, tsv_path):
        if not p.exists():
            print(f"FAIL: missing {p.relative_to(ROOT)} (run tools/build_data.py)")
            return 1

    # --- SQLite -------------------------------------------------------------
    conn = sqlite3.connect(db_path)
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    check("zips" in tables, "sqlite: missing 'zips' table")
    count = conn.execute("SELECT COUNT(*) FROM zips").fetchone()[0]
    check(count >= MIN_ROWS, f"sqlite: row count too low ({count})")
    bad = conn.execute(
        "SELECT COUNT(*) FROM zips WHERE length(zip) != 5 OR zip GLOB '*[^0-9]*' OR city = '' OR state = ''"
    ).fetchone()[0]
    check(bad == 0, f"sqlite: {bad} malformed rows")
    db_rows = {r[0]: (r[1], r[2]) for r in conn.execute("SELECT zip, city, state FROM zips")}
    conn.close()

    # --- JSON (extension) ---------------------------------------------------
    table = json.loads(json_path.read_text(encoding="utf-8"))
    check(len(table) == len(db_rows), f"json has {len(table)} rows but sqlite has {len(db_rows)}")
    check(all(re.fullmatch(r"\d{5}", z) for z in table), "json: non-5-digit key")
    check(all(len(v) == 2 and v[0] and v[1] in STATE_NAMES for v in table.values()),
          "json: row with empty city or unknown state")
    mismatches = [z for z, v in table.items() if db_rows.get(z) != tuple(v)]
    check(not mismatches, f"json and sqlite disagree on {len(mismatches)} ZIPs, e.g. {mismatches[:3]}")

    # --- TSV (AutoHotkey) ---------------------------------------------------
    lines = tsv_path.read_text(encoding="utf-8").splitlines()
    check(lines[0] == "zip\tcity\tstate\tstate_name", "tsv: unexpected header")
    tsv = {}
    for ln in lines[1:]:
        parts = ln.split("\t")
        check(len(parts) == 4, f"tsv: bad line {ln!r}")
        if len(parts) == 4:
            tsv[parts[0]] = (parts[1], parts[2])
            if parts[3] != STATE_NAMES.get(parts[2]):
                check(False, f"tsv: state name mismatch on {parts[0]}")
                break
    check(len(tsv) == len(table), f"tsv has {len(tsv)} rows but json has {len(table)}")
    check(all(tsv.get(z) == tuple(v) for z, v in table.items()), "tsv and json disagree")

    # --- anchors ------------------------------------------------------------
    for z, city, state in ANCHORS:
        got = table.get(z)
        check(got == [city, state], f"anchor {z}: expected {[city, state]}, got {got}")

    # --- state map in background.js matches tools/states.py -------------------
    bg = (ROOT / "extension" / "background.js").read_text(encoding="utf-8")
    block = re.search(r"const STATE_NAMES = \{(.*?)\n\};", bg, re.S)
    check(bool(block), "background.js: STATE_NAMES block not found")
    if block:
        js_map = dict(re.findall(r'([A-Z]{2}):\s*"([^"]+)"', block.group(1)))
        check(js_map == STATE_NAMES, "background.js STATE_NAMES differs from tools/states.py")

    if failures:
        print(f"\n{len(failures)} check(s) failed")
        return 1
    print(f"PASS: {len(table)} ZIPs; sqlite/json/tsv agree; {len(ANCHORS)} anchors OK; state map in sync")
    return 0


if __name__ == "__main__":
    sys.exit(main())
