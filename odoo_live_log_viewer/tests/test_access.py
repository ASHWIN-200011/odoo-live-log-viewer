"""Odoo integration tests; require an installed Odoo 20 test database."""

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from ..services.access import USER_PARAMETER, may_view_logs


@tagged("post_install", "-at_install")
class TestLiveLogAccess(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.viewer = new_test_user(cls.env, login="llv_viewer", groups="base.group_user")
        cls.other = new_test_user(cls.env, login="llv_other", groups="base.group_user")
        cls.portal = new_test_user(cls.env, login="llv_portal", groups="base.group_portal")
        cls.parameters = cls.env["ir.config_parameter"].sudo()

    def select(self, user):
        self.parameters.set_int(USER_PARAMETER, user.id if user else None)

    def test_default_is_disabled(self):
        self.select(False)
        self.assertFalse(may_view_logs(self.env))
        self.assertFalse(may_view_logs(self.env(user=self.viewer)))

    def test_only_selected_internal_user_is_allowed(self):
        self.select(self.viewer)
        self.assertTrue(may_view_logs(self.env(user=self.viewer)))
        self.assertFalse(may_view_logs(self.env(user=self.other)))
        self.assertFalse(may_view_logs(self.env))

    def test_reassignment_revokes_old_user(self):
        self.select(self.viewer)
        self.assertTrue(may_view_logs(self.env(user=self.viewer)))
        self.select(self.other)
        self.assertFalse(may_view_logs(self.env(user=self.viewer)))
        self.assertTrue(may_view_logs(self.env(user=self.other)))

    def test_portal_and_archived_users_are_rejected(self):
        self.select(self.portal)
        self.assertFalse(may_view_logs(self.env(user=self.portal)))
        self.select(self.viewer)
        self.viewer.active = False
        self.assertFalse(may_view_logs(self.env(user=self.viewer)))

    def test_action_checks_saved_selection(self):
        self.select(self.viewer)
        action = self.env["res.config.settings"].with_user(self.viewer).action_open_live_logs()
        self.assertEqual(action["target"], "new")
        self.assertIn("/live_log_viewer?db=", action["url"])
        with self.assertRaises(AccessError):
            self.env["res.config.settings"].with_user(self.other).action_open_live_logs()

    def test_setting_rejects_portal_user(self):
        with self.assertRaises(ValidationError), self.cr.savepoint():
            self.env["res.config.settings"].create({"live_log_viewer_user_id": self.portal.id})

    def test_non_admin_cannot_configure(self):
        self.select(self.viewer)
        settings = self.env["res.config.settings"].with_user(self.viewer)
        with self.assertRaises(AccessError):
            settings.set_values()
        with self.assertRaises(AccessError):
            settings.create({"live_log_viewer_user_id": self.other.id})
        self.assertTrue(may_view_logs(self.env(user=self.viewer)))
