from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Protocol
from urllib.error import URLError
from urllib.request import Request, urlopen
from urllib.parse import urlencode

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from fogchain.domain.models import DataProvenance, ProvenanceKind

OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_ATTRIBUTION = "Weather data by Open-Meteo.com"


class WeatherSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    provider: str
    location_label: str = Field(min_length=1, max_length=160)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    current_time: AwareDatetime
    retrieved_at: AwareDatetime
    visibility_m: float = Field(ge=0)
    weather_code: int = Field(ge=0, le=99)
    temperature_c: float
    relative_humidity_percent: float = Field(ge=0, le=100)
    availability: str
    stale: bool
    attribution: str
    provenance: DataProvenance


class WeatherProviderError(RuntimeError):
    pass


class JsonCache(Protocol):
    def get(self, key: str) -> dict | None: ...

    def put(self, key: str, value: dict) -> None: ...


class FileJsonCache:
    def __init__(self, directory: str | Path):
        self.directory = Path(directory)

    def get(self, key: str) -> dict | None:
        path = self._path(key)
        if not path.exists():
            return None
        with path.open("r", encoding="utf-8") as file:
            value = json.load(file)
        if not isinstance(value, dict):
            raise ValueError(f"weather cache record at {path} is not a JSON object")
        return value

    def put(self, key: str, value: dict) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        path = self._path(key)
        handle, temporary_name = tempfile.mkstemp(
            prefix=f".{path.name}.",
            suffix=".tmp",
            dir=self.directory,
        )
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as file:
                json.dump(value, file, sort_keys=True, separators=(",", ":"))
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary_name, path)
        finally:
            if os.path.exists(temporary_name):
                os.unlink(temporary_name)

    def _path(self, key: str) -> Path:
        safe_key = "".join(char for char in key if char.isalnum() or char in "-_.")
        if not safe_key:
            raise ValueError("weather cache key contains no safe characters")
        return self.directory / f"{safe_key}.json"


class OpenMeteoAdapter:
    """Fetch Open-Meteo current forecast context; it is not a road-speed model."""

    def __init__(
        self,
        cache: JsonCache | None = None,
        timeout_seconds: float = 5.0,
        max_cache_age_seconds: int = 3_600,
        fetcher: Callable[[str, float], dict] | None = None,
    ):
        if not 0 < timeout_seconds <= 20:
            raise ValueError("weather timeout must be greater than zero and at most 20 seconds")
        if max_cache_age_seconds < 0:
            raise ValueError("max cache age may not be negative")
        self.cache = cache
        self.timeout_seconds = timeout_seconds
        self.max_cache_age_seconds = max_cache_age_seconds
        self.fetcher = fetcher or _fetch_json

    def get_current(
        self,
        latitude: float,
        longitude: float,
        location_label: str,
    ) -> WeatherSnapshot:
        if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
            raise ValueError("latitude or longitude is outside valid geographic bounds")
        if not location_label.strip():
            raise ValueError("location label is required")
        parameters = {
            "latitude": f"{latitude:.6f}",
            "longitude": f"{longitude:.6f}",
            "current": "visibility,weather_code,temperature_2m,relative_humidity_2m",
            "timezone": "UTC",
        }
        source_url = f"{OPEN_METEO_ENDPOINT}?{urlencode(parameters)}"
        cache_key = f"open-meteo-{latitude:.4f}-{longitude:.4f}"
        try:
            payload = self.fetcher(source_url, self.timeout_seconds)
            fetched_at = datetime.now(timezone.utc)
            snapshot = _snapshot_from_payload(
                payload,
                location_label=location_label,
                source_url=source_url,
                fetched_at=fetched_at,
                retrieved_at=fetched_at,
                availability="live_forecast",
                stale=False,
            )
            if self.cache:
                self.cache.put(
                    cache_key,
                    {
                        "fetched_at": fetched_at.isoformat(),
                        "payload": payload,
                        "source_url": source_url,
                    },
                )
            return snapshot
        except (
            WeatherProviderError,
            URLError,
            TimeoutError,
            OSError,
            ValueError,
            KeyError,
            TypeError,
        ) as error:
            cached = self.cache.get(cache_key) if self.cache else None
            if cached is None:
                raise WeatherProviderError(f"Open-Meteo request failed: {error}") from error
            try:
                fetched_at = datetime.fromisoformat(cached["fetched_at"])
                if fetched_at.tzinfo is None:
                    raise ValueError("cached fetched_at timestamp is not timezone-aware")
                retrieved_at = datetime.now(timezone.utc)
                stale = (retrieved_at - fetched_at).total_seconds() > self.max_cache_age_seconds
                return _snapshot_from_payload(
                    cached["payload"],
                    location_label=location_label,
                    source_url=cached["source_url"],
                    fetched_at=fetched_at,
                    retrieved_at=retrieved_at,
                    availability="cached_forecast",
                    stale=stale,
                    quality_note=f"Live request failed; returning cached forecast: {error}",
                )
            except (KeyError, ValueError, TypeError) as cache_error:
                raise WeatherProviderError(
                    f"Open-Meteo request failed ({error}); cached record is invalid ({cache_error})"
                ) from cache_error


def _fetch_json(url: str, timeout_seconds: float) -> dict:
    request = Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "FogChain/0.1 weather-context",
        },
    )
    with urlopen(request, timeout=timeout_seconds) as response:
        if response.status != 200:
            raise WeatherProviderError(f"Open-Meteo returned HTTP {response.status}")
        payload = json.loads(response.read().decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("Open-Meteo returned a non-object JSON response")
    return payload


def _snapshot_from_payload(
    payload: dict,
    location_label: str,
    source_url: str,
    fetched_at: datetime,
    retrieved_at: datetime,
    availability: str,
    stale: bool,
    quality_note: str | None = None,
) -> WeatherSnapshot:
    current = payload["current"]
    units = payload["current_units"]
    required_units = {
        "visibility": "m",
        "weather_code": "wmo code",
        "temperature_2m": "°C",
        "relative_humidity_2m": "%",
    }
    for field, expected_unit in required_units.items():
        if units.get(field) != expected_unit:
            raise ValueError(
                f"Open-Meteo unit mismatch for {field}: expected {expected_unit!r}, "
                f"received {units.get(field)!r}"
            )
    current_time = datetime.fromisoformat(current["time"])
    if current_time.tzinfo is None:
        offset = int(payload["utc_offset_seconds"])
        current_time = (current_time - timedelta(seconds=offset)).replace(tzinfo=timezone.utc)
    else:
        current_time = current_time.astimezone(timezone.utc)
    notes = [
        "Open-Meteo current field is forecast/model context, not a road observation.",
        "Airport or point visibility does not determine highway visibility or truck speed.",
    ]
    if quality_note:
        notes.append(quality_note)
    provenance = DataProvenance(
        kind=ProvenanceKind.FORECAST,
        source=OPEN_METEO_ATTRIBUTION,
        source_url=source_url,
        fetched_at=fetched_at,
        valid_for=current_time,
        quality_notes=tuple(notes),
    )
    return WeatherSnapshot(
        provider="Open-Meteo Forecast API",
        location_label=location_label,
        latitude=payload["latitude"],
        longitude=payload["longitude"],
        current_time=current_time,
        retrieved_at=retrieved_at,
        visibility_m=float(current["visibility"]),
        weather_code=int(current["weather_code"]),
        temperature_c=float(current["temperature_2m"]),
        relative_humidity_percent=float(current["relative_humidity_2m"]),
        availability=availability,
        stale=stale,
        attribution=OPEN_METEO_ATTRIBUTION,
        provenance=provenance,
    )
