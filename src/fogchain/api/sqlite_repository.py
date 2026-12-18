from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

from fogchain.api.errors import (
    RepositoryConflict,
    RepositoryNotFound,
    SessionExpired,
)
from fogchain.api.repository import (
    ApprovalResult,
    CommitResult,
    SessionRecord,
)
from fogchain.domain.models import DecisionSensitivity, LogisticsScenario, RecoveryPlan
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible


class SQLiteSessionRepository:
    """Local transactional store; it is not a DynamoDB emulator."""

    def __init__(self, path: str | Path, default_ttl_hours: int = 8):
        if default_ttl_hours < 1:
            raise ValueError("session lifetime must be at least one hour")
        self.path = str(path)
        self.default_ttl_hours = default_ttl_hours
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    owner_sub TEXT NOT NULL DEFAULT 'local',
                    scenario_json TEXT NOT NULL,
                    state_version INTEGER NOT NULL,
                    approved_plan_id TEXT,
                    draft_plan_id TEXT,
                    approved_revision INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS plans (
                    plan_id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    scenario_version INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(session_id) REFERENCES sessions(session_id)
                );
                CREATE TABLE IF NOT EXISTS solve_requests (
                    session_id TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    payload_hash TEXT NOT NULL,
                    plan_id TEXT NOT NULL,
                    PRIMARY KEY(session_id, request_id),
                    FOREIGN KEY(session_id) REFERENCES sessions(session_id),
                    FOREIGN KEY(plan_id) REFERENCES plans(plan_id)
                );
                CREATE TABLE IF NOT EXISTS approval_requests (
                    session_id TEXT NOT NULL,
                    request_id TEXT NOT NULL,
                    payload_hash TEXT NOT NULL,
                    plan_id TEXT NOT NULL,
                    approved_revision INTEGER NOT NULL,
                    PRIMARY KEY(session_id, request_id),
                    FOREIGN KEY(session_id) REFERENCES sessions(session_id),
                    FOREIGN KEY(plan_id) REFERENCES plans(plan_id)
                );
                CREATE TABLE IF NOT EXISTS sensitivity_results (
                    session_id TEXT NOT NULL,
                    scenario_version INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    PRIMARY KEY(session_id, scenario_version),
                    FOREIGN KEY(session_id) REFERENCES sessions(session_id)
                );
                """
            )
            columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(sessions)").fetchall()
            }
            if "draft_plan_id" not in columns:
                connection.execute("ALTER TABLE sessions ADD COLUMN draft_plan_id TEXT")
            if "owner_sub" not in columns:
                connection.execute(
                    "ALTER TABLE sessions ADD COLUMN owner_sub TEXT NOT NULL DEFAULT 'local'"
                )
            connection.execute("PRAGMA journal_mode=WAL")

    def create_session(
        self,
        session_id: str,
        owner_sub: str,
        scenario: LogisticsScenario,
        expires_at: datetime | None = None,
    ) -> SessionRecord:
        if not owner_sub:
            raise ValueError("session owner subject is required")
        now = datetime.now(timezone.utc)
        expires = expires_at or (now + timedelta(hours=self.default_ttl_hours))
        with self._connect() as connection, _transaction(connection):
            connection.execute(
                """
                INSERT INTO sessions (
                    session_id, owner_sub, scenario_json, state_version, approved_plan_id,
                    approved_revision, created_at, expires_at
                ) VALUES (?, ?, ?, ?, NULL, 0, ?, ?)
                """,
                (
                    session_id,
                    owner_sub,
                    scenario.model_dump_json(),
                    scenario.state_version,
                    now.isoformat(),
                    expires.isoformat(),
                ),
            )
        return SessionRecord(
            session_id=session_id,
            owner_sub=owner_sub,
            scenario=scenario,
            state_version=scenario.state_version,
            approved_plan_id=None,
            approved_revision=0,
            created_at=now,
            expires_at=expires,
        )

    def get_session(self, session_id: str) -> SessionRecord:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
        if row is None:
            raise RepositoryNotFound("session")
        record = _record_from_row(row)
        if record.expires_at <= datetime.now(timezone.utc):
            raise SessionExpired()
        return record

    def get_solve_request(
        self,
        session_id: str,
        request_id: str,
        payload_hash: str,
    ) -> RecoveryPlan | None:
        self.get_session(session_id)
        with self._connect() as connection:
            row = connection.execute(
                """
                SELECT r.payload_hash, p.payload_json
                FROM solve_requests r
                JOIN plans p ON p.plan_id = r.plan_id
                WHERE r.session_id = ? AND r.request_id = ?
                """,
                (session_id, request_id),
            ).fetchone()
        if row is None:
            return None
        if row["payload_hash"] != payload_hash:
            raise RepositoryConflict(
                "request_id was previously used with a different payload",
                code="idempotency_conflict",
            )
        return RecoveryPlan.model_validate_json(row["payload_json"])

    def commit_plan(
        self,
        session_id: str,
        expected_state_version: int,
        expected_approval_revision: int,
        scenario: LogisticsScenario,
        plan: RecoveryPlan,
        request_id: str,
        payload_hash: str,
    ) -> CommitResult:
        with self._connect() as connection, _transaction(connection):
            request = connection.execute(
                """
                SELECT r.payload_hash, p.payload_json
                FROM solve_requests r JOIN plans p ON p.plan_id = r.plan_id
                WHERE r.session_id = ? AND r.request_id = ?
                """,
                (session_id, request_id),
            ).fetchone()
            row = connection.execute(
                "SELECT * FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                raise RepositoryNotFound("session")
            current = _record_from_row(row)
            _ensure_not_expired(current)
            if request is not None:
                if request["payload_hash"] != payload_hash:
                    raise RepositoryConflict(
                        "request_id was previously used with a different payload",
                        code="idempotency_conflict",
                    )
                repeated_plan = RecoveryPlan.model_validate_json(request["payload_json"])
                return CommitResult(
                    session=current,
                    plan=repeated_plan,
                    deduplicated=True,
                )
            if (
                current.state_version != expected_state_version
                or current.approved_revision != expected_approval_revision
            ):
                raise RepositoryConflict("session state changed while the plan was being solved")
            if scenario.state_version != plan.scenario_version:
                raise RepositoryConflict("plan scenario version does not match the stored snapshot")
            if plan.base_approval_revision != expected_approval_revision:
                raise RepositoryConflict("plan was computed for a different approval revision")
            if not plan.checked:
                raise RepositoryConflict("only independently checked plans may be persisted")
            try:
                assert_plan_feasible(scenario, plan)
            except FeasibilityError as error:
                raise RepositoryConflict(
                    "plan failed independent verification and cannot be persisted"
                ) from error
            next_approval_id = current.approved_plan_id
            connection.execute(
                """
                UPDATE sessions
                SET scenario_json = ?, state_version = ?, draft_plan_id = ?
                WHERE session_id = ? AND state_version = ? AND approved_revision = ?
                """,
                (
                    scenario.model_dump_json(),
                    scenario.state_version,
                    plan.plan_id,
                    session_id,
                    expected_state_version,
                    expected_approval_revision,
                ),
            )
            connection.execute(
                """
                INSERT INTO plans (plan_id, session_id, scenario_version, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    plan.plan_id,
                    session_id,
                    plan.scenario_version,
                    plan.model_dump_json(),
                    plan.created_at.isoformat(),
                ),
            )
            connection.execute(
                """
                INSERT INTO solve_requests (session_id, request_id, payload_hash, plan_id)
                VALUES (?, ?, ?, ?)
                """,
                (session_id, request_id, payload_hash, plan.plan_id),
            )
            updated = SessionRecord(
                session_id=current.session_id,
                owner_sub=current.owner_sub,
                scenario=scenario,
                state_version=scenario.state_version,
                approved_plan_id=next_approval_id,
                draft_plan_id=plan.plan_id,
                approved_revision=current.approved_revision,
                created_at=current.created_at,
                expires_at=current.expires_at,
            )
            return CommitResult(session=updated, plan=plan, deduplicated=False)

    def get_plan(self, session_id: str, plan_id: str) -> RecoveryPlan:
        self.get_session(session_id)
        with self._connect() as connection:
            row = connection.execute(
                "SELECT payload_json FROM plans WHERE session_id = ? AND plan_id = ?",
                (session_id, plan_id),
            ).fetchone()
        if row is None:
            raise RepositoryNotFound("plan")
        return RecoveryPlan.model_validate_json(row["payload_json"])

    def approve_plan(
        self,
        session_id: str,
        plan_id: str,
        expected_state_version: int,
        expected_approval_revision: int,
        request_id: str,
        payload_hash: str,
    ) -> ApprovalResult:
        with self._connect() as connection, _transaction(connection):
            prior = connection.execute(
                """
                SELECT payload_hash, plan_id, approved_revision
                FROM approval_requests
                WHERE session_id = ? AND request_id = ?
                """,
                (session_id, request_id),
            ).fetchone()
            row = connection.execute(
                "SELECT * FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                raise RepositoryNotFound("session")
            current = _record_from_row(row)
            _ensure_not_expired(current)
            if prior is not None:
                if prior["payload_hash"] != payload_hash:
                    raise RepositoryConflict(
                        "approval request_id was reused with a different payload",
                        code="idempotency_conflict",
                    )
                if prior["plan_id"] != plan_id:
                    raise RepositoryConflict(
                        "approval request_id was previously used for another plan",
                        code="idempotency_conflict",
                    )
                return ApprovalResult(
                    session=current,
                    approval_revision=prior["approved_revision"],
                    plan_id=plan_id,
                    deduplicated=True,
                )
            if (
                current.state_version != expected_state_version
                or current.approved_revision != expected_approval_revision
            ):
                raise RepositoryConflict("session state or approval revision is stale")
            plan_row = connection.execute(
                "SELECT payload_json FROM plans WHERE session_id = ? AND plan_id = ?",
                (session_id, plan_id),
            ).fetchone()
            if plan_row is None:
                raise RepositoryNotFound("plan")
            plan = RecoveryPlan.model_validate_json(plan_row["payload_json"])
            if not plan.checked:
                raise RepositoryConflict("only independently checked plans may be approved")
            if plan.scenario_version != current.state_version:
                raise RepositoryConflict("plan is stale and must be solved again")
            if plan.base_approval_revision != current.approved_revision:
                raise RepositoryConflict("plan was calculated against a stale approval revision")
            try:
                assert_plan_feasible(current.scenario, plan)
            except FeasibilityError as error:
                raise RepositoryConflict(
                    "plan failed independent verification and cannot be approved"
                ) from error
            new_revision = current.approved_revision + 1
            connection.execute(
                """
                UPDATE sessions
                SET approved_plan_id = ?, approved_revision = ?, draft_plan_id = NULL
                WHERE session_id = ? AND state_version = ? AND approved_revision = ?
                """,
                (
                    plan_id,
                    new_revision,
                    session_id,
                    expected_state_version,
                    expected_approval_revision,
                ),
            )
            connection.execute(
                """
                INSERT INTO approval_requests (
                    session_id, request_id, payload_hash, plan_id, approved_revision
                ) VALUES (?, ?, ?, ?, ?)
                """,
                (session_id, request_id, payload_hash, plan_id, new_revision),
            )
            updated = SessionRecord(
                session_id=current.session_id,
                owner_sub=current.owner_sub,
                scenario=current.scenario,
                state_version=current.state_version,
                approved_plan_id=plan_id,
                approved_revision=new_revision,
                created_at=current.created_at,
                expires_at=current.expires_at,
            )
            return ApprovalResult(
                session=updated,
                approval_revision=new_revision,
                plan_id=plan_id,
                deduplicated=False,
            )

    def save_sensitivity(self, session_id: str, sensitivity: DecisionSensitivity) -> None:
        with self._connect() as connection, _transaction(connection):
            row = connection.execute(
                "SELECT * FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                raise RepositoryNotFound("session")
            record = _record_from_row(row)
            _ensure_not_expired(record)
            if sensitivity.scenario_version != record.state_version:
                raise RepositoryConflict("sensitivity was computed for a stale scenario version")
            connection.execute(
                """
                INSERT OR REPLACE INTO sensitivity_results (
                    session_id, scenario_version, payload_json
                ) VALUES (?, ?, ?)
                """,
                (
                    session_id,
                    sensitivity.scenario_version,
                    sensitivity.model_dump_json(),
                ),
            )

    def get_sensitivity(self, session_id: str) -> DecisionSensitivity | None:
        record = self.get_session(session_id)
        with self._connect() as connection:
            row = connection.execute(
                """
                SELECT payload_json FROM sensitivity_results
                WHERE session_id = ? AND scenario_version = ?
                """,
                (session_id, record.state_version),
            ).fetchone()
        if row is None:
            return None
        return DecisionSensitivity.model_validate_json(row["payload_json"])

    def list_sessions(self) -> tuple[SessionRecord, ...]:
        with self._connect() as connection:
            rows = connection.execute("SELECT * FROM sessions ORDER BY created_at").fetchall()
        return tuple(_record_from_row(row) for row in rows)

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=10000")
        return connection


@contextmanager
def _transaction(connection: sqlite3.Connection) -> Iterator[None]:
    connection.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        connection.rollback()
        raise
    else:
        connection.commit()


def _record_from_row(row: sqlite3.Row) -> SessionRecord:
    return SessionRecord(
        session_id=row["session_id"],
        owner_sub=row["owner_sub"],
        scenario=LogisticsScenario.model_validate_json(row["scenario_json"]),
        state_version=row["state_version"],
        approved_plan_id=row["approved_plan_id"],
        draft_plan_id=row["draft_plan_id"],
        approved_revision=row["approved_revision"],
        created_at=datetime.fromisoformat(row["created_at"]),
        expires_at=datetime.fromisoformat(row["expires_at"]),
    )


def _ensure_not_expired(record: SessionRecord) -> None:
    if record.expires_at <= datetime.now(timezone.utc):
        raise SessionExpired()
