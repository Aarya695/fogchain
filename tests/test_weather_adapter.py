from datetime import datetime, timezone

import pytest

from fogchain.weather.open_meteo import (
    FileJsonCache,
    OpenMeteoAdapter,
    WeatherProviderError,
)

_PAYLOAD = {
    "latitude": 28.576448,
    "longitude": 77.08428,
    "utc_offset_seconds": 0,
    "current_units": {
        "time": "iso8601",
        "interval": "seconds",
        "visibility": "m",
        "weather_code": "wmo code",
        "temperature_2m": "°C",
        "relative_humidity_2m": "%",
    },
    "current": {
        "time": "2026-12-17T11:15",
        "interval": 900,
        "visibility": 7_480,
        "weather_code": 2,
        "temperature_2m": 17.3,
        "relative_humidity_2m": 58,
    },
}


def test_open_meteo_response_keeps_units_and_forecast_provenance() -> None:
    adapter = OpenMeteoAdapter(fetcher=lambda url, timeout: _PAYLOAD)

    snapshot = adapter.get_current(28.5562, 77.1, "Delhi Airport area")

    assert snapshot.provider == "Open-Meteo Forecast API"
    assert snapshot.visibility_m == 7_480
    assert snapshot.weather_code == 2
    assert snapshot.provenance.kind.value == "forecast"
    assert snapshot.provenance.source_url.startswith("https://api.open-meteo.com/")
    assert snapshot.provenance.valid_for == datetime(2026, 12, 17, 11, 15, tzinfo=timezone.utc)
    assert "does not determine highway" in snapshot.provenance.quality_notes[1]


def test_weather_request_uses_cached_forecast_and_marks_its_age(tmp_path) -> None:
    cache = FileJsonCache(tmp_path)
    OpenMeteoAdapter(cache=cache, fetcher=lambda url, timeout: _PAYLOAD).get_current(
        28.5562, 77.1, "Delhi Airport area"
    )

    def offline(url, timeout):
        raise TimeoutError("network unavailable in test")

    cached = OpenMeteoAdapter(
        cache=cache,
        max_cache_age_seconds=0,
        fetcher=offline,
    ).get_current(28.5562, 77.1, "Delhi Airport area")

    assert cached.availability == "cached_forecast"
    assert cached.stale is True
    assert "Live request failed" in cached.provenance.quality_notes[-1]


def test_weather_failure_without_cache_is_explicit() -> None:
    def offline(url, timeout):
        raise TimeoutError("network unavailable")

    adapter = OpenMeteoAdapter(fetcher=offline)

    with pytest.raises(WeatherProviderError, match="network unavailable"):
        adapter.get_current(28.5562, 77.1, "Delhi Airport area")


def test_weather_payload_with_unexpected_units_is_rejected() -> None:
    payload = {
        **_PAYLOAD,
        "current_units": {**_PAYLOAD["current_units"], "visibility": "km"},
    }

    with pytest.raises(WeatherProviderError, match="unit mismatch"):
        OpenMeteoAdapter(fetcher=lambda url, timeout: payload).get_current(
            28.5562, 77.1, "Delhi Airport area"
        )
