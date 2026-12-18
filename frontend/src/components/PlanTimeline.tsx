import type {
  LogisticsScenario,
  RecoveryPlan,
  ScheduledDeparture,
} from "../api/types";

interface PlanTimelineProps {
  scenario: LogisticsScenario;
  plan: RecoveryPlan;
}

function formatTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

function actionLabel(action: string): string {
  return action.replaceAll("_", " ");
}

function destinationName(
  departure: ScheduledDeparture,
  scenario: LogisticsScenario,
): string {
  return (
    scenario.warehouses.find(
      (warehouse) =>
        warehouse.warehouse_id === departure.destination_warehouse_id,
    )?.name ?? departure.destination_warehouse_id
  );
}

export function PlanTimeline({ scenario, plan }: PlanTimelineProps) {
  const selectedIds = new Set(plan.selected_departure_ids);
  const selectedDepartures = scenario.departures
    .filter((departure) => selectedIds.has(departure.departure_id))
    .sort(
      (first, second) =>
        new Date(first.depart_at).getTime() -
        new Date(second.depart_at).getTime(),
    );
  const assignmentByShipment = new Map(
    plan.assignments.map((assignment) => [assignment.shipment_id, assignment]),
  );
  const assignedByDeparture = new Map<string, number>();
  for (const assignment of plan.assignments) {
    if (assignment.departure_id) {
      assignedByDeparture.set(
        assignment.departure_id,
        (assignedByDeparture.get(assignment.departure_id) ?? 0) + 1,
      );
    }
  }
  const unassigned = scenario.shipments.filter(
    (shipment) =>
      assignmentByShipment.get(shipment.shipment_id)?.unassigned_reason != null,
  );
  const timezone = scenario.warehouses[0]?.timezone ?? "Asia/Kolkata";

  return (
    <section
      className="panel timeline-panel"
      aria-labelledby="timeline-heading"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CHECKED DEPARTURE PLAN</p>
          <h2 id="timeline-heading">The route, as planned</h2>
        </div>
        <span className="quiet-tag">Illustrative · not GPS</span>
      </div>

      {selectedDepartures.length === 0 ? (
        <p className="empty-note">
          The checked plan has no selected departures. Shipment outcomes remain
          visible below.
        </p>
      ) : (
        <div className="departure-timeline">
          {selectedDepartures.map((departure, index) => {
            const vehicle = scenario.vehicles.find(
              (item) => item.vehicle_id === departure.vehicle_id,
            );
            const origin = scenario.warehouses.find(
              (item) => item.warehouse_id === departure.origin_warehouse_id,
            );
            const action = departure.action;
            return (
              <article
                className={`departure-row departure-row--${action}`}
                key={departure.departure_id}
              >
                <div className="departure-time">
                  <span>{formatTime(departure.depart_at, timezone)}</span>
                  <span className="departure-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className={`timeline-marker timeline-marker--${action}`}>
                  <span className="timeline-marker-core" />
                  {index < selectedDepartures.length - 1 && (
                    <span className="timeline-stem" />
                  )}
                </div>
                <div className="departure-detail">
                  <div className="departure-title">
                    <h3>{actionLabel(action)} departure</h3>
                    <span className={`action-pill action-pill--${action}`}>
                      {actionLabel(action)}
                    </span>
                  </div>
                  <p>
                    {origin?.name ?? departure.origin_warehouse_id}
                    <span aria-hidden="true"> → </span>
                    {destinationName(departure, scenario)}
                  </p>
                  <div className="departure-meta">
                    <span>{vehicle?.vehicle_id ?? departure.vehicle_id}</span>
                    <span>
                      {assignedByDeparture.get(departure.departure_id) ?? 0}{" "}
                      shipments
                    </span>
                    <span>
                      Arrival {formatTime(departure.arrive_at, timezone)}
                    </span>
                    {action === "hold" && (
                      <span>{departure.hold_duration_minutes} min hold</span>
                    )}
                    {action === "spare" && (
                      <span>
                        Confirmed spare · ₹
                        {departure.activation_cost_rupees.toLocaleString(
                          "en-IN",
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <details className="shipment-outcomes">
        <summary>
          Shipment outcomes <span>{plan.metrics.shipment_count}</span>
        </summary>
        <div className="shipment-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Shipment</th>
                <th scope="col">Assignment</th>
                <th scope="col">Deadline</th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {scenario.shipments.map((shipment) => {
                const assignment = assignmentByShipment.get(
                  shipment.shipment_id,
                );
                const departure = assignment?.departure_id
                  ? scenario.departures.find(
                      (item) => item.departure_id === assignment.departure_id,
                    )
                  : undefined;
                const delivered =
                  shipment.state === "delivered" ||
                  shipment.state === "in_transit";
                const late =
                  departure !== undefined &&
                  new Date(departure.arrive_at).getTime() >
                    new Date(shipment.deadline_at).getTime();
                const outcome = delivered
                  ? shipment.state.replaceAll("_", " ")
                  : assignment?.departure_id
                    ? late
                      ? "Late"
                      : "On time"
                    : "Unassigned";

                return (
                  <tr key={shipment.shipment_id}>
                    <th scope="row">{shipment.shipment_id}</th>
                    <td>
                      {departure
                        ? `${departure.action} · ${departure.departure_id}`
                        : (assignment?.unassigned_reason?.replaceAll(
                            "_",
                            " ",
                          ) ?? "No assignment")}
                    </td>
                    <td>{formatTime(shipment.deadline_at, timezone)}</td>
                    <td>
                      <span
                        className={`outcome-pill outcome-pill--${late ? "late" : outcome.toLowerCase().replaceAll(" ", "-")}`}
                      >
                        {outcome}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      {unassigned.length > 0 && (
        <p className="unassigned-note">
          {unassigned.length} shipment{unassigned.length === 1 ? "" : "s"}{" "}
          remain unassigned in this checked plan. Review the reasons above; none
          are silently dropped.
        </p>
      )}
    </section>
  );
}
