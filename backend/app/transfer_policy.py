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

"""Transfer-policy resolution shared by screening and risk-result payloads.

A single active global rule is the source of truth. If no rule exists the
engine keeps the historical 80/blacklist/suspended defaults so older databases
do not silently stop blocking.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from sqlalchemy.orm import Session

from app.models.models import PolicyRule


@dataclass(frozen=True)
class TransferPolicy:
    rule: Optional[PolicyRule]
    threshold: float
    block_blacklisted: bool
    block_suspended: bool
    version: str

    @property
    def rule_name(self) -> Optional[str]:
        return self.rule.rule_name if self.rule is not None else None


def resolve_transfer_policy(database_session: Session) -> TransferPolicy:
    rule = (
        database_session.query(PolicyRule)
        .filter(
            PolicyRule.is_active.is_(True),
            PolicyRule.organization_id.is_(None),
        )
        .order_by(PolicyRule.priority.asc(), PolicyRule.created_at.asc())
        .first()
    )
    if rule is None:
        return TransferPolicy(
            rule=None,
            threshold=80.0,
            block_blacklisted=True,
            block_suspended=True,
            version="builtin-v1",
        )
    stamp = rule.updated_at.isoformat() if rule.updated_at else "unversioned"
    return TransferPolicy(
        rule=rule,
        threshold=float(
            rule.min_risk_score if rule.min_risk_score is not None else 80.0
        ),
        block_blacklisted=bool(rule.block_blacklisted),
        block_suspended=bool(rule.block_suspended),
        version=f"{rule.rule_name}@{stamp}",
    )
