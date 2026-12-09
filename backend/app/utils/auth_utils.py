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

"""Organization scope dependency.

The organization a request acts on must be derived from the authenticated user,
never from a client-supplied header alone. An ``X-Org-Id`` header is honoured
only when the caller may act on that organization: admins/system admins may
scope to any org, everyone else only to their own. Anything else is a 403 so a
tenant cannot read another tenant's data by setting a header.

The user lookup is optional so read-only endpoints that happen to take
``get_org_id`` keep serving anonymous callers (whose scope is None). Endpoints
that require identity declare ``require_auth`` themselves.
"""

import uuid
from typing import Optional

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import optional_auth
from app.core.database import get_db
from app.models.models import User


def _normalize_org_id(raw_org_id: str) -> str:
    try:
        return str(uuid.UUID(str(raw_org_id)))
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid X-Org-Id header",
        ) from exc


async def get_org_id(
    x_org_id: Optional[str] = Header(None),
    current_user: Optional[User] = Depends(optional_auth),
    db: Session = Depends(get_db),
) -> Optional[str]:
    """Resolve the effective organization id for the request."""
    user_org_id = str(current_user.organization_id) if current_user and current_user.organization_id else None

    if not x_org_id:
        return user_org_id

    requested_org_id = _normalize_org_id(x_org_id)

    if current_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to scope by organization",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if current_user.role in ("admin", "system_admin"):
        return requested_org_id

    if user_org_id == requested_org_id:
        return requested_org_id

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Cannot access another organization's data",
    )
