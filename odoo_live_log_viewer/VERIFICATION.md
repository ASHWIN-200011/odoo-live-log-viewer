# Verification — customization 20.0.1.1.0

- Python 3 reader suite: 14 tests passed.
- Viewer suite using VS Code's existing Electron Node runtime: 17 checks passed,
  including HTML 503 recovery and selective viewer HTTP noise hiding.
- Python source compilation, XML parsing and manifest/local asset validation passed.
- Headless Chrome rendered the actual QWeb layout and shipped CSS/JS with synthetic
  sample logs for static/description/logger.png; screenshot visually reviewed.
- Added database-backed administrator configuration regression test in test_access.py.
  Odoo integration tests were not run: no isolated test database was supplied. No live
  Odoo HTTP endpoint was reachable on 127.0.0.1:8020 from this environment.
- End-to-end installation, registry rebuild recovery, access RPCs and Apps Store
  acceptance still require verification on an isolated configured Odoo 20 instance.
- No packages installed, Odoo core edits, production configuration changes or publishing.

Commands:

    python3 odoo_live_log_viewer/tests/test_log_reader.py
    ELECTRON_RUN_AS_NODE=1 /snap/code/current/usr/share/code/code odoo_live_log_viewer/tests/test_viewer.cjs

The system default python and node are too old for these suites; use the commands above.

## 20.0.1.1.1 regression

18 viewer checks passed using the existing Electron Node runtime, including the
user's Odoo 20 `odoo.http.server` access format. 14 reader tests passed again.
The pasted excerpt contains startup loading logs and no button_immediate_install
call. Local config inspection confirms INFO logging and workers=0; this can delay
viewer requests during installation. No configuration or core files were changed.
