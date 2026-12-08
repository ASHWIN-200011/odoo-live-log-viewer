# Odoo Live Log Viewer — Odoo 20

## Support and customization

Developed and maintained by Ashwin P.

For technical assistance, functionality enhancements, or customization requests,
email [aswinramesh94@gmail.com](mailto:aswinramesh94@gmail.com).

Please include your Odoo version, module version, and a description of your issue
or requested enhancement. Remove passwords, tokens, and personal data from logs
before sharing them.

Read the current Odoo instance's server log in another browser tab while using
the application. Designed for self-hosted Odoo 20 Community and Enterprise.
This addon depends only on `base_setup` and `web` and uses Python's standard
library. It has no dependency on your SaaS master, Paramiko, Docker APIs, or an
external log service.

## Included functionality

- Settings → General Settings → Live Instance Logs: select one active internal user.
- Open Live Logs button in Settings, visible to the configured user after saving
  and reloading. A user needs existing Settings access to reach that button.
- A Live Logs shortcut in the configured user's avatar/user menu. This also
  supports internal users who have no Settings access; it grants no extra
  administration privileges.
- A separate browser tab with the original database and login session.
- Incremental updates every two seconds; bounded catch-up requests for backlogs.
- Initial tail of up to 200 lines within the last 128 KiB.
- Level filtering, search over loaded lines, pause/resume, auto-scroll, line wrap,
  clear screen, and a download of the currently visible lines.
- Up to 3,000 loaded lines per tab; Python traceback continuation lines retain
  the preceding log entry's level.
- Rotation/replacement detection, detectable truncation recovery, bounded reads,
  and preservation of UTF-8 characters split across reads.
- Backend authorization on the page and every log request. Clearing/reassigning
  the selected user revokes the old user's access on their next request.

## Configure the Odoo service first

This version deliberately supports a dedicated Odoo process/container serving
**one database only**, with a dedicated log file for that instance. It refuses
to serve logs if `db_name` is empty, contains multiple databases, or does not
match the current database. A `dbfilter` on its own is insufficient.

Add or update these entries in the existing `[options]` section of `odoo.conf`:

```ini
[options]
db_name = your_database_name
logfile = /var/log/odoo/odoo-server.log
log_level = info
```

Replace the database name and use the log path appropriate for your deployment.
The Odoo service user must be able to create/write/read the file and access its
parent directory. The log source must be a regular file, not a symlink. Restart
Odoo after changing its server configuration. Do not reuse a file containing
other tenants' historical logs. The module cannot verify the origin of text
already present in a file.

For Docker, these settings and paths refer to the **Odoo application container**.
Use the existing mounted `odoo.conf`, and create a writable log directory inside
the container or mount an appropriate directory/volume. Docker console output
alone is insufficient. There is no need to mount the Docker socket or connect
to the host over SSH.

For updates during long requests, the Odoo process needs spare request capacity.
A production setup with multiple HTTP workers can continue serving log requests
while another worker handles an operation. A blocked sole worker may also block
the viewer. This addon does not change the service's worker configuration.

## Install

1. Extract the ZIP. Copy the **`odoo_live_log_viewer` directory itself** into a
   directory already present in your Odoo `addons_path`.
2. Restart Odoo to load the new Python code.
3. Enable developer mode, update the Apps list, search for **Odoo Live Log Viewer**,
   and install it. Remove the default **Apps** filter if it hides technical addons.
4. As a Settings administrator, open **Settings → General Settings → Live Instance
   Logs**, select **Live Log Viewer User**, and save.
5. Reload the selected user's Odoo tab. Open **Live Logs** from the user menu,
   or use **Open Live Logs** in Settings if that user already has Settings access.
6. Keep the viewer tab open and perform operations in your original tab.

No user is automatically authorized during installation. Leave the selector
empty to disable access. Settings administrators do not implicitly bypass the
selected user. This is a database-wide setting, not a company-specific setting.

## Behaviour and limits

- Logs show the entire configured instance, including other users and cron/jobs.
  This is not a record audit trail or a filter for only the logged-in user's work.
- Only messages written by Odoo/addon logging are available. INFO level does not
  automatically trace every click or every SQL query.
- Pausing stops new requests; resuming reads forward from the last cursor.
  If the file rotates during the pause, the viewer resumes from the new file's
  latest tail, not historical rotated files.
- Clear screen does not delete or truncate the actual file. A request already
  in flight when you clear may be discarded from the screen.
