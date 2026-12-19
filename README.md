# skip.zip: Skip to ZIP

[![CI](https://github.com/yamit1918/Zip.Skip-chrome-ext-/actions/workflows/ci.yml/badge.svg)](https://github.com/yamit1918/Zip.Skip-chrome-ext-/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A Chrome / Edge extension (plus an optional AutoHotkey edition) that speeds up address forms. 100% offline, no tracking.

<p align="center"><img src="docs/popup.png" alt="The Skip to ZIP popup" width="300"></p>

Address forms ask for **Street → City → State → ZIP → Country**. You only really need to type the street and the ZIP. This tool does the rest.

| What you do | What happens |
|---|---|
| Type your street, press **Tab** | Focus jumps straight to **ZIP** (City / State / County skipped) |
| Type or paste the **ZIP** | Empty **City, State, Country** fill themselves, correctly |
| Anything you typed yourself | Never overwritten |

Two editions live in this bundle:

| | **Browser extension** (recommended) | **AutoHotkey edition** (optional) |
|---|---|---|
| Works in | Chrome, Edge, Brave (any Chromium browser) | Any Windows app, not just browsers |
| How it finds fields | Reads the page (labels, `autocomplete`, ids) | Counts Tabs, so you tell it your form's field order |
| Needs | Nothing to install except the extension | [AutoHotkey v2](https://www.autohotkey.com/) |
| Data | Offline, bundled | Offline, bundled |

**Start with the extension.** Add the AutoHotkey edition only if you need this outside the browser.

---

## 1. Install the extension (2 minutes)

1. Download `skip-to-zip-extension-v1.0.0.zip` from the [**Releases** page](https://github.com/yamit1918/Zip.Skip-chrome-ext-/releases/latest) and unzip it into a folder you will keep, for example `Documents\skip-to-zip`. Chrome runs it from that folder, so don't delete it. `manifest.json` should sit directly inside.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Switch **Developer mode** on (top right).
4. Click **Load unpacked** and pick that folder.
5. Click the puzzle-piece icon and **pin** Skip to ZIP.

Chrome may show a "Disable developer mode extensions" notice on startup. That is normal for unpacked extensions; dismiss it. (Publishing to the Chrome Web Store removes the notice. See *Sharing it*.)

## 2. Use it

- **Toolbar icon** opens the control panel: master switch, "Tab jumps to ZIP", "Auto-fill from ZIP", "Show confirmation", and **Turn off for this site**.
- **Alt+Shift+Z** flips the master switch from the keyboard. A red **OFF** badge shows on the icon when it is off. Rebind the key at `chrome://extensions/shortcuts`.
- **Apartment or suite?** Tab from Street lands on *Apt/Suite* as normal. Tab again to jump to ZIP.
- **Wrong city?** Some ZIPs cover several towns. The extension fills the Postal Service's primary city. Type over it if yours differs. It will not fight you.

### What it won't do (be aware)
- **Custom dropdowns** (Workday, many ATS portals) are not real `<select>` boxes, so the extension leaves State/Country alone. It fills City and a small note says *Pick State yourself*.
- **Shadow-DOM or canvas forms** are invisible to it.
- **US ZIP codes only.** The table is a snapshot of 41,748 active ZIPs. Rebuild it yearly (section 5).
- It runs on `http(s)` pages only, not on Chrome's own pages or the Web Store.

## 3. Privacy

- **No network access at all.** The manifest has no host permissions. The ZIP table ships inside the extension.
- Stored in your browser: four on/off switches and your list of turned-off sites. Not stored: anything you type.
- It ignores password, card, email and phone fields.
- No analytics, no tracking, no remote code.

Full checklist: [`docs/COMPLIANCE-CHECKLIST.md`](docs/COMPLIANCE-CHECKLIST.md).

## 4. Remove it

Click **Turn off** in the popup to pause, or open `chrome://extensions` → **Remove**. That also deletes its stored settings. Then delete the folder.

---

## AutoHotkey edition (optional, Windows)

1. Install [AutoHotkey v2](https://www.autohotkey.com/).
2. Keep everything in the `ahk` folder together: `SkipZip.ahk`, `settings.ini`, `zips.tsv`.
3. Open `settings.ini` and set **Order** to match your form (default `city,state,zip,country`).
4. Double-click `SkipZip.ahk`. A tray icon appears.
5. Click in the ZIP box, type the ZIP, press **Alt+Z**. The script reads the ZIP, then Tabs back to the first field and types City, State, Country.

| Key | Does |
|---|---|
| Alt+Z | Fill from the ZIP in the focused field |
| Ctrl+Alt+Z | Script on/off (also in the tray menu) |
| Ctrl+Alt+R | Panic: release any stuck Alt/Ctrl/Shift/Win |

Built in: your clipboard is saved and restored, hotkey modifiers are waited out before typing, and a `try/finally` always releases keys. All settings live in `settings.ini`.

**Know the trade-off:** it counts Tabs, so if a portal adds a field the order breaks. That is why the browser extension is the main edition. Compiled AHK `.exe` files sometimes trigger Windows Defender or SmartScreen warnings. Running the `.ahk` source avoids that.

---

## 5. For maintainers

```
skip-zip/
├─ extension/            the browser extension (this is what you ship)
│  ├─ manifest.json  background.js  content.js  popup.*  icons/  data/zips.json
├─ ahk/                  SkipZip.ahk  settings.ini  zips.tsv
├─ tools/
│  ├─ build_data.py      source -> CSV + SQLite + JSON + TSV in one go
│  ├─ import_zips.py     standalone CSV -> SQLite importer
│  ├─ smoke_test.py      refuses bad data (run before every release)
│  ├─ package.py         validate + build release zips + SHA256
│  └─ package.ps1        Windows no-Python version of the extension zip
├─ tests/                31 real-browser tests (Playwright + Chromium)
├─ data/                 us_zips.csv, zips.db (SQLite; optional)
├─ docs/                 COMPLIANCE-CHECKLIST.md
└─ .github/workflows/    CI: runs the data check + browser tests on every push
```

```bash
# refresh the ZIP data (needs: pip install zipcodes), or pass --csv your.csv
python tools/build_data.py
python tools/smoke_test.py

# run the browser tests
cd tests && npm i playwright && npx playwright install chromium && node run_tests.js

# build the release
python tools/package.py          # -> dist/*.zip + dist/SHA256SUMS.txt
```

SQLite is a convenience, not a dependency: the extension reads `zips.json` and the AHK script reads `zips.tsv`. Query the database yourself with `sqlite3 data/zips.db "select * from zips where zip='76102'"`.

### Adding support for a stubborn site
Field detection lives in `roleOf()` in `extension/content.js`. It trusts `autocomplete` attributes first, then falls back to names, ids, placeholders and labels. Add a pattern there, add a small page to `tests/pages/`, add a test, and re-run.

### Sharing it
- **Quickest:** send the extension zip plus `SHA256SUMS.txt`. The receiver follows section 1.
- **Cleanest for non-technical people:** publish to the Chrome Web Store (small one-time developer fee, review wait). It can be *unlisted*, so only people with the link can install. This also removes the developer-mode notice. Edge users can install from the Chrome store with Edge's permission. Use the contents of `skip-to-zip-extension-v1.0.0.zip` as the upload.
- **Don't** put this in Docker. It has to live inside the browser or on the desktop keyboard.

### Publishing a new version on GitHub
1. Bump `version` in `extension/manifest.json` and add a line to `CHANGELOG.md`.
2. Run `python tools/package.py` (or download the `release-zips` file from the latest CI run).
3. On GitHub: **Releases → Draft a new release**, tag it `v1.0.1` (match the manifest), attach `skip-to-zip-extension-v*.zip` and `SHA256SUMS.txt`, and publish.
4. skip2zip.mp4
5. 

https://github.com/user-attachments/assets/fb415d51-bb01-4b42-835a-3aef558418ff



## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Nothing happens | Check the icon: red **OFF** badge? Popup says "Off on this site"? Reload the page once after installing. |
| Jump works but nothing fills | "Auto-fill from ZIP" is off, or the form uses custom dropdowns. See *What it won't do*. |
| Tab doesn't jump | Street box was empty, or an Apt/Suite box sits in between (Tab again), or the site names its fields unusually. See *Adding support for a stubborn site*. |
| AHK: "Click in the ZIP field first" | The field was empty or not focused when you pressed Alt+Z. |
| AHK: a key feels stuck | Press **Ctrl+Alt+R**. |

## More
[Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## License
MIT, no warranty. See [`LICENSE`](LICENSE). The bundled ZIP table comes from an MIT-licensed package; see [`NOTICE.md`](NOTICE.md).
