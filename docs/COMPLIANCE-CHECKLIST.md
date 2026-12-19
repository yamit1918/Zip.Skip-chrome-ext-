# Skip to ZIP: one-page compliance checklist

Run through this before you hand the tool to anyone else, and before you use it on a work laptop. Tick each box or write down why not.

**Version reviewed:** ______  **Date:** ______  **By:** ______

## 1. Scope and consent
- [ ] The user installed it on purpose and can see its state. The toolbar icon shows an **OFF** badge when it is disabled.
- [ ] It can be switched off in one click (popup) or one keystroke (**Alt+Shift+Z**), globally or per site.
- [ ] It only touches address fields (street, apt, city, state, ZIP, country). It skips password, card, email and phone fields.

## 2. No silent data leaving the machine
- [ ] `manifest.json` has **no `host_permissions`** and no `<all_urls>` permission. `tools/package.py` refuses to build if one appears.
- [ ] `content.js` and `background.js` contain no `fetch(` to a web address, no analytics and no keystroke logging. Quick check: `grep -n "fetch(\|XMLHttpRequest\|WebSocket" extension/*.js`. The only match should be the local `data/zips.json` load in `background.js`.
- [ ] The ZIP table is bundled, so nothing about the user's address is ever sent to a third party.

## 3. Data handling
- [ ] Stored: four on/off switches and a list of disabled sites, in `chrome.storage.local`, on this browser only.
- [ ] Not stored: addresses, names, anything typed into forms. Lookups live in memory and vanish when the tab closes.
- [ ] Wipe path: **Remove** the extension at `chrome://extensions`. That deletes its storage too.

## 4. Safe behavior on forms
- [ ] It never overwrites a field the user typed or chose. It only replaces values it filled itself, when the ZIP changes.
- [ ] A ZIP it does not recognise changes nothing.
- [ ] Custom dropdowns it cannot drive (Workday-style widgets) are left alone, and a small note says "Pick State yourself".
- [ ] Multi-city ZIPs: it fills the city the Postal Service lists as primary. **Check the city on anything official.**
- [ ] Manual fallback: turn it off and type normally. Nothing depends on it.

## 5. Portals, employers and policy
- [ ] I read the acceptable-use policy of my employer or client before loading an unpacked extension on a managed device. Some block it.
- [ ] I will **not** use it to get around CAPTCHAs, rate limits, anti-bot checks or a site's terms. It does not do these things, and it should stay that way.
- [ ] On sites where a wrongly filled address has real cost (legal forms, government filings, payments), I turn it off or double-check every field.

## 6. Release hygiene
- [ ] `python tools/smoke_test.py` says **PASS**.
- [ ] `node tests/run_tests.js` says all tests passed.
- [ ] The release zip came from `python tools/package.py`, and its SHA256 is published with it.
- [ ] The README tells people how to install, turn off and remove it.
- [ ] Shipped **as-is, no warranty** (see `LICENSE`).
