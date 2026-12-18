import { useState, type CSSProperties } from "react";
import { journeys, snapshot, grouped, optionTitle } from "../logistics";
import type { UI } from "../locale";
import { Icon, type Props } from "./UI";
import { Santa } from "./Santa";
import "../winter.css";

type Trips = ReturnType<typeof journeys>;
function Convoy({ trips, u }: { trips: Trips; u: UI }) {
  if (!trips.length) return null;
  const origin = Math.min(
    ...trips.map(({ d }) => Date.parse(d.original_departure_at ?? d.depart_at)),
  );
  const offset = ({ d }: Trips[number]) =>
    (Date.parse(d.depart_at) - origin) / 60000;
  const scale = 4 / Math.max(120, ...trips.map(offset));
  const shown = trips.slice(0, 3);
  return (
    <>
      {shown.map((trip, i) => {
        const { d } = trip;
        const label =
          d.action === "hold"
            ? u.t("holdLabel", { n: d.hold_duration_minutes })
            : u.t(
                d.action === "spare"
                  ? "spareLabel"
                  : d.action === "leave"
                    ? "leaveLabel"
                    : "rollover",
              );
        return (
          <div
            key={d.departure_id}
            className="scene-truck"
            data-action={d.action}
            style={
              {
                "--start": 10 + (shown.length - 1 - i) * 17 + "%",
                "--finish": 76 - i * 17 + "%",
                "--wait": Math.max(0, offset(trip) * scale) + "s",
                "--lift": (i % 2) * 29 + "px",
              } as CSSProperties
            }
          >
            <img src="/winter/cargo.webp" alt="" />
            <i className="headlamp" />
            <span>{label}</span>
          </div>
        );
      })}
    </>
  );
}
export function WinterVillage({ controller: c }: Props) {
  const [paused, setPaused] = useState(false),
    [pass, setPass] = useState(0);
  const { ui: u, scene, scenario: s } = c,
    { t } = u;
  const opening = !c.missionStarted && !s;
  const { plan, phase } = c.recovery;
  const planning = scene.stage === "PLANNING";
  const approved = !!c.approvalReceipt && scene.stage === "APPROVED";
  const trips = s && plan && !planning ? journeys(s, plan) : [];
  const inbound = s ? snapshot(s).inbound : 0;
  const foggy = !!s && c.estimatedDelay > 0;
  const title = !s
    ? t("north")
    : planning
      ? t("board")
      : !plan
        ? t("inbound")
        : t(
            approved
              ? "approved"
              : phase === "Saved draft"
                ? "draft"
                : c.recovery.isRecommended
                  ? "recommended"
                  : "yourChoice",
          );
  const options =
    c.comparison && c.comparisonIsCurrent
      ? grouped(
          c.comparison.alternatives,
          c.comparison.recommended_alternative_kind,
        ).filter((g) => g[0]?.plan)
      : [];
  const key = [pass, phase, plan?.plan_id, c.selectedKind].join("/");
  return (
    <div
      className={
        "theatre" + (paused ? " paused" : "") + (approved ? " illuminated" : "")
      }
    >
      <div
        className="village-art"
        role="img"
        aria-label={title + " · " + t("simulation")}
      >
        <img
          className="panorama"
          src="/winter/depot.webp"
          alt=""
          fetchPriority="high"
        />
        <div className="halo" />
        <div className={"haze" + (foggy ? " heavy" : "")} />
        <div className="snow far" />
        {approved && <div key={key} className="beam" />}
        {!plan && inbound > 0 && !planning && (
          <div className="inbound-truck" key={pass}>
            <img src="/winter/cargo.webp" alt="" />
            <i className="headlamp" />
            <span>
              {inbound} {t("shipments")}
            </span>
          </div>
        )}
        <Convoy key={key} trips={trips} u={u} />
        {foggy && <div className="low-fog" />}
        <div className="snow near" />
        {approved && (
          <div className="scene-spark">
            {Array.from({ length: 15 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: 5 + ((i * 37) % 89) + "%",
                  top: 10 + ((i * 13) % 58) + "%",
                  animationDelay: i * 0.11 + "s",
                }}
              />
            ))}
          </div>
        )}
      </div>
      {!opening && <div className="film-label">{title}</div>}
      {!c.reduceMotion && (
        <div className="film-buttons">
          {(!!trips.length || (!plan && inbound > 0)) && !planning && (
            <button disabled={paused} onClick={() => setPass((n) => n + 1)}>
              {t("again")}
            </button>
          )}
          <button
            aria-label={t(paused ? "play" : "pause")}
            onClick={() => setPaused(!paused)}
          >
            {paused ? "▶" : "Ⅱ"}
          </button>
        </div>
      )}
      {opening && (
        <div className="overture">
          <span className="kicker">{title}</span>
          <h2>
            {t("title")}
            <br />
            <em>{t("subtitle")}</em>
          </h2>
          <p>{t("introLine")}</p>
          <button
            className="primary-button start-mission"
            onClick={c.startMission}
            disabled={!c.apiOnline}
          >
            {t(c.apiOnline ? "startMission" : "waitingFor")}
            <Icon name="arrow" />
          </button>
          <button className="skip" onClick={c.startMission}>
            {t("skip")}
          </button>
        </div>
      )}
      {planning && (
        <div className="map-board">
          {t("ready")} → {t("vehicle")} → {t("arrival")}
          <i />
        </div>
      )}
      {!!trips.length && (
        <div className="manifest">
          <strong>
            {t("vehicleSummary", {
              n: Math.min(trips.length, 3),
              total: trips.length,
            })}
          </strong>
          {trips.slice(0, 3).map(({ d, cargo }) => (
            <span key={d.departure_id}>
              {d.vehicle_id} ·{" "}
              {u.date(d.depart_at, s ? snapshot(s).zone : undefined, true)} ·{" "}
              {cargo.length} {t("shipments")}
            </span>
          ))}
        </div>
      )}
      <Santa controller={c} />
      {s && phase === "Preview" && !planning && options.length > 1 && (
        <div className="quick-pick" role="group" aria-label={t("previewTitle")}>
          {options.map((g) => {
            const a = g[0]!;
            return (
              <button
                key={a.kind}
                disabled={!!c.busy}
                aria-pressed={g.some((x) => x.kind === c.selectedKind)}
                onClick={() => c.setSelectedKind(a.kind)}
              >
                {optionTitle(s, a.plan!, options, u)} ·{" "}
                {u.money(a.plan!.metrics.cash_cost_rupees)}
              </button>
            );
          })}
        </div>
      )}
      {s && (
        <div className="footage">
          <small>{t("simulation")}</small>
          {!planning && plan && (
            <a href={phase === "Preview" ? "#impact" : "#review"}>
              {t(
                phase === "Preview"
                  ? "openChoices"
                  : approved
                    ? "summary"
                    : "inspect",
              )}{" "}
              ↓
            </a>
          )}
        </div>
      )}
    </div>
  );
}
