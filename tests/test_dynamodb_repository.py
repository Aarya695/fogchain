from copy import deepcopy
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from botocore.exceptions import ClientError

from fogchain.api.dynamodb_repository import DynamoDBSessionRepository
from fogchain.api.errors import RepositoryConflict, RepositoryItemTooLarge
from fogchain.engine.decision import (
    compute_budget_sensitivity,
    compute_delay_sensitivity,
)
from fogchain.engine.optimizer import solve_scenario
from fogchain.domain.models import DecisionSensitivity
from fogchain.scenarios.canonical import canonical_scenario


class _MemoryDynamoClient:
    def __init__(self) -> None:
        self.items: dict[tuple[str, str], dict] = {}
        self.transactions: list[list[dict]] = []
        self.before_transaction = None

    def put_item(self, TableName: str, Item: dict, ConditionExpression: str) -> dict:
        del TableName
        key = _key(Item)
        if "attribute_not_exists(PK)" in ConditionExpression and key in self.items:
            _cancel("ConditionalCheckFailedException")
        self.items[key] = deepcopy(Item)
        return {}

    def get_item(self, TableName: str, Key: dict, ConsistentRead: bool) -> dict:
        del TableName, ConsistentRead
        item = self.items.get(_key(Key))
        return {} if item is None else {"Item": deepcopy(item)}

    def transact_write_items(self, TransactItems: list[dict]) -> dict:
        self.transactions.append(deepcopy(TransactItems))
        if self.before_transaction:
            self.before_transaction(self)
            self.before_transaction = None

        updated_items = deepcopy(self.items)
        for operation in TransactItems:
            operation_name, request = next(iter(operation.items()))
            if operation_name == "ConditionCheck":
                item = updated_items.get(_key(request["Key"]))
                if item is None or not _condition_matches(item, request):
                    _cancel("TransactionCanceledException")
            elif operation_name == "Update":
                key = _key(request["Key"])
                item = updated_items.get(key)
                if item is None or not _condition_matches(item, request):
                    _cancel("TransactionCanceledException")
                _apply_update(item, request)
            elif operation_name == "Put":
                key = _key(request["Item"])
                if (
                    "attribute_not_exists(PK)" in request.get("ConditionExpression", "")
                    and key in updated_items
                ):
                    _cancel("TransactionCanceledException")
                updated_items[key] = deepcopy(request["Item"])
            else:
                raise AssertionError(f"unexpected transaction operation: {operation_name}")
        self.items = updated_items
        return {}


def _key(item: dict) -> tuple[str, str]:
    return item["PK"]["S"], item["SK"]["S"]


def _value(item: dict, name: str):
    attribute = item[name]
    if "S" in attribute:
        return attribute["S"]
    if "N" in attribute:
        return int(attribute["N"])
    if "BOOL" in attribute:
        return attribute["BOOL"]
    raise AssertionError(f"unsupported test attribute {attribute}")


def _condition_matches(item: dict, request: dict) -> bool:
    condition = request["ConditionExpression"]
    values = request.get("ExpressionAttributeValues", {})
    checks = (
        ("state_version = :old_version", "state_version", ":old_version"),
        ("state_version = :version", "state_version", ":version"),
        ("approved_revision = :approval_revision", "approved_revision", ":approval_revision"),
        ("approved_revision = :old_revision", "approved_revision", ":old_revision"),
        ("expires_unix > :now", "expires_unix", ":now"),
    )
    for expression, attribute, value_name in checks:
        if expression in condition:
            actual = _value(item, attribute)
            expected = _value(values, value_name)
            if attribute == "expires_unix":
                if actual <= expected:
                    return False
            elif actual != expected:
                return False
    return True


def _apply_update(item: dict, request: dict) -> None:
    expression = request["UpdateExpression"]
    if "scenario_json = :scenario" in expression:
        item["draft_plan_id"] = request["ExpressionAttributeValues"][":draft"]
        item["scenario_json"] = request["ExpressionAttributeValues"][":scenario"]
        item["state_version"] = request["ExpressionAttributeValues"][":new_version"]
    if "approved_plan_id = :plan_id" in expression:
        assert "REMOVE draft_plan_id" in expression
        item.pop("draft_plan_id", None)
        item["approved_plan_id"] = request["ExpressionAttributeValues"][":plan_id"]
        item["approved_revision"] = request["ExpressionAttributeValues"][":new_revision"]


def _cancel(code: str) -> None:
    raise ClientError(
        {"Error": {"Code": code, "Message": "test conditional write rejected"}},
        "TransactWriteItems",
    )


def _repository(monkeypatch):
    client = _MemoryDynamoClient()
    monkeypatch.setattr(boto3, "client", lambda service, region_name=None: client)
    return DynamoDBSessionRepository("fogchain-test-table"), client


