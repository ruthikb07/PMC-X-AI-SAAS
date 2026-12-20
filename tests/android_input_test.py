"""Only dismiss the IME when Android actually has it open."""
from unittest import TestCase, main
from xml.etree import ElementTree as ET
from unittest.mock import patch

import android_field as field


class FieldInput(TestCase):
    def test_back_key_must_not_exit_the_app_when_no_keyboard_was_open(self):
        for shown in (False, True):
            with self.subTest(shown=shown):
                calls = []

                def adb(*args):
                    calls.append(args)
                    return "mInputShown=" + ("true" if shown else "false")

                with patch.object(field, "tap"), patch.object(field, "adb", adb):
                    field.enter("Email", "entry")
                self.assertIn(("shell", "input", "text", "entry"), calls)
                self.assertEqual(calls.count(("shell", "input", "keyevent", "4")), int(shown))

    def test_clipped_site_action_at_top_is_scrolled_back_into_view(self):
        clipped = ET.fromstring('<node text="Record site conditions" bounds="[32,0][654,0]" />')
        shown = ET.fromstring('<node text="Record site conditions" bounds="[32,370][654,470]" />')
        with patch.object(field, "screen", side_effect=[clipped, shown]), patch.object(field, "adb") as adb:
            self.assertEqual(field.find("Record site conditions", allow_scroll=True), (343, 420))
            args = adb.call_args.args
            self.assertEqual(args[2], "swipe")
            self.assertLess(int(args[4]), int(args[6]))

    def test_failed_ui_dump_never_reuses_a_previous_success(self):
        stale = '<hierarchy><node text="Old status"/></hierarchy>'
        fresh = '<hierarchy><node text="Actual status"/></hierarchy>'
        attempts = []

        def adb(*args):
            if "cat" in args:
                return stale
            attempts.append(args)
            return "ERROR: could not get idle state." if len(attempts) == 1 else fresh + "UI hierarchy dumped"

        with patch.object(field, "adb", adb), patch.object(field.time, "sleep"):
            self.assertEqual(field.screen().find("node").get("text"), "Actual status")
            self.assertEqual(len(attempts), 2)

    def test_first_sign_in_frame_cannot_override_a_session_restored_on_startup(self):
        first = ET.fromstring('<node text="Field sign in" />')
        ready = ET.fromstring('<node text="Account" />')
        with patch.object(field, "adb", side_effect=["ConstructionOS_API36","1","package:test"]), patch.object(field, "launch"), patch.object(field, "screen", side_effect=[first,ready,ready]), patch.object(field, "tap", side_effect=RuntimeError("reached account")), patch.object(field.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "reached account"):
                field.ensure_test_sign_in()


if __name__ == "__main__":
    main()
