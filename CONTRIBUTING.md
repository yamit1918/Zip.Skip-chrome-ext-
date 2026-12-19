# Contributing

Bug reports with a page name or URL where a form misbehaves are the most useful thing you can send.

To change code:

1. Field detection lives in `roleOf()` in `extension/content.js`.
2. Add a small page for your case in `tests/pages/` and a test in `tests/run_tests.js`.
3. Run everything:
   ```bash
   python tools/smoke_test.py
   cd tests && npm install && npx playwright install chromium && node run_tests.js
   ```
4. Open a pull request. CI runs the same checks.

Keep the extension offline: no `fetch` to the web, no `host_permissions`, no analytics.
Update `CHANGELOG.md`, and bump `version` in `extension/manifest.json` for user-visible changes.
