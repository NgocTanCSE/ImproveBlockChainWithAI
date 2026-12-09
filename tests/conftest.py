# Copyright 2026 Blockchain AI Sentinel contributors
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Project-level test environment.

Importing ``app.audit`` (or any ``app.*`` module) reads ``DATABASE_URL`` at import
time, and pytest imports test modules before any fixture runs. Without this file a
combined run such as ``pytest backend/tests tests ai/tests`` connects to the
default host ``db`` and every test errors while running the same suites
individually passes.
"""

from __future__ import annotations

import os

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://blockchain:blockchain_main@127.0.0.1:55434/blockchain_main",
)

os.environ.setdefault("DATABASE_URL", TEST_DATABASE_URL)
os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("AUTH_DISABLED", "false")
os.environ.setdefault("JWT_SECRET_KEY", "test-only-secret-not-for-production")
os.environ.setdefault("ML_SCORING_MODE", "shadow")
