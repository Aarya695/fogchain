import { SensitivityPanel } from "./SensitivityPanel";
import { formatTime } from "../format";
import type { FogChainController } from "../useFogChain";

export function Insights({ controller }: { controller: FogChainController }) {
  const {
    session,
    sensitivity,
    weather,
    weatherLocation,
    setWeatherLocation,
    weatherDisclosure,
    setWeatherDisclosure,
    busy,
    scenario,
    loadSensitivity,
    fetchWeather,
  } = controller;
  if (!session || !scenario) return null;
  return (
    <>
      <div id="context" className="lower-grid">
        <SensitivityPanel
          result={sensitivity}
          expectedVersion={session.state_version}
          loading={busy === "sensitivity"}
          disabled={busy !== null}
          onRefresh={() => void loadSensitivity(session.session_id)}
        />
        <section
          className="panel weather-panel"
          aria-labelledby="weather-heading"
        >
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CONTEXT ONLY</p>
              <h2 id="weather-heading">Weather provenance</h2>
            </div>
            <span className="quiet-tag">Not a road-speed model</span>
          </div>
          <p className="micro-copy">
            Weather is separate contextual evidence. It does not alter the
            estimated delay or imply highway conditions.
          </p>
          <button
            className="quiet-button weather-disclosure"
            type="button"
            aria-expanded={weatherDisclosure}
            onClick={() => setWeatherDisclosure((open) => !open)}
          >
            {weatherDisclosure
              ? "Hide location inputs"
              : "Fetch a weather forecast"}
          </button>
          {weatherDisclosure && (
            <form className="weather-form" onSubmit={fetchWeather}>
              <label className="field-label" htmlFor="weather-label">
                Location label
                <input
                  id="weather-label"
                  required
                  value={weatherLocation.label}
                  disabled={busy !== null}
                  onChange={(event) =>
                    setWeatherLocation((current) => ({
                      ...current,
                      label: event.target.value,
                    }))
                  }
                  placeholder="Operator-provided location"
                  maxLength={160}
                />
              </label>
              <div className="field-pair">
                <label className="field-label" htmlFor="weather-latitude">
                  Latitude
                  <input
                    id="weather-latitude"
                    required
                    type="number"
                    step="any"
                    min="-90"
                    max="90"
                    value={weatherLocation.latitude}
                    disabled={busy !== null}
                    onChange={(event) =>
                      setWeatherLocation((current) => ({
                        ...current,
                        latitude: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="field-label" htmlFor="weather-longitude">
                  Longitude
                  <input
                    id="weather-longitude"
                    required
                    type="number"
                    step="any"
                    min="-180"
                    max="180"
                    value={weatherLocation.longitude}
                    disabled={busy !== null}
                    onChange={(event) =>
                      setWeatherLocation((current) => ({
                        ...current,
                        longitude: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>
              <button
                className="secondary-button"
                type="submit"
                disabled={busy !== null}
              >
                {busy === "weather" ? "Fetching context…" : "Fetch from API"}
              </button>
            </form>
          )}
          {weather && (
            <div className="weather-result">
              <div className="weather-result-top">
                <strong>{weather.location_label}</strong>
                <span>
                  {weather.stale ? "Cached / stale" : weather.availability}
                </span>
              </div>
              <div className="weather-facts">
                <span>
                  <strong>{(weather.visibility_m / 1000).toFixed(1)} km</strong>
                  Visibility
                </span>
                <span>
                  <strong>{weather.temperature_c.toFixed(1)}°C</strong>
                  Air temperature
                </span>
                <span>
                  <strong>{weather.relative_humidity_percent}%</strong>
                  Relative humidity
                </span>
              </div>
              <p>{weather.attribution}</p>
              <p>
                {weather.provenance.kind} · {weather.provenance.source} · valid{" "}
                {formatTime(weather.current_time)} · fetched{" "}
                {formatTime(weather.provenance.fetched_at!)} · retrieved{" "}
                {formatTime(weather.retrieved_at)}
              </p>
              {weather.provenance.source_url && (
                <a
                  href={weather.provenance.source_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  View weather source
                </a>
              )}
            </div>
          )}
          {!weather && (
            <div className="weather-empty">
              <span className="weather-orbit" aria-hidden="true" />
              <p>
                No location was inferred from the synthetic scenario. Enter
                coordinates to request attributed forecast context.
              </p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
