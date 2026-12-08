from . import controllers
from . import models


def uninstall_hook(env):
    from .services.access import USER_PARAMETER
    env["ir.config_parameter"].sudo().search([("key", "=", USER_PARAMETER)]).unlink()
