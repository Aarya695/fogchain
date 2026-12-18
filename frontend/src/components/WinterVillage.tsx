import { useState, type CSSProperties } from "react";
import type { FogChainController } from "../useFogChain";
import { Santa } from "./Santa";
import { formatTime } from "../format";
import type { ScheduledDeparture } from "../api/types";

function Convoy({
  departures,
  timezone,
}: {
  departures: ScheduledDeparture[];
  timezone: string | undefined;
}) {
  const first = departures[0];
  if (!first) return null;
  // Compress the timetable into one illustrative pass. Earlier trips lead the convoy.
  const origin = Math.min(
    ...departures.map((d) =>
      Date.parse(d.original_departure_at ?? d.depart_at),
    ),
  );
  const shown = departures.slice(0, 3);
  const minutes = (d: ScheduledDeparture) =>
    (Date.parse(d.depart_at) - origin) / 60000;
  const scale = 4 / Math.max(120, ...departures.map(minutes));
  return (
    <>
      {shown.map((d, i) => {
        const wait = Math.max(0, minutes(d) * scale);
        const label =
          d.action === "hold"
            ? "Hold " + d.hold_duration_minutes + " min"
            : d.action === "spare"
              ? "Spare"
              : d.action === "leave"
                ? "Leave"
                : "Rollover";
        return (
          <div
            key={d.departure_id}
            className="scene-truck"
            data-action={d.action}
            style={
              {
                "--start": 7 + (shown.length - 1 - i) * 16 + "%",
                "--finish": 79 - i * 16 + "%",
                "--wait": wait + "s",
              } as CSSProperties
            }
          >
            <img src="/winter/cargo.webp" alt="" />
            <i className="headlamp" />
            <span>{label}</span>
          </div>
        );
      })}
      <div className="road-key">
        {departures.length === 1
          ? "1 departure"
          : shown.length + " of " + departures.length + " departures"}{" "}
        ·{" "}
        {shown
          .map((d) => formatTime(d.depart_at, timezone).split(", ").at(-1))
          .join(" / ")}{" "}
        · Illustrative
      </div>
    </>
  );
}
export function WinterVillage({
  controller: c,
}: {
  controller: FogChainController;
}) {
  const opening = !c.missionStarted && !c.session;
  const [paused, setPaused] = useState(false);
  const [pass, setPass] = useState(0);
  const { plan, phase } = c.recovery;
  const ids = new Set(plan?.selected_departure_ids);
  const departures = (c.scenario?.departures ?? [])
    .filter((d) => ids.has(d.departure_id))
    .sort((a, b) => Date.parse(a.depart_at) - Date.parse(b.depart_at));
  const foggy = !!c.session && c.estimatedDelay > 0;
  return (
    <div className={"theatre" + (paused ? " paused" : "")}>
      <div
        className="village-art"
        role="img"
        aria-label={
          "Illustrated winter depot. " +
          (plan
            ? phase +
              " schedule simulation. " +
              departures
                .map(
                  (d) =>
                    d.vehicle_id +
                    " " +
                    d.action +
                    " at " +
                    formatTime(
                      d.depart_at,
                      c.scenario?.warehouses[0]?.timezone,
                    ) +
                    (d.hold_duration_minutes
                      ? " after " + d.hold_duration_minutes + " minutes held"
                      : ""),
                )
                .join(". ")
            : "No plan simulated.")
        }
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
        <Convoy
          key={[pass, phase, plan?.plan_id].join("-")}
          departures={departures}
          timezone={c.scenario?.warehouses[0]?.timezone}
        />
        {foggy && <div className="low-fog" />}
        <div className="snow near" />
        {!!c.approvalReceipt && (
          <div className="scene-spark">
            {Array.from({ length: 18 }, (_, i) => (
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
      {!opening && (
        <div className="film-label">
          {plan
            ? phase + " · Schedule simulation"
            : c.session
              ? "Planning · Illustrative scene"
              : "North Pole · Parcel depot"}
        </div>
      )}
      {!c.reduceMotion && (
        <div className="film-buttons">
          {!!departures.length && (
            <button disabled={paused} onClick={() => setPass((n) => n + 1)}>
              Replay trips
            </button>
          )}
          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            aria-label={paused ? "Resume animation" : "Pause animation"}
          >
            {paused ? "Play" : "Pause"}
          </button>
        </div>
      )}
      {opening && (
        <div className="overture">
          <div className="gold-rule">North Pole Logistics</div>
          <h1>
            The Christmas
            <br />
            <em>Night Shift</em>
          </h1>
          <p>
            Fog has rolled into the valley. Take the dispatch desk and plan a
            way through.
          </p>
          <button
            type="button"
            className="primary-button start-mission"
            disabled={!c.apiOnline}
            onClick={c.startMission}
          >
            {c.apiOnline ? "Start Mission" : "Waiting for API"}{" "}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      )}
      <Santa controller={c} />
      {plan && (
        <a className="mobile-impact" href="#impact">
          {phase === "Preview" && c.recovery.isRecommended
            ? "Recommended" +
              (c.recovery.partial ? " (partial)" : "") +
              " · " +
              c.recovery.recommendation
            : phase + " · " + c.recovery.chosen}{" "}
          ↓
        </a>
      )}
    </div>
  );
}
