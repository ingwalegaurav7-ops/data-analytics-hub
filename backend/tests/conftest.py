import os
import shutil
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Keep tests away from the developer's real local dataset library.
TEST_DATA_DIR = Path(tempfile.mkdtemp(prefix="salesiq-tests-"))
os.environ["DATA_DIR"] = str(TEST_DATA_DIR)


@pytest.fixture(scope="session", autouse=True)
def _temporary_data_dir():
    yield
    shutil.rmtree(TEST_DATA_DIR, ignore_errors=True)
