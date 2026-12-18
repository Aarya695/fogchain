import { SensitivityPanel } from "./SensitivityPanel";
import type { Props } from "./UI";
export function Insights({ controller: c }: Props) {
  const { ui: u, weather: w, weatherLocation: loc } = c,
    { t } = u;
  return (
    <section id="context" className="evidence">
      <SensitivityPanel controller={c} />
      <div className="sheet">
        <button
          type="button"
          className="weather-disclosure"
          aria-expanded={c.weatherDisclosure}
          onClick={() => c.setWeatherDisclosure(!c.weatherDisclosure)}
        >
          {t("weather")} {c.weatherDisclosure ? "−" : "+"}
        </button>
        {c.weatherDisclosure && (
          <>
            <p>{t("weatherInfo")}</p>
            <form className="weather-form" onSubmit={c.fetchWeather}>
              {(["label", "latitude", "longitude"] as const).map((k) => (
                <label key={k}>
                  {t(k === "label" ? "location" : k)}
                  <input
                    id={"weather-" + k}
                    type={k === "label" ? "text" : "number"}
                    min={k === "latitude" ? -90 : -180}
                    max={k === "latitude" ? 90 : 180}
                    step="any"
                    required
                    disabled={!!c.busy}
                    value={loc[k]}
                    onChange={(e) =>
                      c.setWeatherLocation({ ...loc, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
              <button disabled={!!c.busy}>
                {t(c.busy === "weather" ? "loading" : "forecast")}
              </button>
            </form>
            {w && (
              <article>
                <h3>
                  {w.location_label} · {w.latitude}, {w.longitude}
                </h3>
                <p>
                  {t(
                    w.stale
                      ? "old"
                      : w.availability === "cached_forecast"
                        ? "cached"
                        : "fresh",
                  )}{" "}
                  · {t("visibility")} {w.visibility_m} m · {t("temperature")}{" "}
                  {w.temperature_c} °C · {t("humidity")}{" "}
                  {w.relative_humidity_percent}% · WMO {w.weather_code}
                </p>
                <p>
                  {t("valid")} {u.date(w.current_time)} · {t("retrieved")}{" "}
                  {u.date(w.retrieved_at)} · IST
                </p>
                <a
                  href={w.provenance.source_url ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {w.provider} · {w.attribution}
                </a>
              </article>
            )}
          </>
        )}
      </div>
    </section>
  );
}
