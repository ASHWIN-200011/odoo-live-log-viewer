USER_PARAMETER = "odoo_live_log_viewer.user_id"


def may_view_logs(env):
    """Settings administrators do not implicitly bypass the selected user."""
    selected_id = env["ir.config_parameter"].sudo().get_int(USER_PARAMETER, 0)
    user = env.user
    return bool(user.active and not user.share and user.id == selected_id)
