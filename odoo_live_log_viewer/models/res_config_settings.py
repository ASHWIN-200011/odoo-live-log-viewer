from urllib.parse import urlencode

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

from ..services.access import USER_PARAMETER, may_view_logs


class ResConfigSettings(models.TransientModel):
    _inherit = "res.config.settings"

    live_log_viewer_user_id = fields.Many2one(
        "res.users",
        string="Live Log Viewer User",
        config_parameter=USER_PARAMETER,
        groups="base.group_system",
        domain=[("share", "=", False), ("active", "=", True)],
        help="Only this internal user can read this instance's live logs. "
             "Leave empty to disable access. Logs may contain sensitive data.",
    )
    live_log_viewer_can_view = fields.Boolean(compute="_compute_live_log_viewer_can_view")

    def set_values(self):
        # Protect direct RPC calls as well as the normal Settings execute().
        if not self.env.is_admin():
            raise AccessError(_("Only administrators can configure live log access."))
        return super().set_values()

    @api.depends("live_log_viewer_user_id")
    @api.depends_context("uid")
    def _compute_live_log_viewer_can_view(self):
        allowed = may_view_logs(self.env)
        for record in self:
            record.live_log_viewer_can_view = allowed

    @api.constrains("live_log_viewer_user_id")
    def _check_live_log_viewer_user(self):
        for record in self:
            user = record.live_log_viewer_user_id
            if user and (user.share or not user.active):
                raise ValidationError(_("Select an active internal user for live log access."))

    def action_open_live_logs(self):
        if not may_view_logs(self.env):
            raise AccessError(_("Only the configured Live Log Viewer User can open live logs."))
        return {
            "type": "ir.actions.act_url",
            "url": "/live_log_viewer?" + urlencode({"db": self.env.cr.dbname}),
            "target": "new",
        }
