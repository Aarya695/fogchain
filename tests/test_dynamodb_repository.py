from datetime import datetime, timedelta, timezone

import boto3

from fogchain.api.dynamodb_repository import DynamoDBSessionRepository
from fogchain.scenarios.canonical import canonical_scenario


class _MemoryDynamoClient:
    def __init__(self) -> None:
        self.items: dict[tuple[str, str], dict] = {}

    def put_item(self, TableName: str, Item: dict, ConditionExpression: str) -> dict:
        del TableName, ConditionExpression
        key = (Item["PK"]["S"], Item["SK"]["S"])
        self.items[key] = Item
        return {}

    def get_item(self, TableName: str, Key: dict, ConsistentRead: bool) -> dict:
        del TableName, ConsistentRead
        key = (Key["PK"]["S"], Key["SK"]["S"])
        item = self.items.get(key)
        return {} if item is None else {"Item": item}


def test_dynamodb_session_round_trips_through_typed_attributes(monkeypatch) -> None:
    client = _MemoryDynamoClient()
    monkeypatch.setattr(
        boto3,
        "client",
        lambda service, region_name=None: client,
    )
    repository = DynamoDBSessionRepository("fogchain-test-table")
    expires_at = datetime.now(timezone.utc) + timedelta(hours=1)

    created = repository.create_session(
        "test-session",
        canonical_scenario(),
        expires_at=expires_at,
    )
    loaded = repository.get_session("test-session")

    assert created.state_version == loaded.state_version == 1
    assert loaded.scenario.scenario_id == "CANONICAL-30"
    assert loaded.scenario.provenance.kind.value == "synthetic"
    assert loaded.expires_at == expires_at