def _create(repository: DynamoDBSessionRepository, session_id: str = "test-session"):
    return repository.create_session(
        session_id,
        "owner-a",
        canonical_scenario(),
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    )


def test_dynamodb_session_round_trips_owner_and_conditionally_creates(monkeypatch) -> None:
    repository, _ = _repository(monkeypatch)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=1)

    created = repository.create_session(
        "test-session",
        "owner-a",
        canonical_scenario(),
        expires_at=expires_at,
    )
    loaded = repository.get_session("test-session")

    assert created.state_version == loaded.state_version == 1
    assert loaded.owner_sub == "owner-a"
    assert loaded.scenario.scenario_id == "CANONICAL-30"
    assert loaded.scenario.provenance.kind.value == "synthetic"
    assert loaded.expires_at == expires_at
    with pytest.raises(RepositoryConflict):
        repository.create_session(
            "test-session",
            "owner-b",
            canonical_scenario(),
            expires_at=expires_at,
        )


def test_dynamodb_plan_transaction_deduplicates_and_rejects_stale_approval(monkeypatch) -> None:
    repository, client = _repository(monkeypatch)
    _create(repository)
    scenario = repository.get_session("test-session").scenario
    plan = solve_scenario(scenario, max_time_seconds=2)
    payload_hash = "solve-payload-hash"

    first = repository.commit_plan(
        "test-session", 1, 0, scenario, plan, "solve-1", payload_hash
    )
    duplicate = repository.commit_plan(
        "test-session", 1, 0, scenario, plan, "solve-1", payload_hash
    )
    competing_plan = plan.model_copy(update={"plan_id": "PLAN-COMPETING"})
    competing = repository.commit_plan(
        "test-session",
        1,
        0,
        scenario,
        competing_plan,
        "solve-2",
        "second-payload-hash",
    )
    approval_hash = "approval-payload-hash"

    approved = repository.approve_plan(
        "test-session",
        first.plan.plan_id,
        1,
        0,
        "approve-1",
        approval_hash,
    )
    duplicate_approval = repository.approve_plan(
        "test-session",
        first.plan.plan_id,
        1,
        0,
        "approve-1",
        approval_hash,
    )

    assert first.deduplicated is False
    assert duplicate.deduplicated is True
    assert competing.deduplicated is False
    with pytest.raises(RepositoryConflict) as idempotency_error:
        repository.get_solve_request("test-session", "solve-1", "different-payload")
    assert idempotency_error.value.code == "idempotency_conflict"
    assert approved.session.approved_revision == 1
    assert duplicate_approval.deduplicated is True
    with pytest.raises(RepositoryConflict):
        repository.approve_plan(
            "test-session",
            competing.plan.plan_id,
            1,
            0,
            "approve-stale",
            "stale-approval-hash",
        )
    assert repository.get_session("test-session").approved_plan_id == first.plan.plan_id
    assert len(client.transactions[0]) == 3
    assert "state_version = :old_version" in client.transactions[0][0]["Update"]["ConditionExpression"]
    assert "attribute_not_exists(PK)" in client.transactions[0][1]["Put"]["ConditionExpression"]
    approval_update = client.transactions[2][0]["Update"]
    assert "approved_revision = :old_revision" in approval_update["ConditionExpression"]


def test_dynamodb_rejects_a_commit_that_loses_its_version_race(monkeypatch) -> None:
    repository, client = _repository(monkeypatch)
    _create(repository)
    current = repository.get_session("test-session")
    plan = solve_scenario(current.scenario, max_time_seconds=2)

    def change_version_before_commit(memory_client):
        key = ("SESSION#test-session", "STATE")
        memory_client.items[key]["state_version"] = {"N": "2"}

    client.before_transaction = change_version_before_commit

    with pytest.raises(RepositoryConflict):
        repository.commit_plan(
            "test-session",
            1,
            0,
            current.scenario,
            plan,
            "racing-solve",
            "race-hash",
        )
    assert ("SESSION#test-session", "PLAN#" + plan.plan_id) not in client.items


def test_dynamodb_rejects_an_approval_that_loses_its_revision_race(monkeypatch) -> None:
    repository, client = _repository(monkeypatch)
    _create(repository)
    current = repository.get_session("test-session")
    plan = solve_scenario(current.scenario, max_time_seconds=2)
    repository.commit_plan(
        "test-session",
        1,
        0,
        current.scenario,
        plan,
        "approval-race-solve",
        "approval-race-solve-hash",
    )

    def change_revision_before_approval(memory_client):
        key = ("SESSION#test-session", "STATE")
        memory_client.items[key]["approved_revision"] = {"N": "1"}
        memory_client.items[key]["approved_plan_id"] = {"S": "concurrent-plan"}

    client.before_transaction = change_revision_before_approval

    with pytest.raises(RepositoryConflict):
        repository.approve_plan(
            "test-session",
            plan.plan_id,
            1,
            0,
            "approval-race",
            "approval-race-hash",
        )
    assert ("SESSION#test-session", "APPROVAL#approval-race") not in client.items


