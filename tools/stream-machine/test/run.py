"""Runs the Stream Machine tests and ends with the same "=== N passed, M failed ===" line the repo's other suites
print, so scripts/test-all.js can add them up. Python 3 is all it needs, and nothing here uses the network."""
import sys
import unittest
from pathlib import Path

here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
result = unittest.TextTestRunner(verbosity=0, stream=sys.stderr).run(unittest.defaultTestLoader.discover(str(here), "test_*.py"))
failed = len(result.failures) + len(result.errors)
passed = result.testsRun - failed - len(result.skipped)
print(f"=== {passed} passed, {failed} failed ===")
sys.exit(1 if failed or not result.wasSuccessful() else 0)
