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
