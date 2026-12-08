/** @odoo-module **/

import { registry } from "@web/core/registry";
import { _t } from "@web/core/l10n/translation";
import { session } from "@web/session";

registry.category("user_menuitems").add("live_log_viewer", () => ({
    type: "item",
    id: "live_log_viewer",
    description: _t("Live Logs"),
    hide: !session.live_log_viewer?.allowed,
    href: session.live_log_viewer?.url || "#",
    callback: () => {
        if (session.live_log_viewer?.allowed) {
            window.open(session.live_log_viewer.url, "_blank", "noopener,noreferrer");
        }
    },
    sequence: 65,
}));
