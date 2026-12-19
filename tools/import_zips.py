#!/usr/bin/env python3
"""Import a ZIP-code CSV into a SQLite database (zips.db).

    python import_zips.py us_zips.csv [zips.db]

The CSV needs a header row with columns for zip, city and state (country is
optional). Common alternative header names are recognised, see COLUMN_MAP.
Re-running is safe: rows are upserted inside one transaction.

SQLite is OPTIONAL for this project. The browser extension and the AutoHotkey
script read plain JSON / TSV files. The database is for people who want to
query the data themselves, e.g.  sqlite3 zips.db "select * from zips where zip='76102'"
"""
import csv
import sqlite3
import sys
from pathlib import Path

COLUMN_MAP = {
    "zip": ("zip", "zipcode", "zip_code", "postal_code", "postalcode"),
    "city": ("city", "place_name", "town", "primary_city"),
    "state": ("state", "state_code", "state_abbr", "state_id"),
    "country": ("country", "country_name"),
}


def pick_column(headers, candidates):
    lowered = {h.strip().lower(): h for h in headers}
    for cand in candidates:
        if cand in lowered:
            return lowered[cand]
    return None


def read_rows(csv_path):
    """Yield cleaned (zip5, city, state, country) tuples from a CSV file."""
    with Path(csv_path).open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            raise ValueError("CSV has no header row.")
        cols = {k: pick_column(reader.fieldnames, v) for k, v in COLUMN_MAP.items()}
        if not (cols["zip"] and cols["city"] and cols["state"]):
            raise ValueError(f"Missing required columns (zip, city, state). Found: {reader.fieldnames}")
        for row in reader:
            digits = "".join(ch for ch in (row.get(cols["zip"]) or "") if ch.isdigit())
            if not digits:
                continue
            zip5 = digits.zfill(5)[:5] if len(digits) <= 5 else digits[:5]  # restore stripped leading zeros
            city = (row.get(cols["city"]) or "").strip()
            state = (row.get(cols["state"]) or "").strip().upper()
            country = ((row.get(cols["country"]) if cols["country"] else "") or "").strip() or "United States"
            if city and state:
                yield zip5, city, state, country


def import_csv_to_sqlite(csv_path, db_path):
    rows = list(read_rows(csv_path))
    conn = sqlite3.connect(db_path)
    try:
        with conn:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS zips (
                       zip     TEXT PRIMARY KEY,
                       city    TEXT NOT NULL,
                       state   TEXT NOT NULL,
                       country TEXT NOT NULL DEFAULT 'United States'
                   )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_zips_state ON zips(state)")
            conn.executemany("INSERT OR REPLACE INTO zips (zip, city, state, country) VALUES (?, ?, ?, ?)", rows)
    finally:
        conn.close()
    return len(rows)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python import_zips.py <path_to_csv> [zips.db]")
        sys.exit(1)
    csv_file = Path(sys.argv[1])
    db_file = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("zips.db")
    print(f"Imported {import_csv_to_sqlite(csv_file, db_file)} ZIP records into {db_file}")
