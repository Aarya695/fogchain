from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Mapping

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    ScheduledDeparture,
    Shipment,
    ShipmentState,
    UnassignedReason,
    Vehicle,
    VehicleStatus,
)


@dataclass(frozen=True)
class CandidateSet:
    departures: tuple[ScheduledDeparture, ...]
    eligible_shipment_ids_by_departure: Mapping[str, tuple[str, ...]]
    ineligibility_reason_by_shipment: Mapping[str, tuple[UnassignedReason, ...]]
    rejected_departure_reasons: Mapping[str, tuple[str, ...]]

    def eligible_departures_for(self, shipment_id: str) -> tuple[str, ...]:
        return tuple(
            departure_id
            for departure_id, shipment_ids in self.eligible_shipment_ids_by_departure.items()
            if shipment_id in shipment_ids
        )


def _validate_departure(
    departure: ScheduledDeparture,
    vehicle: Vehicle | None,
    scenario: LogisticsScenario,
) -> tuple[str, ...]:
    reasons: list[str] = []
    if not departure.permitted:
        reasons.append("departure is not permitted")
    if vehicle is None:
        reasons.append("vehicle is not present in the scenario")
        return tuple(reasons)
    if vehicle.status == VehicleStatus.UNAVAILABLE:
        reasons.append("vehicle is unavailable")
    elif departure.action == DepartureAction.SPARE:
        if vehicle.status != VehicleStatus.CONFIRMED_SPARE:
            reasons.append("spare status is not confirmed")
    elif vehicle.status != VehicleStatus.AVAILABLE:
        reasons.append("vehicle is not an available scheduled vehicle")
    if departure.origin_warehouse_id != vehicle.current_warehouse_id:
        reasons.append("vehicle is not confirmed at the departure origin")
    if departure.load_start < vehicle.available_from or departure.vehicle_release_at > vehicle.available_until:
        reasons.append("departure is outside the vehicle availability window")
    vehicle_use = _vehicle_use_window(departure)
    if any(vehicle_use.overlaps(commitment) for commitment in vehicle.fixed_commitments):
        reasons.append("departure conflicts with a fixed vehicle commitment")
    warehouses = {warehouse.warehouse_id: warehouse for warehouse in scenario.warehouses}
    origin = warehouses.get(departure.origin_warehouse_id)
    destination = warehouses.get(departure.destination_warehouse_id)
    if origin is None or not origin.allows_loading(departure.load_start, departure.load_end):
        reasons.append("loading is outside warehouse operating windows")
    if destination is None or not destination.allows_receiving_interval(
        departure.arrive_at,
        departure.arrive_at + timedelta(minutes=departure.receiving_unload_minutes),
    ):
        reasons.append("receiving is outside warehouse operating windows")
    cutoff = scenario.disruption.latest_hold_until
    if departure.action == DepartureAction.HOLD and cutoff and departure.depart_at > cutoff:
        reasons.append("departure exceeds the latest permitted hold")
    return tuple(reasons)


def _vehicle_use_window(departure: ScheduledDeparture):
    from fogchain.domain.models import TimeWindow

    return TimeWindow(start=departure.load_start, end=departure.vehicle_release_at)


def _shipment_reason(
    shipment: Shipment,
    base_departures: tuple[ScheduledDeparture, ...],
    valid_departures: tuple[ScheduledDeparture, ...],
    scenario: LogisticsScenario,
) -> tuple[UnassignedReason, ...]:
    route_matches = [
        departure
        for departure in base_departures
        if departure.origin_warehouse_id == shipment.origin_warehouse_id
        and departure.destination_warehouse_id == shipment.destination_warehouse_id
    ]
    valid_route_matches = [
        departure
        for departure in valid_departures
        if departure.origin_warehouse_id == shipment.origin_warehouse_id
        and departure.destination_warehouse_id == shipment.destination_warehouse_id
    ]
    if shipment.locked_departure_id:
        if any(departure.departure_id == shipment.locked_departure_id for departure in valid_route_matches):
            return ()
        return (UnassignedReason.NEXT_TRIP_CONFLICT,)
    if not valid_route_matches:
        if route_matches and all(d.action == DepartureAction.SPARE for d in route_matches):
            return (UnassignedReason.UNAVAILABLE_SPARE,)
        return (UnassignedReason.NO_ELIGIBLE_SLOT,)
    if shipment.state == ShipmentState.DELIVERED:
        return ()
    ready_matches = [
        departure
        for departure in valid_route_matches
        if shipment.state == ShipmentState.IN_TRANSIT
        or departure.load_start >= shipment.estimated_ready_at
    ]
    if not ready_matches:
        return (UnassignedReason.CARGO_NOT_READY,)
    vehicles_by_id = {
        vehicle.vehicle_id: vehicle
        for vehicle in scenario.vehicles
    }
    if shipment.volume_l is None and all(
        vehicles_by_id[departure.vehicle_id].volume_capacity_l is not None
        for departure in ready_matches
    ):
        return (UnassignedReason.MISSING_VOLUME,)
    return ()


