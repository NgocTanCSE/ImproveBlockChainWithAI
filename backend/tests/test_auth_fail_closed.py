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

"""Fail-closed authentication and tenant scoping."""

from __future__ import annotations

from .conftest import auth_headers, make_user


def test_admin_endpoint_rejects_anonymous(client):
    response = client.get("/ops/system/organizations")
    assert response.status_code == 401


def test_admin_endpoint_rejects_analyst(client, db):
    analyst = make_user(db, "security_analyst")
    response = client.get("/ops/system/organizations", headers=auth_headers(analyst))
    assert response.status_code == 403


def test_admin_endpoint_allows_admin(client, db):
    admin = make_user(db, "admin")
    response = client.get("/ops/system/organizations", headers=auth_headers(admin))
    assert response.status_code == 200


def test_user_listing_is_admin_only(client, db):
    user = make_user(db, "user")
    assert client.get("/auth/users").status_code == 401
    assert client.get("/auth/users", headers=auth_headers(user)).status_code == 403

    admin = make_user(db, "admin")
    response = client.get("/auth/users", headers=auth_headers(admin))
    assert response.status_code == 200
    assert "users" in response.json()


def test_invalid_token_is_rejected(client):
    response = client.get("/cases", headers={"Authorization": "Bearer not-a-token"})
    assert response.status_code == 401


def test_registration_cannot_inject_role(client):
    response = client.post(
        "/auth/register",
        json={
            "username": "roleinject",
            "email": "roleinject@example.com",
            "password": "StrongPass@123",
            "role": "admin",
        },
    )
    assert response.status_code == 422


def test_bootstrap_admin_is_one_time(client, db):
    first = client.post(
        "/auth/bootstrap-admin",
        json={
            "username": "bootstrapadmin",
            "email": "bootstrap@example.com",
            "password": "StrongPass@123",
        },
    )
    assert first.status_code in (201, 409)
    if first.status_code == 201:
        second = client.post(
            "/auth/bootstrap-admin",
            json={
                "username": "bootstrapadmin2",
                "email": "bootstrap2@example.com",
                "password": "StrongPass@123",
            },
        )
        assert second.status_code == 409


def test_send_requires_authentication(client):
    response = client.post(
        "/send",
        json={"sender": "0x" + "1" * 40, "receiver": "0x" + "2" * 40, "amount": 1},
    )
    assert response.status_code == 401


def test_diagnostics_delete_requires_authentication(client):
    response = client.delete("/admin/diagnostics/logs")
    assert response.status_code == 401


def test_org_header_is_scoped_to_the_token(client, db, cleanup):
    """X-Org-Id from another tenant must not widen a non-admin caller's scope."""
    from app.models.models import Organization

    org_a = Organization(name="Org A", slug="org-a")
    org_b = Organization(name="Org B", slug="org-b")
    db.add_all([org_a, org_b])
    db.commit()

    from app.auth import get_password_hash
    from app.models.models import User
    import uuid as _uuid

    analyst = User(
        username=_uuid.uuid4().hex[:8],
        email=f"{_uuid.uuid4().hex[:8]}@example.com",
        password_hash=get_password_hash("StrongPass@123"),
        role="security_analyst",
        organization_id=org_a.id,
        is_active=True,
    )
    db.add(analyst)
    db.commit()
    db.refresh(analyst)

    headers = auth_headers(analyst)
    own = client.get(
        "/ops/compliance/policy-rules",
        headers={**headers, "X-Org-Id": str(org_a.id)},
    )
    foreign = client.get(
        "/ops/compliance/policy-rules",
        headers={**headers, "X-Org-Id": str(org_b.id)},
    )
    assert own.status_code == 200
    assert foreign.status_code == 403

    anonymous = client.get(
        "/ops/compliance/policy-rules",
        headers={"X-Org-Id": str(org_a.id)},
    )
    assert anonymous.status_code in (401, 403)


def test_org_header_cannot_be_used_anonymously(client):
    response = client.get(
        "/ops/compliance/policy-rules",
        headers={"X-Org-Id": "00000000-0000-0000-0000-000000000000"},
    )
    assert response.status_code in (401, 403)
