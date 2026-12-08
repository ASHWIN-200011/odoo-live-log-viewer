from urllib.parse import urlencode

from werkzeug.exceptions import Forbidden

from odoo import http
from odoo.http import request
from odoo.tools import config

from ..services.access import may_view_logs
from ..services.log_reader import LogSourceError, get_log_path, read_log


HEADERS = [
    ("Cache-Control", "no-store, private"),
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "same-origin"),
    ("X-Frame-Options", "DENY"),
]


class LiveLogViewer(http.Controller):
    @http.route(
        "/live_log_viewer/access", type="http", auth="user",
        methods=["GET"], save_session=False,
    )
    def access(self, **kwargs):
        allowed = may_view_logs(request.env)
        url = "/live_log_viewer?" + urlencode({"db": request.env.cr.dbname})
        return request.make_json_response(
            {"allowed": allowed, "url": url if allowed else False}, headers=HEADERS,
        )

    @http.route(
        "/live_log_viewer", type="http", auth="user",
        methods=["GET"], save_session=False,
    )
    def viewer(self, **kwargs):
        if not may_view_logs(request.env):
            raise Forbidden("You are not the configured Live Log Viewer User.")
        return request.render(
            "odoo_live_log_viewer.viewer_page",
            {"database_name": request.env.cr.dbname}, headers=HEADERS,
        )

    @http.route(
        "/live_log_viewer/read", type="http", auth="user",
        methods=["GET"], save_session=False,
    )
    def read(self, cursor=None, **kwargs):
        # Always check the saved configuration, even for an already-open tab.
        if not may_view_logs(request.env):
            return request.make_json_response(
                {"error": "Log access was denied or revoked."}, status=403, headers=HEADERS,
            )
        try:
            path = get_log_path(config, request.env.cr.dbname)
            result = read_log(path, cursor)
        except ValueError:
            return request.make_json_response(
                {"error": "Invalid log cursor. Reload the viewer."}, status=400, headers=HEADERS,
            )
        except LogSourceError as exc:
            return request.make_json_response({"error": str(exc)}, status=409, headers=HEADERS)
        except OSError:
            return request.make_json_response(
                {"error": "The Odoo log file is unavailable. Ask the server administrator "
                          "to check that it exists, is a regular file (not a symlink), "
                          "and is readable by the Odoo service user."},
                status=503, headers=HEADERS,
            )
        return request.make_json_response(result, headers=HEADERS)
