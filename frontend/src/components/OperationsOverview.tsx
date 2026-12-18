import type { FogChainController } from "../useFogChain";
import { formatTime } from "../format";

export function OperationsOverview({
  controller: c,
}: {
  controller: FogChainController;
}) {
  const {
    scenario: s,
    session,
    activePlan: plan,
    activePlanCurrent,
    activePlanApproved,
    matchesInputs,
  } = c;
  if (!session || !s)
    return (
      <section className="ops-intro">
        <div className="ops-intro-copy">
          <p className="eyebrow">Recovery planning</p>
          <h2>Review the options for a delayed inbound truck.</h2>
          <p>
            Compare the service impact and cost of leaving on schedule, holding
            for cargo or using a confirmed spare.
          </p>
          <svg
            aria-hidden="true"
            viewBox="0 0 540 142"
            className="ops-route"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              d="M4 76h201c55 0 50-53 105-53h218M205 76h323M205 76c55 0 50 53 105 53h218"
              opacity=".6"
              strokeDasharray="6 5"
            />
            <g fill="#15364a">
              <circle cx="205" cy="76" r="7" />
              <circle cx="523" cy="23" r="7" />
              <circle cx="523" cy="76" r="7" />
              <circle cx="523" cy="129" r="7" />
            </g>
            <g
              transform="translate(55 36)"
              strokeLinejoin="round"
              fill="#15364a"
            >
              <path d="M0 33V0h58v33H0Zm58-25h17l13 16v9H58Z" />
              <circle cx="17" cy="34" r="6" />
              <circle cx="70" cy="34" r="6" />
              <path d="M-16 14h9m-18 8h18M66 15h6l6 8H66Z" />
            </g>
            <g stroke="none" fill="#e5f8f4" fontSize="14" fontWeight="600">
              <text x="333" y="16">
                Leave on schedule
              </text>
              <text x="333" y="69">
                Hold for cargo
              </text>
              <text x="333" y="122">
                Confirmed spare
              </text>
            </g>
          </svg>
        </div>
        <ol className="ops-steps">
          {[
            "Set the estimate and budget",
            "Compare checked alternatives",
            "Review and record approval",
          ].map((label, i) => (
            <li key={label}>
              <span>0{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </section>
    );

  const ready = s.shipments.filter((x) => x.state === "ready").length;
  const inbound = s.shipments.filter((x) => x.state === "inbound").length;
  const spares = s.vehicles.filter(
    (x) => x.status === "confirmed_spare",
  ).length;
  const used = new Set(c.plannedDepartures.map((d) => d.vehicle_id));
  const current = activePlanCurrent && matchesInputs;
  const zones = new Map(s.warehouses.map((w) => [w.warehouse_id, w.timezone]));
  const stats = [
    [s.shipments.length, "Shipments"],
    [ready, "Ready"],
    [inbound, "Inbound"],
    [spares, "Confirmed spares"],
  ];
  return (
    <section className="ops-network">
      <div className="ops-subhead">
        <h2>Network snapshot</h2>
        <span className="ops-tag">
          {s.provenance.kind} · v{session.state_version}
        </span>
      </div>
      <div className="ops-stats">
        {stats.map(([value, label]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="ops-inbound">
        <div>
          <p className="eyebrow">Affected trip</p>
          <strong>{s.disruption.affected_trip_id}</strong>
        </div>
        <div>
          <p className="eyebrow">Scheduled arrival</p>
          <strong>
            {formatTime(
              s.disruption.scheduled_arrival_at,
              s.warehouses[0]?.timezone,
            )}
          </strong>
        </div>
        <div>
          <p className="eyebrow">Transfer</p>
          <strong>{s.disruption.transfer_minutes} min</strong>
        </div>
      </div>
      <details className="fleet">
        <summary>Vehicle availability &amp; facilities</summary>
        <div className="ops-subhead">
          <h3>Vehicle availability</h3>
          <small>Scenario snapshot</small>
        </div>
        <div
          className="ops-table"
          tabIndex={0}
          role="region"
          aria-label="Fleet resources"
        >
          <table>
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Origin</th>
                <th>Capacity</th>
                <th>Status</th>
                <th>Plan</th>
              </tr>
            </thead>
            <tbody>
              {s.vehicles.map((v) => (
                <tr key={v.vehicle_id}>
                  <th scope="row">{v.vehicle_id}</th>
                  <td>{v.current_warehouse_id}</td>
                  <td>{v.capacity_kg.toLocaleString("en-IN")} kg</td>
                  <td>
                    <span className={"ops-status " + v.status}>
                      {v.status.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td>
                    {current && used.has(v.vehicle_id) ? "Selected" : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="ops-windows">
          <summary>Facilities and vehicle windows</summary>
          {s.warehouses.map((w) => (
            <p key={w.warehouse_id}>
              <strong>{w.name}</strong> · {w.loading_docks} loading /{" "}
              {w.receiving_docks} receiving docks · {w.timezone}
            </p>
          ))}
          {s.vehicles.map((v) => (
            <p key={v.vehicle_id}>
              <strong>{v.vehicle_id}</strong> ·{" "}
              {formatTime(v.available_from, zones.get(v.current_warehouse_id))}{" "}
              –{" "}
              {formatTime(v.available_until, zones.get(v.current_warehouse_id))}
              {v.volume_capacity_l !== null &&
                " · " + v.volume_capacity_l.toLocaleString("en-IN") + " L"}
            </p>
          ))}
        </details>
      </details>
      <div className="ops-summary">
        <strong>
          {!plan
            ? c.recovery.plan
              ? "Checked preview · save to review for approval"
              : "Compare alternatives to begin"
            : !activePlanCurrent
              ? "Stale plan"
              : !matchesInputs
                ? "Inputs changed"
                : activePlanApproved
                  ? "Approval recorded"
                  : "Checked draft"}
        </strong>
        {current && plan && (
          <span>
            {plan.metrics.on_time_count} on time · {plan.metrics.late_count}{" "}
            late · {plan.metrics.unassigned_count} unassigned · ₹
            {plan.metrics.cash_cost_rupees.toLocaleString("en-IN")} cash
          </span>
        )}
        {plan && <a href="#plan-heading">Review plan ↓</a>}
      </div>
      {session.approved_plan_id && !activePlanApproved && (
        <p className="ops-history">
          Last approval · revision {session.approved_revision}
        </p>
      )}
    </section>
  );
}
