# Third-party data

The ZIP code table (`extension/data/zips.json`, `ahk/zips.tsv`, `data/`) was generated with the
MIT-licensed [`zipcodes`](https://pypi.org/project/zipcodes/) Python package (v3.0.1),
keeping active ZIP codes only (41,748 rows). It is a snapshot. ZIP codes change a little every
year; rebuild with `python tools/build_data.py` to refresh it.
