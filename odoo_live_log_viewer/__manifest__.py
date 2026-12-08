{
    "name": "Odoo Live Log Viewer",
    "summary": "Watch the current instance's server logs in a separate browser tab",
    "version": "20.0.1.1.2",
    "images": ["static/description/logger.png"],
    "category": "Administration",
    "author": "Ashwin P",
    "support": "aswinramesh94@gmail.com",
    "license": "LGPL-3",
    "depends": ["base_setup", "web"],
    "data": [
        "views/res_config_settings_views.xml",
        "views/log_viewer_templates.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "odoo_live_log_viewer/static/src/js/user_menu.js",
        ],
        "odoo_live_log_viewer.assets_viewer": [
            "odoo_live_log_viewer/static/src/css/log_viewer.css",
            "odoo_live_log_viewer/static/src/js/log_viewer.js",
        ],
    },
    "application": False,
    "installable": True,
    "auto_install": False,
    "uninstall_hook": "uninstall_hook",
}