- Download visible exports only the currently loaded, filtered lines. It does
  not download the complete server log or issue a server-side export command.
- Level filters use the standard Odoo timestamp/PID/level format. Custom log
  formats may show unrecognized lines as INFO or as the preceding line's level.
- Extremely long incomplete lines are clipped in the browser to bound memory.
- The viewer uses ordinary short HTTP requests, not a persistent tail process.
  The access requests themselves may appear in the Odoo HTTP access log.
- A crashed/stopped Odoo service cannot serve its own viewer. Transient read and
  network errors retry with backoff; configuration errors, logout, and denied
  access stop updates until the viewer is reopened/reloaded.
- Copy-and-truncate log rotation is detected when the file is shorter than the
  saved position. Truncation followed by fast regrowth past that position between
  polls cannot always be detected; rename-and-reopen rotation is preferable.
- This is for self-hosted servers with filesystem/configuration access, not an
  addon that can bypass a hosting provider's log restrictions.

## Access and data handling

Only the configured active internal user can open/read logs. The source path is
read from server startup configuration; it is never taken from a URL, browser
field, or writable module setting. No shell command is executed. Responses use
no-store caching headers and log content is rendered as text, never as HTML.

The viewer shows **raw log content**. It does not promise automatic secret or
personal-data redaction. Select a trusted user, avoid logging passwords/tokens
in application code, and handle downloaded logs accordingly. Do not deploy
this addon against a shared log file containing other tenants' data.

## Tests and verification

The log-reader tests run independently of Odoo:

```bash
python3 /path/to/odoo_live_log_viewer/tests/test_log_reader.py
```

Odoo integration tests cover selected-user access, reassignment, disabled access,
portal/archived users, Settings validation, and the open-tab action. Run these
on an isolated Odoo 20 test database with the addon on `addons_path`:

```bash
odoo -c /path/to/test-odoo.conf -d test_database -i odoo_live_log_viewer --test-enable --test-tags /odoo_live_log_viewer --stop-after-init --workers=0
```

The package includes `VERIFICATION.md` recording the checks actually performed
during creation. Installation and integration tests require an Odoo 20 runtime;
do not treat source-level validation as proof of installation on your server.

The UI is a standalone dark log viewer. Your existing SaaS master UI was not
copied because `/home/user/odooinfinity` was not available in the build workspace.

## License

LGPL-3.0-or-later. See `LICENSE`.

## Customization release 20.0.1.1.0 (2026-12-08)

- Only Settings administrators (`base.group_system`) can access the selected-user
  configuration field. Direct `set_values` calls also require administrator status.
  Only the saved selected active internal user may view logs; no admin viewing bypass.
- HTTP 5xx responses, including HTML proxy/service errors during module installation,
  retry with backoff without discarding the saved cursor. Installation can block the
  Odoo registry/workers: logs accumulate in the file and appear after recovery.
  Install/configure this viewer and open it BEFORE installing another module.
- Viewer Werkzeug HTTP access lines are hidden from display/search/visible downloads.
  The original file remains unchanged; application errors mentioning the URL remain.
- For installation messages, use `log_level = info` and ensure existing log_handler
  overrides permit `odoo.modules.loading:INFO` and `odoo.modules.module:INFO`.
  Do not remove unrelated required logger configuration. Restart after server config changes.
- Expanded module information includes setup, troubleshooting, limitations, and a
  screenshot of the actual viewer with explicitly synthetic demo logs; icon/cover included.
- Free LGPL-3 listing: no price in manifest. Version is 20.0.1.1.0. Apps Store submission
  requires the vendor account/repository workflow; no publication was performed.

Upgrade: restart the Odoo process, upgrade `odoo_live_log_viewer`, then fully reload
backend and viewer tabs to refresh Python, XML and assets. Preserve the existing
single-database/dedicated-file restrictions. No server configuration was changed.

### Route filter correction — 20.0.1.1.1

The user's Odoo 20 HTTP logger is `odoo.http.server`, not `werkzeug`.
The display/download filter now handles both loggers. Tests cover actual pasted
request formatting, the viewer/read/access routes, retained installation messages,
application errors and unrelated routes. Physical server logs are unchanged.
Restart, upgrade the existing module and reload the viewer to load the new JS.
The supplied excerpt contains startup module loading messages, but no Apps
`button_immediate_install` call; actual installation capture remains unverified.
