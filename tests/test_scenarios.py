from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from fogchain.domain.models import DataProvenance, ProvenanceKind, TimeWindow
from fogchain.scenarios.canonical import canonical_fixture, canonical_scenario
from fogchain.scenarios.generator import generate_seeded_scenario


def test_canonical_case_has_documented_shipments_and_estimated_readiness() -> None:
    scenario = canonical_scenario()
    ready = [shipment for shipment in scenario.shipments if shipment.shipment_id.startswith("READY-")]
    urgent = [shipment for shipment in scenario.shipments if shipment.shipment_id.startswith("URGENT-")]
    standard = [
        shipment for shipment in scenario.shipments if shipment.shipment_id.startswith("STANDARD-")
    ]

    assert (len(ready), len(urgent), len(standard)) == (10, 5, 15)
    assert scenario.disruption.estimated_delay_minutes == 120
    assert all(shipment.estimated_ready_at.hour == 8 for shipment in ready)
    assert all(shipment.estimated_ready_at.hour == 10 for shipment in urgent + standard)
    assert all(shipment.provenance.kind == ProvenanceKind.SYNTHETIC for shipment in scenario.shipments)
    assert scenario.provenance.seed == scenario.seed


def test_canonical_estimate_and_realized_delay_are_separate() -> None:
    fixture = canonical_fixture(seed=21, estimated_delay_minutes=120, realized_delay_minutes=150)

    assert not hasattr(fixture.planning.disruption, "realized_delay_minutes")
    assert fixture.evaluation_truth.realized_delay_minutes == 150
    assert fixture.planning.disruption.estimated_delay_minutes == 120


def test_seeded_scenarios_are_reproducible_and_scale_to_documented_size() -> None:
    first = generate_seeded_scenario(seed=319, shipment_count=100)
    second = generate_seeded_scenario(seed=319, shipment_count=100)

    assert first.model_dump(mode="json") == second.model_dump(mode="json")
    assert len(first.shipments) == 100
    assert len(first.warehouses) == 3
    assert len(first.vehicles) == 8
    assert first.provenance.kind == ProvenanceKind.SYNTHETIC


def test_domain_rejects_naive_timestamps_and_negative_capacity() -> None:
    with pytest.raises(ValidationError):
        TimeWindow(
            start=datetime(2026, 12, 17, 8),
            end=datetime(2026, 12, 17, 9),
        )

    with pytest.raises(ValidationError):
        DataProvenance(kind=ProvenanceKind.SYNTHETIC, source="generator", seed=-1)