def test_dynamodb_sensitivity_is_conditionally_stored_and_version_checked(monkeypatch) -> None:
    repository, client = _repository(monkeypatch)
    _create(repository)
    scenario = repository.get_session("test-session").scenario
    sensitivity = DecisionSensitivity(
        scenario_id=scenario.scenario_id,
        scenario_version=1,
        delay=compute_delay_sensitivity(
            scenario,
            estimated_delays_minutes=(120,),
            max_time_per_solve_seconds=1,
        ),
        budget=compute_budget_sensitivity(
            scenario,
            budgets_rupees=(0,),
            max_time_per_solve_seconds=1,
        ),
    )

    repository.save_sensitivity("test-session", sensitivity)

    assert repository.get_sensitivity("test-session") == sensitivity
    transaction = client.transactions[-1]
    assert "ConditionCheck" in transaction[0]
    assert "state_version = :version" in transaction[0]["ConditionCheck"]["ConditionExpression"]
    stale = sensitivity.model_copy(update={"scenario_version": 2})
    with pytest.raises(RepositoryConflict):
        repository.save_sensitivity("test-session", stale)

    sensitivity_key = ("SESSION#test-session", "SENSITIVITY#1")
    stored = client.items[sensitivity_key]
    assert len(stored.pop("payload_gzip_b64")["S"]) < len(sensitivity.model_dump_json())
    stored["payload_json"] = {"S": sensitivity.model_dump_json()}
    assert repository.get_sensitivity("test-session") == sensitivity
    del client.items[sensitivity_key]

    def change_version_before_sensitivity_write(memory_client):
        memory_client.items[("SESSION#test-session", "STATE")]["state_version"] = {
            "N": "2"
        }

    client.before_transaction = change_version_before_sensitivity_write
    with pytest.raises(RepositoryConflict):
        repository.save_sensitivity("test-session", sensitivity)
    assert sensitivity_key not in client.items


def test_dynamodb_serialized_item_size_is_guarded() -> None:
    repository = DynamoDBSessionRepository.__new__(DynamoDBSessionRepository)
    from boto3.dynamodb.types import TypeSerializer

    repository._serializer = TypeSerializer()

    with pytest.raises(RepositoryItemTooLarge) as error:
        repository._item({"payload_json": "x" * DynamoDBSessionRepository.MAX_ITEM_BYTES})

    assert error.value.status_code == 413
    assert error.value.code == "dynamodb_item_too_large"


def test_dynamo_draft_pointer_and_original_approval_revision(monkeypatch):
    repository, _ = _repository(monkeypatch)
    session = _create(repository)
    sid = session.session_id
    for revision in range(2):
        plan = solve_scenario(session.scenario).model_copy(update={
            "base_approval_revision": revision, "plan_id": f"plan-{revision}",
        })
        repository.commit_plan(sid, 1, revision, session.scenario, plan,
                               f"solve-{revision}", "hash")
        assert repository.get_session(sid).draft_plan_id == plan.plan_id
        result = repository.approve_plan(sid, plan.plan_id, 1, revision,
                                         f"approve-{revision}", "hash")
        assert result.approval_revision == revision + 1
        assert repository.get_session(sid).draft_plan_id is None
    replay = repository.approve_plan(sid, "plan-0", 1, 0, "approve-0", "hash")
    assert replay.deduplicated and replay.approval_revision == 1
    assert replay.session.approved_plan_id == "plan-1"
    assert replay.session.approved_revision == 2


def test_largest_audited_sensitivity_grid_round_trips_with_headroom(monkeypatch):
    import json
    from fogchain.scenarios.generator import generate_seeded_scenario
    from fogchain.api import precompute_sensitivity as precompute

    repo, client = _repository(monkeypatch)
    monkeypatch.setattr(precompute, "_default_repository", lambda: repo)
    repo.create_session("grid", "owner-a", generate_seeded_scenario(2147483647),
                        expires_at=datetime.now(timezone.utc) + timedelta(hours=1))
    grid = precompute.precompute_sensitivity("grid")
    item = client.items[("SESSION#grid", "SENSITIVITY#1")]
    size = len(json.dumps(item, separators=(",", ":")).encode())
    print("Compressed sensitivity item bytes", size)
    assert size < repo.MAX_ITEM_BYTES // 2
    assert repo.get_sensitivity("grid") == grid
