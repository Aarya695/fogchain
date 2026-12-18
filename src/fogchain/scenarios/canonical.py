from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fogchain.domain.models import (
    CostPolicy,
    DataProvenance,
    DepartureAction,
    DisruptionEvent,
    EvaluationTruth,
    LogisticsScenario,
    ProvenanceKind,
    ScenarioFixture,
    ServicePolicy,
    Shipment,
    ShipmentState,
    ScheduledDeparture,
    Vehicle,
    VehicleStatus,
    Warehouse,
    TimeWindow,
)

GENERATOR_VERSION = "fogchain-scenarios-1"
IST = ZoneInfo("Asia/Kolkata")
CASE_DATE = datetime(2026, 12, 17, tzinfo=IST)


def _at(hour: int, minute: int = 0) -> datetime:
    return CASE_DATE.replace(hour=hour, minute=minute)


def _provenance(seed: int, source: str = "canonical-synthetic-generator") -> DataProvenance:
    return DataProvenance(
        kind=ProvenanceKind.SYNTHETIC,
        source=source,
        seed=seed,
        generator_version=GENERATOR_VERSION,
        quality_notes=("Illustrative synthetic logistics data; not company records.",),
    )


def canonical_fixture(
    seed: int = 0,
    estimated_delay_minutes: int = 120,
    realized_delay_minutes: int | None = None,
) -> ScenarioFixture:
    """Build the specification's illustrative 30-shipment case.

    Only ``planning`` is supplied to decision algorithms. The realized delay is
    kept in a separate evaluation-only object.
    """
    provenance = _provenance(seed)
    warehouse = Warehouse(
        warehouse_id="HUB-ORIGIN",
        name="Illustrative origin warehouse",
        loading_docks=2,
        receiving_docks=2,
        dock_slot_minutes=15,
        loading_windows=(TimeWindow(start=_at(7), end=_at(18)),),
        receiving_windows=(TimeWindow(start=_at(7), end=_at(19)),),
        provenance=provenance,
    )
    destination = Warehouse(
        warehouse_id="HUB-DESTINATION",
        name="Illustrative destination warehouse",
        loading_docks=1,
        dock_slot_minutes=15,
        loading_windows=(TimeWindow(start=_at(7), end=_at(18)),),
        receiving_windows=(TimeWindow(start=_at(7), end=_at(19)),),
        provenance=provenance,
    )
    vehicles = (
        Vehicle(
            vehicle_id="TRUCK-PRIMARY",
            current_warehouse_id=warehouse.warehouse_id,
            capacity_kg=4_000,
            available_from=_at(7),
            available_until=_at(19),
            status=VehicleStatus.AVAILABLE,
            provenance=provenance,
        ),
        Vehicle(
            vehicle_id="TRUCK-SPARE-CONFIRMED",
            current_warehouse_id=warehouse.warehouse_id,
            capacity_kg=2_000,
            available_from=_at(10),
            available_until=_at(19),
            status=VehicleStatus.CONFIRMED_SPARE,
            provenance=provenance,
        ),
    )
    shipments: list[Shipment] = []
    for index in range(10):
        shipments.append(
            Shipment(
                shipment_id=f"READY-{index + 1:02d}",
                origin_warehouse_id=warehouse.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                weight_kg=100,
                estimated_ready_at=_at(8),
                deadline_at=_at(12),
                priority=2,
                state=ShipmentState.READY,
                provenance=provenance,
            )
        )
    inbound_ready = _at(8, 30) + timedelta(minutes=estimated_delay_minutes + 15)
    for index in range(5):
        shipments.append(
            Shipment(
                shipment_id=f"URGENT-{index + 1:02d}",
                origin_warehouse_id=warehouse.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                weight_kg=100,
                estimated_ready_at=inbound_ready,
                deadline_at=_at(12),
                priority=3,
                state=ShipmentState.INBOUND,
                inbound_trip_id="INBOUND-TRUCK-1",
                provenance=provenance,
            )
        )
    for index in range(15):
        shipments.append(
            Shipment(
                shipment_id=f"STANDARD-{index + 1:02d}",
                origin_warehouse_id=warehouse.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                weight_kg=100,
                estimated_ready_at=inbound_ready,
                deadline_at=_at(14),
                priority=1,
                state=ShipmentState.INBOUND,
                inbound_trip_id="INBOUND-TRUCK-1",
                provenance=provenance,
            )
        )

    departures = []
    for departure_minute in range(0, 181, 15):
        depart_at = _at(9) + timedelta(minutes=departure_minute)
        departures.append(
            ScheduledDeparture(
                departure_id=f"PRIMARY-{departure_minute:03d}",
                pattern_id="PRIMARY-OUTBOUND-TRIP",
                vehicle_id="TRUCK-PRIMARY",
                origin_warehouse_id=warehouse.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                action=DepartureAction.LEAVE if departure_minute == 0 else DepartureAction.HOLD,
                load_start=depart_at - timedelta(minutes=15),
                load_end=depart_at,
                depart_at=depart_at,
                arrive_at=depart_at + timedelta(minutes=120),
                vehicle_release_at=depart_at + timedelta(minutes=150),
                original_departure_at=_at(9) if departure_minute else None,
                hold_cost_rupees_per_minute=8,
                hold_duration_minutes=departure_minute,
                provenance=provenance,
            )
        )
    spare_departure = _at(11)
    departures.append(
        ScheduledDeparture(
            departure_id="SPARE-1100",
            pattern_id="SPARE-OUTBOUND-TRIP",
            vehicle_id="TRUCK-SPARE-CONFIRMED",
            origin_warehouse_id=warehouse.warehouse_id,
            destination_warehouse_id=destination.warehouse_id,
            action=DepartureAction.SPARE,
            load_start=spare_departure - timedelta(minutes=15),
            load_end=spare_departure,
            depart_at=spare_departure,
            arrive_at=spare_departure + timedelta(minutes=120),
            vehicle_release_at=spare_departure + timedelta(minutes=150),
            activation_cost_rupees=1_800,
            provenance=provenance,
        )
    )
    planning = LogisticsScenario(
        scenario_id="CANONICAL-30",
        seed=seed,
        created_at=_at(7, 45),
        warehouses=(warehouse, destination),
        vehicles=vehicles,
        shipments=tuple(shipments),
        departures=tuple(departures),
        disruption=DisruptionEvent(
            event_id="FOG-INBOUND-1",
            affected_trip_id="INBOUND-TRUCK-1",
            scheduled_arrival_at=_at(8, 30),
            estimated_delay_minutes=estimated_delay_minutes,
            transfer_minutes=15,
            recorded_at=_at(7, 45),
            latest_hold_until=_at(12),
            source="synthetic-demo-disruption",
            provenance=provenance,
        ),
        operating_budget_rupees=3_000,
        cost_policy=CostPolicy(
            policy=ServicePolicy.BALANCED,
            late_penalty_rupees_by_priority=(300, 300, 300, 300, 300),
            unassigned_penalty_rupees_by_priority=(600, 600, 600, 600, 600),
        ),
        provenance=provenance,
    )
    truth = EvaluationTruth(
        realized_delay_minutes=(
            estimated_delay_minutes if realized_delay_minutes is None else realized_delay_minutes
        ),
        provenance=provenance,
    )
    return ScenarioFixture(planning=planning, evaluation_truth=truth)


def canonical_scenario(
    seed: int = 0,
    estimated_delay_minutes: int = 120,
) -> LogisticsScenario:
    """Return planning-only data; do not expose evaluation truth to the solver."""
    return canonical_fixture(seed, estimated_delay_minutes).planning
