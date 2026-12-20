from __future__ import annotations

import base64
import gzip
import json
import os
import time
from datetime import datetime, timezone
from typing import Any

import boto3
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

from fogchain.api.errors import (
    RepositoryConflict,
    RepositoryItemTooLarge,
    RepositoryNotFound,
    SessionExpired,
)
from fogchain.api.repository import ApprovalResult, CommitResult, SessionRecord
from fogchain.domain.models import DecisionSensitivity, LogisticsScenario, RecoveryPlan
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible


class DynamoDBSessionRepository:
    """Single-table, conditional-write persistence for the deployed Lambda API."""

    MAX_ITEM_BYTES = 400 * 1024

    def __init__(self, table_name: str, region_name: str | None = None):
        if not table_name:
            raise ValueError("DynamoDB table name is required")
        self.table_name = table_name
        self._client = boto3.client("dynamodb", region_name=region_name)
        self._serializer = TypeSerializer()

    @classmethod
    def from_environment(cls) -> DynamoDBSessionRepository:
        return cls(
            table_name=os.environ["FOGCHAIN_TABLE_NAME"],
            region_name=os.environ.get("AWS_REGION"),
        )

    def create_session(
        self,
        session_id: str,
        owner_sub: str,
        scenario: LogisticsScenario,
        expires_at: datetime,
    ) -> SessionRecord:
        if not owner_sub:
            raise ValueError("session owner subject is required")
        now = datetime.now(timezone.utc)
        item = self._item(
            {
                "PK": _session_pk(session_id),
                "SK": "STATE",
                "entity": "session",
                "session_id": session_id,
                "owner_sub": owner_sub,
                "scenario_json": scenario.model_dump_json(),
                "state_version": scenario.state_version,
                "approved_plan_id": "",
                "approved_revision": 0,
                "created_at": now.isoformat(),
                "expires_at": expires_at.isoformat(),
                "expires_unix": int(expires_at.timestamp()),
            }
        )
        try:
            self._client.put_item(
                TableName=self.table_name,
                Item=item,
                ConditionExpression="attribute_not_exists(PK)",
            )
        except ClientError as error:
            if _error_code(error) == "ConditionalCheckFailedException":
                raise RepositoryConflict("session identifier already exists") from error
            raise
        return SessionRecord(
            session_id=session_id,
            owner_sub=owner_sub,
            scenario=scenario,
            state_version=scenario.state_version,
            approved_plan_id=None,
            approved_revision=0,
            created_at=now,
            expires_at=expires_at,
        )

    def get_session(self, session_id: str) -> SessionRecord:
        item = self._get(_session_pk(session_id), "STATE")
        if item is None:
            raise RepositoryNotFound("session")
        record = _record_from_item(item)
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
        item = self._get(_session_pk(session_id), f"SOLVE#{request_id}")
        if item is None:
            return None
        if item["payload_hash"] != payload_hash:
            raise RepositoryConflict(
                "request_id was previously used with a different payload",
                code="idempotency_conflict",
            )
        return self.get_plan(session_id, item["plan_id"])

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
        prior = self.get_solve_request(session_id, request_id, payload_hash)
        current = self.get_session(session_id)
        if prior is not None:
            return CommitResult(current, prior, True)
        if (
            current.state_version != expected_state_version
            or current.approved_revision != expected_approval_revision
        ):
            raise RepositoryConflict("session state changed while the plan was being solved")
        if scenario.state_version != plan.scenario_version:
            raise RepositoryConflict("plan scenario version does not match the stored snapshot")
        if plan.base_approval_revision != expected_approval_revision or not plan.checked:
            raise RepositoryConflict("plan is unchecked or based on a stale approval revision")
        try:
            assert_plan_feasible(scenario, plan)
        except FeasibilityError as error:
            raise RepositoryConflict(
                "plan failed independent verification and cannot be persisted"
            ) from error

        plan_item = self._item(
            {
                "PK": _session_pk(session_id),
                "SK": f"PLAN#{plan.plan_id}",
                "entity": "plan",
                "session_id": session_id,
                "plan_id": plan.plan_id,
                "scenario_version": plan.scenario_version,
                "payload_json": plan.model_dump_json(),
                "created_at": plan.created_at.isoformat(),
                "expires_unix": int(current.expires_at.timestamp()),
            }
        )
        request_item = self._item(
            {
                "PK": _session_pk(session_id),
                "SK": f"SOLVE#{request_id}",
                "entity": "solve_request",
                "payload_hash": payload_hash,
                "plan_id": plan.plan_id,
                "expires_unix": int(current.expires_at.timestamp()),
            }
        )
        try:
            self._client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": self.table_name,
                            "Key": self._item(
                                {"PK": _session_pk(session_id), "SK": "STATE"}
                            ),
                            "UpdateExpression": (
                                "SET scenario_json = :scenario, state_version = :new_version, "
                                "draft_plan_id = :draft"
                            ),
                            "ConditionExpression": (
                                "state_version = :old_version AND "
                                "approved_revision = :approval_revision AND "
                                "expires_unix > :now"
                            ),
                            "ExpressionAttributeValues": self._item(
                                {
                                    ":scenario": scenario.model_dump_json(),
                                    ":draft": plan.plan_id,
                                    ":new_version": scenario.state_version,
                                    ":old_version": expected_state_version,
                                    ":approval_revision": expected_approval_revision,
                                    ":now": int(time.time()),
                                }
                            ),
                        }
                    },
                    {
                        "Put": {
                            "TableName": self.table_name,
                            "Item": plan_item,
                            "ConditionExpression": "attribute_not_exists(PK)",
                        }
                    },
                    {
                        "Put": {
                            "TableName": self.table_name,
                            "Item": request_item,
                            "ConditionExpression": "attribute_not_exists(PK)",
                        }
                    },
                ]
            )
        except ClientError as error:
            if _error_code(error) != "TransactionCanceledException":
                raise
            repeated = self.get_solve_request(session_id, request_id, payload_hash)
            if repeated is not None:
                latest = self.get_session(session_id)
                return CommitResult(latest, repeated, True)
            latest = self.get_session(session_id)
            if (
                latest.state_version != expected_state_version
                or latest.approved_revision != expected_approval_revision
            ):
                raise RepositoryConflict(
                    "session state changed while the plan was being solved"
                ) from error
            raise

        return CommitResult(
            session=SessionRecord(
                session_id=current.session_id,
                owner_sub=current.owner_sub,
                scenario=scenario,
                state_version=scenario.state_version,
                approved_plan_id=current.approved_plan_id,
                draft_plan_id=plan.plan_id,
                approved_revision=current.approved_revision,
                created_at=current.created_at,
                expires_at=current.expires_at,
            ),
            plan=plan,
            deduplicated=False,
        )

    def get_plan(self, session_id: str, plan_id: str) -> RecoveryPlan:
        self.get_session(session_id)
        item = self._get(_session_pk(session_id), f"PLAN#{plan_id}")
        if item is None:
            raise RepositoryNotFound("plan")
        return RecoveryPlan.model_validate_json(item["payload_json"])

    def approve_plan(
        self,
        session_id: str,
        plan_id: str,
        expected_state_version: int,
        expected_approval_revision: int,
        request_id: str,
        payload_hash: str,
    ) -> ApprovalResult:
        current = self.get_session(session_id)
        approval_key = f"APPROVAL#{request_id}"
        prior = self._get(_session_pk(session_id), approval_key)
        if prior is not None:
            if prior["payload_hash"] != payload_hash or prior["plan_id"] != plan_id:
                raise RepositoryConflict(
                    "approval request_id was reused with a different payload",
                    code="idempotency_conflict",
                )
            return ApprovalResult(prior["approved_revision"], current, plan_id, True)
        if (
            current.state_version != expected_state_version
            or current.approved_revision != expected_approval_revision
        ):
            raise RepositoryConflict("session state or approval revision is stale")
        plan = self.get_plan(session_id, plan_id)
        if (
            not plan.checked
            or plan.scenario_version != current.state_version
            or plan.base_approval_revision != current.approved_revision
        ):
            raise RepositoryConflict("plan is unchecked or stale and cannot be approved")
        try:
            assert_plan_feasible(current.scenario, plan)
        except FeasibilityError as error:
            raise RepositoryConflict(
                "plan failed independent verification and cannot be approved"
            ) from error

        new_revision = current.approved_revision + 1
        try:
            self._client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": self.table_name,
                            "Key": self._item(
                                {"PK": _session_pk(session_id), "SK": "STATE"}
                            ),
                            "UpdateExpression": (
                                "SET approved_plan_id = :plan_id, "
                                "approved_revision = :new_revision REMOVE draft_plan_id"
                            ),
                            "ConditionExpression": (
                                "state_version = :version AND "
                                "approved_revision = :old_revision AND "
                                "expires_unix > :now"
                            ),
                            "ExpressionAttributeValues": self._item(
                                {
                                    ":plan_id": plan_id,
                                    ":new_revision": new_revision,
                                    ":version": expected_state_version,
                                    ":old_revision": expected_approval_revision,
                                    ":now": int(time.time()),
                                }
                            ),
                        }
                    },
                    {
                        "Put": {
                            "TableName": self.table_name,
                            "Item": self._item(
                                {
                                    "PK": _session_pk(session_id),
                                    "SK": approval_key,
                                    "entity": "approval_request",
                                    "payload_hash": payload_hash,
                                    "plan_id": plan_id,
                                    "approved_revision": new_revision,
                                    "expires_unix": int(current.expires_at.timestamp()),
                                }
                            ),
                            "ConditionExpression": "attribute_not_exists(PK)",
                        }
                    },
                ]
            )
        except ClientError as error:
            if _error_code(error) != "TransactionCanceledException":
                raise
            prior = self._get(_session_pk(session_id), approval_key)
            if prior is not None:
                if prior["payload_hash"] == payload_hash and prior["plan_id"] == plan_id:
                    return ApprovalResult(
                        prior["approved_revision"], self.get_session(session_id), plan_id, True
                    )
                raise RepositoryConflict(
                    "approval request_id was reused with a different payload",
                    code="idempotency_conflict",
                ) from error
            raise RepositoryConflict("session state or approval revision changed") from error
        return ApprovalResult(
            approval_revision=new_revision,
            session=SessionRecord(
                session_id=current.session_id,
                owner_sub=current.owner_sub,
                scenario=current.scenario,
                state_version=current.state_version,
                approved_plan_id=plan_id,
                approved_revision=new_revision,
                created_at=current.created_at,
                expires_at=current.expires_at,
            ),
            plan_id=plan_id,
            deduplicated=False,
        )

    def save_sensitivity(self, session_id: str, sensitivity: DecisionSensitivity) -> None:
        record = self.get_session(session_id)
        if sensitivity.scenario_version != record.state_version:
            raise RepositoryConflict("sensitivity was computed for a stale scenario version")
        try:
            self._client.transact_write_items(
                TransactItems=[
                    {
                        "ConditionCheck": {
                            "TableName": self.table_name,
                            "Key": self._item(
                                {"PK": _session_pk(session_id), "SK": "STATE"}
                            ),
                            "ConditionExpression": (
                                "state_version = :version AND expires_unix > :now"
                            ),
                            "ExpressionAttributeValues": self._item(
                                {
                                    ":version": sensitivity.scenario_version,
                                    ":now": int(time.time()),
                                }
                            ),
                        }
                    },
                    {
                        "Put": {
                            "TableName": self.table_name,
                            "Item": self._item(
                                {
                                    "PK": _session_pk(session_id),
                                    "SK": f"SENSITIVITY#{sensitivity.scenario_version}",
                                    "entity": "sensitivity",
                                    "scenario_version": sensitivity.scenario_version,
                                    # The repeated checked plans compress well. Keep one atomic
                                    # versioned record, including the existing TTL and size guard.
                                    "payload_gzip_b64": base64.b64encode(
                                        gzip.compress(sensitivity.model_dump_json().encode(), mtime=0)
                                    ).decode("ascii"),
                                    "expires_unix": int(record.expires_at.timestamp()),
                                }
                            ),
                        }
                    },
                ]
            )
        except ClientError as error:
            if _error_code(error) == "TransactionCanceledException":
                raise RepositoryConflict(
                    "session state changed while sensitivity was being computed"
                ) from error
            raise

    def get_sensitivity(self, session_id: str) -> DecisionSensitivity | None:
        record = self.get_session(session_id)
        item = self._get(
            _session_pk(session_id),
            f"SENSITIVITY#{record.state_version}",
        )
        if item is None:
            return None
        if "payload_gzip_b64" in item:
            payload = gzip.decompress(base64.b64decode(item["payload_gzip_b64"], validate=True))
            return DecisionSensitivity.model_validate_json(payload)
        # Sessions written by earlier releases remain readable until TTL.
        return DecisionSensitivity.model_validate_json(item["payload_json"])

    def _get(self, partition_key: str, sort_key: str) -> dict[str, Any] | None:
        response = self._client.get_item(
            TableName=self.table_name,
            Key=self._item({"PK": partition_key, "SK": sort_key}),
            ConsistentRead=True,
        )
        item = response.get("Item")
        if item is None:
            return None
        return {key: _deserialize(value) for key, value in item.items()}

    def _item(self, value: dict[str, Any]) -> dict[str, Any]:
        serialized = {
            key: self._serializer.serialize(item) for key, item in value.items()
        }
        size_bytes = len(
            json.dumps(serialized, ensure_ascii=False, separators=(",", ":")).encode(
                "utf-8"
            )
        )
        if size_bytes > self.MAX_ITEM_BYTES:
            raise RepositoryItemTooLarge(size_bytes)
        return serialized


def _session_pk(session_id: str) -> str:
    return f"SESSION#{session_id}"


def _deserialize(value: dict[str, Any]) -> Any:
    if "S" in value:
        return value["S"]
    if "N" in value:
        number = value["N"]
        return int(number) if "." not in number else float(number)
    if "BOOL" in value:
        return value["BOOL"]
    raise ValueError("unsupported DynamoDB response attribute type")


def _record_from_item(item: dict[str, Any]) -> SessionRecord:
    return SessionRecord(
        session_id=item["session_id"],
        owner_sub=item.get("owner_sub", ""),
        scenario=LogisticsScenario.model_validate_json(item["scenario_json"]),
        state_version=int(item["state_version"]),
        approved_plan_id=item.get("approved_plan_id") or None,
        draft_plan_id=item.get("draft_plan_id") or None,
        approved_revision=int(item["approved_revision"]),
        created_at=datetime.fromisoformat(item["created_at"]),
        expires_at=datetime.fromisoformat(item["expires_at"]),
    )


def _error_code(error: ClientError) -> str:
    return str(error.response.get("Error", {}).get("Code", ""))
