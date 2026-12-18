import type { CSSProperties } from "react";
import { at, type WorldProps, type Parked } from "../world/useWorld";
import { Santa } from "./Santa";

function Parcels() {
  return (
    <svg viewBox="0 0 140 100" aria-hidden="true">
      <defs>
        <g id="parcel">
          <path d="M0 20L35 6L65 23V55L30 71L0 52Z" fill="currentColor" />
          <path d="M0 20L35 6L65 23L30 39Z" fill="#fff4c055" />
          <path d="M0 20L30 39V71L0 52Z" fill="#43142655" />
          <path
            d="M14 61V29L49 14M46 63V31L17 13"
            fill="none"
            stroke="#ffdd83"
            strokeWidth="6"
          />
          <path
            d="M31 23Q3-1 26 4L33 18Q52-5 54 8Q57 16 31 23"
            fill="#ffc94d"
            stroke="#ffe6ac"
            strokeWidth="3"
          />
        </g>
      </defs>
      <use href="#parcel" x="4" y="12" color="#ed3546" />
      <use href="#parcel" x="69" y="8" color="#198b8f" />
      <use href="#parcel" x="39" y="28" color="#bc2143" />
      <use
        href="#parcel"
        transform="translate(46 0) scale(.76)"
        color="#3d7ac7"
      />
    </svg>
  );
}
function Van({
  truck: a,
  controller: c,
  world: w,
}: WorldProps & { truck: Parked }) {
  const { t } = c.ui,
    { v, trip, selected, spare, home } = a;
  const d = trip?.d;
  const rolling = w.approved && !!d;
  const title = spare ? t("spareLabel") : t("mainTruck");
  const name =
    d?.action === "hold"
      ? t("bayWait", { n: d.hold_duration_minutes })
      : d
        ? t(
            d.action === "leave"
              ? "leaveLabel"
              : d.action === "spare"
                ? "spareLabel"
                : "rollover",
          )
        : title;
  return (
    <button
      type="button"
      onClick={() => w.select(v.vehicle_id)}
      aria-pressed={w.focus === v.vehicle_id}
      aria-label={
        title +
        " · " +
        v.vehicle_id +
        (d
          ? " · " + name + " · " + trip!.cargo.length + " " + t("shipments")
          : "")
      }
      className={
        "truck spot" +
        (d ? " scene-truck" : "") +
        (spare ? " spare-truck" : "") +
        (rolling ? " travelling" : "")
      }
      data-id={v.vehicle_id}
      data-departure={d?.departure_id}
      data-action={d?.action}
      style={
        {
          ...at(home),
          "--wait": a.wait + "s",
          "--lane": selected * 4 + "%",
          "--tx": 91 - 7 * selected + "%",
          "--ty": 48 + 8 * selected + "%",
        } as CSSProperties
      }
    >
      <i className="tyres" />
      <i className="lorry" />
      <i className="headlights" />
      <span className="marker">{name}</span>
    </button>
  );
}
export function WinterVillage({ controller: c, world: w }: WorldProps) {
  const { t } = c.ui,
    s = c.scenario;
  return (
    <div
      className={
        "village-art" +
        (w.paused ? " paused" : "") +
        (w.approved ? " illuminated" : "") +
        (w.trucks.length > 3 ? " crowded" : "")
      }
      aria-label={t("yard")}
      role="group"
    >
      <img
        src="/winter/yard.webp"
        alt=""
        className="terrain"
        fetchPriority="high"
      />
      <div className="lanterns" />
      <div className="snow far" />
      {s && (
        <>
          <button
            className="spot building"
            onClick={() => w.select("hub")}
            aria-label={t("warehouse")}
            aria-pressed={w.focus === "hub"}
          >
            <span className="marker">{t("hubShort")}</span>
          </button>
          {!!w.disruption?.ready && (
            <button
              className="spot crates"
              aria-label={t("parcels") + " · " + w.disruption.ready}
              aria-pressed={w.focus === "cargo"}
              onClick={() => w.select("cargo")}
            >
              <Parcels />
              <span className="marker">
                {w.disruption.ready} · {t("ready")}
              </span>
            </button>
          )}
          {!!w.disruption?.inbound && (
            <>
              <button
                className="spot truck inbound-truck"
                onClick={() => w.select("inbound")}
                aria-pressed={w.focus === "inbound"}
                aria-label={
                  t("inbound") + " · " + s.disruption.affected_trip_id
                }
              >
                <i className="tyres" />
                <i className="lorry" />
                <i className="headlights" />
                <span className="marker">
                  {t("inShort")} · {c.ui.duration(c.estimatedDelay)}
                </span>
              </button>
              {c.estimatedDelay > 0 && (
                <div className="fog">
                  <i />
                  <i />
                </div>
              )}
            </>
          )}
          <span className="exit-pin">{t("exitGate")} ↗</span>
          {w.approved && w.trucks.some((a) => a.trip) && (
            <svg
              className="tracks"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {w.trucks
                .filter((a) => a.trip)
                .map(({ home, v }) => (
                  <path
                    key={v.vehicle_id}
                    d={
                      "M" +
                      home.x +
                      " " +
                      home.y +
                      " L 64 66 Q 68 78 72 72 L 93 47"
                    }
                  />
                ))}
            </svg>
          )}
          {w.trucks.map((a) => (
            <Van
              key={a.v.vehicle_id + (w.approved ? "-" + w.pass : "")}
              truck={a}
              controller={c}
              world={w}
            />
          ))}
        </>
      )}
      <Santa controller={c} world={w} />
      {w.approved && (
        <div className="scene-spark" key={w.pass}>
          {Array.from({ length: 21 }, (_, i) => (
            <i
              key={i}
              style={{
                left: 10 + ((i * 43) % 80) + "%",
                top: 15 + ((i * 13) % 68) + "%",
                animationDelay: i * 0.08 + "s",
              }}
            />
          ))}
        </div>
      )}
      <div className="snow near" />
    </div>
  );
}
