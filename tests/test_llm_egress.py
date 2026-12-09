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

"""The default deployment must not send wallet context to an external LLM."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "backend"))


def _fresh_analyst(monkeypatch, token: str, allow: str | None):
    for key in ("ALLOW_EXTERNAL_LLM", "CLOUDFLARE_API_TOKEN", "CF_ACCOUNT_ID"):
        monkeypatch.delenv(key, raising=False)
    if token:
        monkeypatch.setenv("CLOUDFLARE_API_TOKEN", token)
        monkeypatch.setenv("CF_ACCOUNT_ID", "account-id")
    if allow is not None:
        monkeypatch.setenv("ALLOW_EXTERNAL_LLM", allow)

    # Re-import so module-level config constants pick up the patched env.
    for name in ("ai.security_analyst", "app.core.config"):
        sys.modules.pop(name, None)

    from ai.security_analyst import SecurityAnalyst

    return SecurityAnalyst()


def test_credentials_alone_do_not_enable_egress(monkeypatch):
    analyst = _fresh_analyst(monkeypatch, token="test-token", allow=None)
    assert analyst.configured is True
    assert analyst.enabled is False


def test_explicit_opt_in_enables_egress(monkeypatch):
    analyst = _fresh_analyst(monkeypatch, token="test-token", allow="1")
    assert analyst.enabled is True


def test_no_credentials_means_disabled(monkeypatch):
    analyst = _fresh_analyst(monkeypatch, token="", allow="1")
    assert analyst.configured is False
    assert analyst.enabled is False


def test_disabled_client_returns_local_string_without_network(monkeypatch):
    analyst = _fresh_analyst(monkeypatch, token="test-token", allow=None)
    called = {"post": 0}

    import requests

    original = requests.post

    def guard(*args, **kwargs):  # pragma: no cover - must never run
        called["post"] += 1
        raise AssertionError("external LLM call attempted while disabled")

    monkeypatch.setattr(requests, "post", guard)
    try:
        answer = analyst.analyze_threat(
            wallet_address="0x" + "1" * 40,
            risk_score=88.0,
            risk_level="HIGH",
            detections={},
            transaction_summary="1 tx",
        )
    finally:
        monkeypatch.setattr(requests, "post", original)

    assert called["post"] == 0
    assert isinstance(answer, str)
    assert answer
