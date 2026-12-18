from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from fogchain.domain.models import DecisionSensitivity, LogisticsScenario, RecoveryPlan


@dataclass(frozen=True)
class SessionRecord:
    session_id: str
    owner_sub: str
    scenario: LogisticsScenario
    state_version: int
    approved_plan_id: str | None
    approved_revision: int
    created_at: datetime
    expires_at: datetime
    draft_plan_id: str | None = None


@dataclass(frozen=True)
class CommitResult:
    session: SessionRecord
    plan: RecoveryPlan
    deduplicated: bool


@dataclass(frozen=True)
class ApprovalResult:
    approval_revision: int
    session: SessionRecord
    plan_id: str
    deduplicated: bool


class SessionRepository(Protocol):
    def create_session(
        self,
        session_id: str,
        owner_sub: str,
        scenario: LogisticsScenario,
        expires_at: datetime,
    ) -> SessionRecord: ...

    def get_session(self, session_id: str) -> SessionRecord: ...

    def get_solve_request(
        self, session_id: str, request_id: str, payload_hash: str
    ) -> RecoveryPlan | None: ...

    def commit_plan(
        self,
        session_id: str,
        expected_state_version: int,
        expected_approval_revision: int,
        scenario: LogisticsScenario,
        plan: RecoveryPlan,
        request_id: str,
        payload_hash: str,
    ) -> CommitResult: ...

    def get_plan(self, session_id: str, plan_id: str) -> RecoveryPlan: ...

    def approve_plan(
        self,
        session_id: str,
        plan_id: str,
        expected_state_version: int,
        expected_approval_revision: int,
        request_id: str,
        payload_hash: str,
    ) -> ApprovalResult: ...

    def save_sensitivity(self, session_id: str, sensitivity: DecisionSensitivity) -> None: ...

    def get_sensitivity(self, session_id: str) -> DecisionSensitivity | None: ...
