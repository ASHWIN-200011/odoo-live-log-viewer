from urllib.parse import urlencode

from odoo import models

from ..services.access import may_view_logs


class IrHttp(models.AbstractModel):
    _inherit = "ir.http"

    def session_info(self):
        info = super().session_info()
        allowed = may_view_logs(self.env)
        info["live_log_viewer"] = {
            "allowed": allowed,
            "url": "/live_log_viewer?" + urlencode({"db": self.env.cr.dbname}) if allowed else False,
        }
        return info
