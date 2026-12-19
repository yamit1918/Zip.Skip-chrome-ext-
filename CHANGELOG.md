# Changelog

## 1.0.0 (2026-12-18)
First release, built from the skip.zip chat notes.

- Chrome / Edge extension (Manifest V3): Tab jumps from Street/Apt to ZIP; typing a ZIP fills empty City, State, Country.
- Bundled offline table of 41,748 US ZIPs (no network, no host permissions).
- Never overwrites typed values; skips password/card/email/phone; leaves custom dropdowns alone.
- Popup: master switch, per-feature switches, per-site disable. Alt+Shift+Z shortcut. OFF badge.
- AutoHotkey v2 edition: reads `zips.tsv`, configurable field order via `settings.ini`, clipboard preserved, stuck-modifier protection.
- Tools: CSV -> SQLite importer, one-shot data builder, data smoke test, release packager (Python + PowerShell).
- 31 end-to-end browser tests.

Fixed relative to the chat-draft code:
- Sample row `84075` was labelled "Roy, UT". It is Syracuse (Roy is 84067). The full table replaces hand-typed samples.
- State matching used substring search, so "Virginia" could match "West Virginia". Now exact.
- Filling fields on a ZIP change is scoped to the nearest address block instead of the whole page.
