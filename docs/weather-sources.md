# Weather sources and observed integration evidence

## Open-Meteo Forecast API

- Provider: [Open-Meteo](https://open-meteo.com/); attribution returned with snapshots is **Weather data by Open-Meteo.com**.
- Endpoint: `https://api.open-meteo.com/v1/forecast`
- Fields requested: current visibility (metres), WMO weather code, temperature (°C), and relative humidity (%).
- The adapter records the requested URL, the returned grid coordinates, the forecast valid time, retrieval time, units, cache/live status, and quality notes.
- The `current` values from this forecast endpoint are model/forecast context, not a METAR observation. Do not equate airport/point visibility with highway visibility or infer a truck's speed from it.
- If the request fails and a valid cached response exists, it is returned as `cached_forecast` and marked stale based on configured cache age. If neither source is available, the adapter raises an explicit provider error.

### Live response verified during implementation

On 2026-12-17 at 11:32:46 UTC, the adapter successfully fetched a response for the caller-supplied query point 28.5562, 77.1000 (labelled “Delhi Airport area”). Open-Meteo returned grid coordinates 28.576448, 77.08428 and a current forecast valid at 2026-12-17 11:30 UTC:

| Field | Returned value | Unit |
|---|---:|---|
| Visibility | 7,480 | m |
| WMO weather code | 2 | WMO code |
| Temperature | 16.7 | °C |
| Relative humidity | 61 | % |

This is a time-stamped integration check, not a historical archive, highway observation, or logistics performance result. The query point is not embedded as a warehouse coordinate; a production/demo scenario must supply and document the intended coordinates.

## IEM METAR archive

The Iowa Environmental Mesonet ASOS request endpoint was probed with station `VIDP`, but the first request returned HTTP 422, `Invalid times provided`. That probe did not establish whether the station/date is available: the request interval needs correction and coverage must be verified before an IEM snapshot is used. IEM is not currently wired into the runtime adapter; Open-Meteo is the implemented source.

## Sources

- [Open-Meteo Forecast API documentation](https://open-meteo.com/en/docs)
- [Open-Meteo terms](https://open-meteo.com/en/terms)
- [IEM ASOS request service](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py)
