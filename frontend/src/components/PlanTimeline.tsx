import type { Props } from "./UI";
import { journeys, snapshot } from "../logistics";
export function Instructions({
  controller: c,
  only,
}: { only?: string } & Props) {
  const s = c.scenario,
    p = c.activePlan,
    u = c.ui,
    { t } = u;
  if (!s || !p) return null;
  const { zone } = snapshot(s);
  const trips = journeys(s, p);
  return (
    <div className="manifest">
      {!trips.length && <p>{t("noTrip")}</p>}
      {trips
        .filter(({ d }) => !only || only === d.departure_id)
        .map(({ d, cargo, weight, late, destination }) => (
          <article className="trip" key={d.departure_id}>
            <span className="kicker">{d.vehicle_id}</span>
            <h3>{t(d.action)}</h3>
            <dl>
              <dt>{t("depart")}</dt>
              <dd>{u.date(d.depart_at, zone)}</dd>
              <dt>{t("wait")}</dt>
              <dd>
                {d.hold_duration_minutes
                  ? u.duration(d.hold_duration_minutes)
                  : t("nowait")}
              </dd>
              <dt>{t("load")}</dt>
              <dd>
                {cargo.length} {t("shipments")} · {weight} {t("kg")}
              </dd>
              <dt>{t("destination")}</dt>
              <dd>{u.hi ? d.destination_warehouse_id : destination}</dd>
              <dt>{t("arrival")}</dt>
              <dd>{u.date(d.arrive_at, zone)}</dd>
            </dl>
            <small>
              {t("times")} · {zone}
            </small>
            {late > 0 && (
              <p className="warn">
                {late} {t("late")}
              </p>
            )}
            <details>
              <summary>{t("cargo")}</summary>
              <div className="cargo">
                {cargo.map((x) => (
                  <span key={x.shipment_id}>
                    {x.shipment_id} · {x.weight_kg} {t("kg")}
                  </span>
                ))}
              </div>
            </details>
          </article>
        ))}
    </div>
  );
}
export function PlanTimeline({ controller: c }: Props) {
  const s = c.scenario,
    p = c.activePlan,
    u = c.ui,
    { t } = u;
  if (!s || !p) return null;
  return (
    <details className="shipment-outcomes">
      <summary>
        {t("outcomes")} · {s.shipments.length}
      </summary>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {(["shipment", "reason", "deadline", "status"] as const).map(
                (k) => (
                  <th key={k}>{t(k)}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {p.assignments.map((a) => {
              const x = s.shipments.find(
                (y) => y.shipment_id === a.shipment_id,
              )!;
              const d = s.departures.find(
                (y) => y.departure_id === a.departure_id,
              );
              return (
                <tr key={a.shipment_id}>
                  <th>{a.shipment_id}</th>
                  <td>
                    {d?.vehicle_id ??
                      u.label(a.unassigned_reason ?? a.shipment_state)}
                  </td>
                  <td>{u.date(x.deadline_at, snapshot(s).zone)}</td>
                  <td>
                    {t(
                      x.state === "delivered" || x.state === "in_transit"
                        ? x.state
                        : !d
                          ? "unallocated"
                          : Date.parse(d.arrive_at) > Date.parse(x.deadline_at)
                            ? "late"
                            : "timely",
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