def schedule_conflict(
    selected_departures: list[ScheduledDeparture], scenario: LogisticsScenario
) -> UnassignedReason | None:
    for index, first in enumerate(selected_departures):
        for second in selected_departures[index + 1 :]:
            if first.pattern_id == second.pattern_id:
                return UnassignedReason.NEXT_TRIP_CONFLICT
            if first.vehicle_id != second.vehicle_id:
                continue
            first_overlaps = first.load_start < second.vehicle_release_at
            second_overlaps = second.load_start < first.vehicle_release_at
            if first_overlaps and second_overlaps:
                return UnassignedReason.NEXT_TRIP_CONFLICT
            earlier, later = sorted((first, second), key=lambda item: item.load_start)
            if earlier.destination_warehouse_id != later.origin_warehouse_id:
                return UnassignedReason.NEXT_TRIP_CONFLICT
    for attr, capacity_attr in (
        ("origin_warehouse_id", "loading_docks"),
        ("destination_warehouse_id", "receiving_docks"),
    ):
        groups: dict[str, list[tuple[object, object]]] = {}
        for departure in selected_departures:
            if attr == "origin_warehouse_id":
                interval = (departure.load_start, departure.load_end)
            else:
                interval = (
                    departure.arrive_at,
                    departure.arrive_at
                    + timedelta(minutes=departure.receiving_unload_minutes),
                )
            groups.setdefault(getattr(departure, attr), []).append(interval)
        warehouses = {item.warehouse_id: item for item in scenario.warehouses}
        for warehouse_id, intervals in groups.items():
            capacity = getattr(warehouses[warehouse_id], capacity_attr)
            points = sorted(
                [(start, 1) for start, end in intervals]
                + [(end, -1) for start, end in intervals]
            )
            active = 0
            for _, delta in points:
                active += delta
                if active > capacity:
                    return UnassignedReason.DOCK_CONFLICT
    return None


def explain_unassigned(
    scenario: LogisticsScenario,
    candidates: CandidateSet,
    shipment: Shipment,
    chosen_ids: set[str],
    assigned: dict[str, str],
    spent: int,
) -> UnassignedReason:
    """Explain insertion into this plan, without claiming global infeasibility."""
    static = candidates.ineligibility_reason_by_shipment.get(shipment.shipment_id)
    if static:
        return static[0]
    vehicles = {v.vehicle_id: v for v in scenario.vehicles}
    eligible = set(candidates.eligible_departures_for(shipment.shipment_id))
    if not eligible:
        return UnassignedReason.NO_ELIGIBLE_SLOT
    selected = [d for d in candidates.departures if d.departure_id in chosen_ids]
    conflicts: set[UnassignedReason] = set()
    has_capacity = False
    for departure in candidates.departures:
        key = departure.departure_id
        if key not in eligible:
            continue
        vehicle = vehicles[departure.vehicle_id]
        cargo = [s for s in scenario.shipments if assigned.get(s.shipment_id) == key]
        if shipment.weight_kg + sum(s.weight_kg for s in cargo) > vehicle.capacity_kg:
            continue
        if vehicle.volume_capacity_l is not None:
            # Eligibility excludes missing volumes for volume-limited vehicles.
            if shipment.volume_l + sum(s.volume_l for s in cargo) > vehicle.volume_capacity_l:
                continue
        has_capacity = True
        cost = 0
        if key not in chosen_ids:
            if departure.action == DepartureAction.HOLD:
                cost = departure.hold_duration_minutes * scenario.cost_policy.hold_cost_rupees_per_minute
            elif departure.action == DepartureAction.SPARE:
                cost = departure.activation_cost_rupees
        if spent + cost > scenario.operating_budget_rupees:
            continue
        if key not in chosen_ids:
            conflict = schedule_conflict([*selected, departure], scenario)
            if conflict:
                conflicts.add(conflict)
                continue
        return UnassignedReason.SERVICE_COST_TRADEOFF
    if len(conflicts) == 1:
        return next(iter(conflicts))
    if conflicts:
        return UnassignedReason.NO_ELIGIBLE_SLOT
    return UnassignedReason.BUDGET_LIMIT if has_capacity else UnassignedReason.FULL_VEHICLE


def generate_candidates(
    scenario: LogisticsScenario,
    allowed_actions: set[DepartureAction] | None = None,
) -> CandidateSet:
    """Return only scheduled departures that are physically possible from known state."""
    vehicles = {vehicle.vehicle_id: vehicle for vehicle in scenario.vehicles}
    base_departures = tuple(
        d for d in scenario.departures if allowed_actions is None or d.action in allowed_actions
    )
    rejected: dict[str, tuple[str, ...]] = {}
    candidates: list[ScheduledDeparture] = []
    for departure in base_departures:
        reasons = _validate_departure(departure, vehicles.get(departure.vehicle_id), scenario)
        if reasons:
            rejected[departure.departure_id] = reasons
            continue
        candidates.append(departure)

    eligible: dict[str, tuple[str, ...]] = {}
    for departure in candidates:
        shipment_ids = []
        for shipment in scenario.shipments:
            if shipment.state == ShipmentState.DELIVERED:
                continue
            if shipment.locked_departure_id and shipment.locked_departure_id != departure.departure_id:
                continue
            if (
                shipment.origin_warehouse_id != departure.origin_warehouse_id
                or shipment.destination_warehouse_id != departure.destination_warehouse_id
            ):
                continue
            if shipment.state != ShipmentState.IN_TRANSIT and shipment.estimated_ready_at > departure.load_start:
                continue
            vehicle = vehicles[departure.vehicle_id]
            if vehicle.volume_capacity_l is not None and shipment.volume_l is None:
                continue
            shipment_ids.append(shipment.shipment_id)
        eligible[departure.departure_id] = tuple(shipment_ids)

    valid_departures = tuple(candidates)
    reasons_by_shipment = {
        shipment.shipment_id: _shipment_reason(
            shipment,
            base_departures,
            valid_departures,
            scenario,
        )
        for shipment in scenario.shipments
        if not shipment.locked_departure_id and shipment.state != ShipmentState.DELIVERED
    }
    return CandidateSet(
        departures=tuple(candidates),
        eligible_shipment_ids_by_departure=eligible,
        ineligibility_reason_by_shipment=reasons_by_shipment,
        rejected_departure_reasons=rejected,
    )
