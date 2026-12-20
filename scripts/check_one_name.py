#!/usr/bin/env python3
"""One name everywhere: the product's old spelling only where it is understood (#258, #940).

The project was first spelled "PsyNewView". That spelling is still read (the
package name, the settings file, environment variables, browser settings), but
only by the code listed in ALLOWED. Anything else in the repository that has
it is a mistake.

Standard library only, so it runs anywhere in well under a second:
``backend/tests/test_one_name.py`` calls it, and the frontend CI job runs it
directly (#940), since a frontend-only PR skips the backend tests and once
turned devel red that way (#909, fixed by #924).

Usage: ``python3 scripts/check_one_name.py`` -- exits 1 and names the files.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]

#: Where the old spelling is allowed: the code that understands it.
ALLOWED = {
    "backend/app/services/env_names.py",
    "backend/app/services/app_config.py",
    "backend/app/services/settings_info.py",
    "backend/tests/test_one_name.py",
    "frontend/src/migrateStorageNames.ts",
    "frontend/src/migrateStorageNames.test.ts",
    # This check itself.
    "scripts/check_one_name.py",
    # The code scan's old-name check looks for it, and its tests write it (#243).
    "scripts/code_scan.py",
    "backend/tests/test_code_scan.py",
    # The e2e harness guards the old preferences file too, which the app
    # still reads and moves (#738), and the testing doc says so.
    "frontend/playwright.config.ts",
    "docs/testing.md",
    # The show_graph tab setting counts the old storage-key prefixes when it
    # decides who is an existing user (#856), and its tests write them.
    "frontend/src/utils/showGraphTabSetting.ts",
    "frontend/src/utils/showGraphTabSetting.test.ts",
}

OLD = "psy" + "newview"  # split, so this file's own text is not what the search finds


def offenders(repo: Path = REPO) -> list[str]:
    """Tracked files with the old spelling, outside ALLOWED, sorted."""
    tracked = subprocess.run(
        ["git", "grep", "-l", "-i", OLD], cwd=repo, capture_output=True, text=True
    ).stdout.split()
    return sorted(set(tracked) - ALLOWED)


def main() -> int:
    bad = offenders()
    if bad:
        print("The old spelling of PsyNeuView is in files that should not have it (#258):")
        for f in bad:
            print(f"  {f}")
        print("Use PsyNeuView. If the file reads the old name on purpose, add it to ALLOWED in scripts/check_one_name.py.")
        return 1
    print("One name: the old spelling is only where it is understood.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
