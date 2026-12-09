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

"""Run eval/load from the Lab API and read the resulting reports back.

The UI uses these endpoints, so the checks here are the contract the Lab page
relies on: a bounded run returns a verdict plus Markdown, a report lands in the
report directory, and the report endpoints refuse path traversal.
"""

from __future__ import annotations

import pytest

from .conftest import auth_headers, make_user


@pytest.fixture()
def report_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("REPORT_DIR", str(tmp_path))
    return tmp_path


def test_eval_endpoint_returns_report_and_writes_files(client, db, cleanup, report_dir):
    admin = make_user(db, "admin")

    response = client.post(
        "/ops/lab/eval",
        json={"scenarios": ["structuring-ring"]},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["report"]["verdict"] in ("PASS", "FAIL")
    assert data["report"]["scenario_count"] == 1
    assert "Sentinel engine evaluation" in data["markdown"]
    assert (report_dir / data["markdown_name"]).is_file()
    assert (report_dir / data["json_name"]).is_file()


def test_load_endpoint_is_bounded_and_cleans_up(client, db, cleanup, report_dir):
    from app.models.models import Wallet

    admin = make_user(db, "admin")

    response = client.post(
        "/ops/lab/load",
        json={"wallets": 50, "tx_per_wallet": 2, "scan_sample": 3, "cleanup": True},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    report = data["report"]
    assert report["seed"]["wallet_count"] == 50
    assert report["seed"]["transaction_count"] == 100
    assert report["cleanup"]["wallets"] == 50
    assert report["verdict"] in ("PASS", "FAIL")
    scenario = report["seed"]["scenario_id"]
    assert db.query(Wallet).filter(Wallet.scenario_id == scenario).count() == 0


def test_load_endpoint_clamps_oversized_requests(client, db, cleanup, report_dir, monkeypatch):
    from app import lab_runs

    # Lower the caps instead of seeding the real 20k x 20 universe just to prove
    # the clamp works.
    monkeypatch.setattr(lab_runs, "MAX_LOAD_WALLETS", 7)
    monkeypatch.setattr(lab_runs, "MAX_LOAD_TX_PER_WALLET", 2)
    monkeypatch.setattr(lab_runs, "MAX_LOAD_SCAN_SAMPLE", 3)
    admin = make_user(db, "admin")

    response = client.post(
        "/ops/lab/load",
        json={"wallets": 10_000_000, "tx_per_wallet": 10_000, "scan_sample": 10_000},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200, response.text
    seed = response.json()["data"]["report"]["seed"]
    assert seed["wallet_count"] == 7
    assert seed["transaction_count"] == 14
    assert response.json()["data"]["report"]["scan"]["sample"] == 3


def test_reports_list_and_fetch(client, db, cleanup, report_dir):
    admin = make_user(db, "admin")
    (report_dir / "eval-test.md").write_text("# Sentinel engine evaluation\nbody", encoding="utf-8")
    (report_dir / "eval-test.json").write_text("{}", encoding="utf-8")

    listing = client.get("/ops/lab/reports", headers=auth_headers(admin))
    assert listing.status_code == 200, listing.text
    names = [item["name"] for item in listing.json()["data"]["items"]]
    assert "eval-test.md" in names

    fetched = client.get("/ops/lab/reports/eval-test.md", headers=auth_headers(admin))
    assert fetched.status_code == 200, fetched.text
    assert "Sentinel engine evaluation" in fetched.json()["data"]["content"]

    missing = client.get("/ops/lab/reports/nope.md", headers=auth_headers(admin))
    assert missing.status_code == 404

    traversal = client.get(
        "/ops/lab/reports/..%2F..%2Fetc%2Fpasswd", headers=auth_headers(admin)
    )
    assert traversal.status_code == 404


def test_report_retention_keeps_the_newest(client, db, cleanup, report_dir, monkeypatch):
    from app import lab_runs

    monkeypatch.setattr(lab_runs, "DEFAULT_RETENTION", 2)
    for index in range(5):
        (report_dir / f"eval-old{index}.md").write_text(f"# {index}", encoding="utf-8")

    lab_runs._prune("eval")

    remaining = sorted(path.name for path in report_dir.glob("eval-*.md"))
    assert remaining == ["eval-old3.md", "eval-old4.md"]


def test_lab_run_endpoints_require_admin(client, db, cleanup, report_dir):
    user = make_user(db, "user")

    for path in ("/ops/lab/eval", "/ops/lab/load"):
        response = client.post(path, json={}, headers=auth_headers(user))
        assert response.status_code == 403, (path, response.text)

    listing = client.get("/ops/lab/reports", headers=auth_headers(user))
    assert listing.status_code == 403
