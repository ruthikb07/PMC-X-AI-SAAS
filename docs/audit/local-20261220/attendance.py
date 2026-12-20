"""Keep the unmodified repository test's screenshot in this run's isolated directory."""
import os
from pathlib import Path
import sys
sys.path.insert(0, str(Path("tests").resolve()))
import android_field
import android_attendance
root = Path(os.environ["EVIDENCE_DIR"]).resolve()
assert root.parent == Path(".local/test-evidence").resolve() and root.name.startswith("cos_pilot_")
(root / "docs/design").mkdir(parents=True)
android_attendance.ROOT = root
android_attendance.ART = android_field.ART = root
assert android_field.SERIAL == "emulator-5582"
assert android_field.ORIGIN == "http://127.0.0.1:3210"
android_attendance.run()
