#!/usr/bin/env python3
"""Rebuild every ZIP data file from one source.

    pip install zipcodes            # maintainer-only; end users never need this
    python tools/build_data.py                      # use the `zipcodes` package
    python tools/build_data.py --csv my_zips.csv    # or your own CSV

Writes:
    data/us_zips.csv                 canonical CSV (zip,city,state,country)
    data/zips.db                     SQLite copy (optional, for power users)
    extension/data/zips.json         compact table bundled in the extension
    ahk/zips.tsv                     table read by the AutoHotkey script
"""
import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_zips import import_csv_to_sqlite, read_rows  # noqa: E402
from states import STATE_NAMES  # noqa: E402

MILITARY_CITIES = {"apo": "APO", "fpo": "FPO", "dpo": "DPO"}


def rows_from_zipcodes_package():
    try:
        import zipcodes
    except ImportError:
        sys.exit("The 'zipcodes' package is needed: pip install zipcodes  (or pass --csv FILE)")
    for z in zipcodes.list_all():
        if not z.get("active", True):
            continue
        city = z["city"].strip()
        city = MILITARY_CITIES.get(city.lower(), city)
        yield z["zip_code"], city, z["state"].upper(), "United States"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", help="build from this CSV instead of the zipcodes package")
    args = ap.parse_args()

    data_dir = ROOT / "data"
    data_dir.mkdir(exist_ok=True)
    csv_path = data_dir / "us_zips.csv"

    if args.csv:
        rows = list(read_rows(args.csv))
    else:
        rows = list(rows_from_zipcodes_package())
    rows = sorted({r[0]: r for r in rows}.values())  # one row per ZIP, sorted

    unknown = sorted({r[2] for r in rows} - set(STATE_NAMES))
    if unknown:
        sys.exit(f"Unknown state codes in source data: {unknown}")

    with csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["zip", "city", "state", "country"])
        w.writerows(rows)

    db_path = data_dir / "zips.db"
    if db_path.exists():
        db_path.unlink()
    import_csv_to_sqlite(csv_path, db_path)

    table = {z: [city, state] for z, city, state, _ in rows}
    (ROOT / "extension" / "data").mkdir(parents=True, exist_ok=True)
    (ROOT / "extension" / "data" / "zips.json").write_text(
        json.dumps(table, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )

    with (ROOT / "ahk" / "zips.tsv").open("w", encoding="utf-8", newline="\n") as f:
        f.write("zip\tcity\tstate\tstate_name\n")
        for z, city, state, _ in rows:
            f.write(f"{z}\t{city}\t{state}\t{STATE_NAMES[state]}\n")

    print(f"Built {len(rows)} ZIP records -> data/us_zips.csv, data/zips.db, extension/data/zips.json, ahk/zips.tsv")


if __name__ == "__main__":
    main()
