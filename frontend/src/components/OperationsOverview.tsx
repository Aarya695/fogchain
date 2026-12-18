import { Icon, type Props } from "./UI";
import { snapshot } from "../logistics";
export function Network({ controller: c }: Props) {
  const s = c.scenario;
  const { t, date } = c.ui;
  const data = s ? snapshot(s) : null;
  const points = [
    ["truck", "inbound", data ? data.inbound + " " + t("shipments") : ""],
    ["depot", "warehouse", data ? data.ready + " " + t("ready") : ""],
    [
      "clock",
      "scheduled",
      data?.scheduled ? date(data.scheduled.depart_at, data.zone, true) : "",
    ],
  ] as const;
  return (
    <figure aria-label={t("diagram")} className="network">
      {points.map(([icon, key, value]) => (
        <div key={key}>
          <span>
            <Icon name={icon} />
          </span>
          <strong>{t(key)}</strong>
          {value && <small>{value}</small>}
        </div>
      ))}
      {data && (
        <figcaption>
          <Icon name="truck" />
          {data.spare.length
            ? t("spares") +
              " · " +
              data.spare.map((v) => v.vehicle_id).join(", ")
            : t("noSpare")}
        </figcaption>
      )}
    </figure>
  );
}
export function Disruption({ controller: c }: Props) {
  const s = c.scenario;
  if (!s) return null;
  const { t, duration } = c.ui;
  const { inbound, ready } = snapshot(s);
  return (
    <p className="brief">
      {t(s.disruption.estimated_delay_minutes ? "disruption" : "noDelay", {
        truck: s.disruption.affected_trip_id,
        n: inbound,
        ready,
        time: duration(s.disruption.estimated_delay_minutes),
      })}
    </p>
  );
}
export function OperationsOverview({ controller: c }: Props) {
  const { t, duration } = c.ui;
  const s = c.scenario;
  if (!s)
    return (
      <section className="intro">
        <span className="flag">{t("demo")}</span>
        <h1>{t("welcome")}</h1>
        <p>{t("intro")}</p>
        <Network controller={c} />
      </section>
    );
  const { inbound, available, spare } = snapshot(s);
  return (
    <section className="incident">
      <div className="row">
        <span className="flag">{t("demo")}</span>
        <strong className="state">
          {t(
            c.approvalReceipt
              ? "approved"
              : c.activePlanEligible
                ? "draft"
                : c.comparisonIsCurrent
                  ? "compare"
                  : "waiting",
          )}
        </strong>
      </div>
      <h1>
        {t(s.disruption.estimated_delay_minutes ? "active" : "onSchedule")} ·{" "}
        {s.disruption.affected_trip_id}
      </h1>
      <Disruption controller={c} />
      <div className="facts">
        {(
          [
            ["clock", "delay", duration(s.disruption.estimated_delay_minutes)],
            ["box", "incoming", inbound],
            ["truck", "available", available.length],
            ["truck", "spares", spare.length],
          ] as const
        ).map(([icon, key, value]) => (
          <div key={key}>
            <Icon name={icon} />
            <span>{t(key)}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <a className="primary-button" href="#adjust">
        {t("review")} <Icon name="arrow" />
      </a>
    </section>
  );
}
