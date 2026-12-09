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

"""Pytest configuration: make ai/** and backend/** importable without installs."""
import os
import sys

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
AI_DIR = os.path.dirname(TESTS_DIR)
PROJECT_ROOT = os.path.dirname(AI_DIR)
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")

for path in (PROJECT_ROOT, BACKEND_DIR):
    if path not in sys.path:
        sys.path.insert(0, path)
