from __future__ import annotations

import random
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fogchain.domain.models import (
    CostPolicy,
    DataProvenance,
    DepartureAction,
    DisruptionEvent,
    LogisticsScenario,
    ProvenanceKind,
    ScheduledDeparture,
    ServicePolicy,
    Shipment,
    ShipmentState,
    TimeWindow,
    Vehicle,
    VehicleStatus,
    Warehouse,
)
from fogchain.scenarios.canonical import GENERATOR_VERSION

IST = ZoneInfo("Asia/Kolkata")
SCENARIO_DATE = datetime(2026, 12, 17, tzinfo=IST)


def generate_seeded_scenario(seed: int = 20261217, shipment_count: int = 100) -> LogisticsScenario:
    """Generate an explicitly fictional three-hub, eight-vehicle test network."""
    if shipment_count < 1 or shipment_count > 1_000:
        raise ValueError("shipment_count must be between 1 and 1000")
    rng = random.Random(seed)
    provenance = DataProvenance(
        kind=ProvenanceKind.SYNTHETIC,
        source="fogchain-seeded-scenario-generator",
        seed=seed,
        generator_version=GENERATOR_VERSION,
        quality_notes=(
            "All facilities, shipments, schedules, capacities, costs, and disruptions are synthetic assumptions.",
            "No live-fleet, carrier, or customer data is represented.",
        ),
    )

    def at(hour: int, minute: int = 0) -> datetime:
        return SCENARIO_DATE.replace(hour=hour, minute=minute)

    warehouses = tuple(
        Warehouse(
            warehouse_id=f"HUB-{code}",
            name=f"Fictional simulated hub {code}",
            loading_docks=2 if code == "A" else 1,
            receiving_docks=1,
            dock_slot_minutes=15,
            loading_windows=(TimeWindow(start=at(7), end=at(18)),),
            receiving_windows=(TimeWindow(start=at(7), end=at(19)),),
            provenance=provenance,
        )
        for code in ("A", "B", "C")
    )
    primary = Warehouse.model_validate(warehouses[0])
    vehicles = []
    for index in range(8):
        if index < 4:
            status = VehicleStatus.AVAILABLE
        elif index < 6:
            status = VehicleStatus.CONFIRMED_SPARE
        else:
            status = VehicleStatus.UNAVAILABLE
        vehicles.append(
            Vehicle(
                vehicle_id=f"VEHICLE-{index + 1:02d}",
                current_warehouse_id=primary.warehouse_id,
                capacity_kg=3_500 if index < 4 else 2_500,
                volume_capacity_l=18_000 if index < 4 else 12_000,
                available_from=at(7),
                available_until=at(19),
                status=status,
                provenance=provenance,
            )
        )

    outbound_scheduled = at(8, 30) + timedelta(minutes=rng.randint(0, 30))
    estimated_delay = rng.choice((0, 30, 60, 90, 120, 150))
    estimated_ready = outbound_scheduled + timedelta(minutes=estimated_delay + 30)
    shipments = []
    for index in range(shipment_count):
        destination = warehouses[1 + (index % 2)]
        is_inbound = index % 4 != 0
        ready_at = estimated_ready if is_inbound else at(8)
        deadline = at(12 if index % 5 == 0 else 14) + timedelta(minutes=rng.choice((0, 30, 60)))
        shipments.append(
            Shipment(
                shipment_id=f"S-{seed}-{index + 1:04d}",
                origin_warehouse_id=primary.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                weight_kg=rng.randint(60, 180),
                volume_l=rng.randint(300, 1_000),
                estimated_ready_at=ready_at,
                deadline_at=deadline,
                priority=rng.randint(1, 5),
                state=ShipmentState.INBOUND if is_inbound else ShipmentState.READY,
                inbound_trip_id=f"INBOUND-{seed}" if is_inbound else None,
                provenance=provenance,
            )
        )
    departures = []
    route_vehicles = (
        (vehicles[0], warehouses[1]),
        (vehicles[1], warehouses[2]),
        (vehicles[2], warehouses[1]),
        (vehicles[3], warehouses[2]),
    )
    for vehicle_index, (vehicle, destination) in enumerate(route_vehicles):
        start = at(9 if vehicle_index < 2 else 10)
        pattern = f"REGULAR-{vehicle.vehicle_id}"
        for offset in range(0, 121, 30):
            depart_at = start + timedelta(minutes=offset)
            departures.append(
                ScheduledDeparture(
                    departure_id=f"{pattern}-{offset:03d}",
                    pattern_id=pattern,
                    vehicle_id=vehicle.vehicle_id,
                    origin_warehouse_id=primary.warehouse_id,
                    destination_warehouse_id=destination.warehouse_id,
                    action=DepartureAction.LEAVE if offset == 0 else DepartureAction.HOLD,
                    load_start=depart_at - timedelta(minutes=30),
                    load_end=depart_at,
                    depart_at=depart_at,
                    arrive_at=depart_at + timedelta(minutes=120),
                    vehicle_release_at=depart_at + timedelta(minutes=180),
                    original_departure_at=start if offset else None,
                    hold_cost_rupees_per_minute=8,
                    hold_duration_minutes=offset,
                    provenance=provenance,
                )
            )
    for spare_index, destination in enumerate((warehouses[1], warehouses[2])):
        vehicle = vehicles[4 + spare_index]
        depart_at = at(11)
        departures.append(
            ScheduledDeparture(
                departure_id=f"SPARE-{vehicle.vehicle_id}",
                pattern_id=f"SPARE-{vehicle.vehicle_id}",
                vehicle_id=vehicle.vehicle_id,
                origin_warehouse_id=primary.warehouse_id,
                destination_warehouse_id=destination.warehouse_id,
                action=DepartureAction.SPARE,
                load_start=depart_at - timedelta(minutes=30),
                load_end=depart_at,
                depart_at=depart_at,
                arrive_at=depart_at + timedelta(minutes=120),
                vehicle_release_at=depart_at + timedelta(minutes=180),
                activation_cost_rupees=1_800,
                provenance=provenance,
            )
        )

    return LogisticsScenario(
        scenario_id=f"SEEDED-{seed}-{shipment_count}",
        seed=seed,
        created_at=at(7, 45),
        warehouses=warehouses,
        vehicles=tuple(vehicles),
        shipments=tuple(shipments),
        departures=tuple(departures),
        disruption=DisruptionEvent(
            event_id=f"DISRUPTION-{seed}",
            affected_trip_id=f"INBOUND-{seed}",
            scheduled_arrival_at=outbound_scheduled,
            estimated_delay_minutes=estimated_delay,
            transfer_minutes=30,
            recorded_at=at(7, 45),
            latest_hold_until=at(12),
            source="synthetic-seeded-disruption",
            provenance=provenance,
        ),
        operating_budget_rupees=3_600,
        cost_policy=CostPolicy(policy=ServicePolicy.BALANCED),
        provenance=provenance,
    )
