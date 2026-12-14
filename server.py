#!/usr/bin/env python3
"""Local Python server and OpenStreetMap API proxy for Ilo GPS."""

from __future__ import annotations

import json
import math
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8000
USER_AGENT = "IloGPS/1.0 (local map application)"

# Covers the urban area of Ilo and its immediate surroundings.
SOUTH, WEST, NORTH, EAST = -17.80, -71.50, -17.50, -71.19
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
OSM_CACHE_SECONDS = 6 * 60 * 60
_places_cache: tuple[float, list[dict]] | None = None
_places_lock = threading.Lock()


class APIError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def fetch_json(url: str, *, data: bytes | None = None, timeout: int = 45) -> dict | list:
    request = Request(
        url,
        data=data,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            **({"Content-Type": "application/x-www-form-urlencoded"} if data else {}),
        },
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read())
    except HTTPError as error:
        raise APIError(f"El servicio de mapas respondió con el estado {error.code}.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise APIError("No se pudo conectar con el servicio de mapas. Inténtalo nuevamente.") from error


def get_places() -> list[dict]:
    global _places_cache
    now = time.monotonic()
    if _places_cache and now - _places_cache[0] < OSM_CACHE_SECONDS:
        return _places_cache[1]

    with _places_lock:
        now = time.monotonic()
        if _places_cache and now - _places_cache[0] < OSM_CACHE_SECONDS:
            return _places_cache[1]

        bbox = f"({SOUTH},{WEST},{NORTH},{EAST})"
        query = f"""[out:json][timeout:35];
(
  nwr["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub)$"]{bbox};
  nwr["leisure"~"^(park|garden|playground|nature_reserve)$"]{bbox};
  nwr["tourism"~"^(attraction|museum|viewpoint|artwork|gallery|zoo|aquarium)$"]{bbox};
  nwr["historic"]{bbox};
);
out center tags;
"""
        result = fetch_json(OVERPASS_URL, data=urlencode({"data": query}).encode(), timeout=60)
        places = []
        for element in result.get("elements", []):
            tags = element.get("tags", {})
            center = element.get("center", {})
            lat = element.get("lat", center.get("lat"))
            lon = element.get("lon", center.get("lon"))
            if lat is None or lon is None:
                continue

            if tags.get("amenity") in {"restaurant", "cafe", "fast_food", "food_court", "bar", "pub"}:
                category = "restaurants"
                kind = tags.get("amenity", "restaurante")
            elif tags.get("leisure") in {"park", "garden", "playground", "nature_reserve"}:
                category = "green"
                kind = tags.get("leisure", "área verde")
            elif tags.get("tourism") or tags.get("historic"):
                category = "tourism"
                kind = tags.get("tourism") or tags.get("historic") or "atracción"
            else:
                continue

            address = " ".join(
                filter(None, [tags.get("addr:street"), tags.get("addr:housenumber")])
            )
            places.append(
                {
                    "id": f'{element.get("type", "node")}/{element.get("id", "")}',
                    "name": tags.get("name") or kind.replace("_", " ").capitalize(),
                    "category": category,
                    "kind": kind.replace("_", " "),
                    "lat": float(lat),
                    "lon": float(lon),
                    "address": address,
                }
            )

        _places_cache = (time.monotonic(), places)
        return places


class IloGPSHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format: str, *args) -> None:
        print(f"[Ilo GPS] {self.address_string()} - {format % args}")

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        try:
            if parsed.path == "/api/places":
                self.send_json({"places": get_places()})
            elif parsed.path == "/api/search":
                self.search(parsed.query)
            elif parsed.path == "/api/route":
                self.route(parsed.query)
            elif parsed.path.startswith("/api/"):
                self.send_json({"error": "Ruta de API no encontrada."}, 404)
            else:
                super().do_GET()
        except APIError as error:
            self.send_json({"error": str(error)}, error.status)
        except (ValueError, KeyError) as error:
            self.send_json({"error": "La solicitud contiene parámetros inválidos."}, 400)

    def search(self, query_string: str) -> None:
        params = parse_qs(query_string)
        query = params.get("q", [""])[0].strip()
        if not query:
            raise APIError("Escribe el nombre de un lugar o una dirección.", 400)
        search_params = urlencode(
            {
                "q": f"{query}, Ilo, Moquegua, Peru",
                "format": "jsonv2",
                "limit": 5,
                "viewbox": f"{WEST},{NORTH},{EAST},{SOUTH}",
                "bounded": 1,
                "addressdetails": 1,
            }
        )
        results = fetch_json(
            f"https://nominatim.openstreetmap.org/search?{search_params}", timeout=20
        )
        self.send_json(
            {
                "places": [
                    {
                        "display_name": place.get("display_name", ""),
                        "lat": float(place["lat"]),
                        "lon": float(place["lon"]),
                    }
                    for place in results
                ]
            }
        )

    def route(self, query_string: str) -> None:
        params = parse_qs(query_string)
        origin = self.parse_coordinate(params.get("origin", [""])[0])
        destination = self.parse_coordinate(params.get("destination", [""])[0])
        coordinates = f"{origin[0]},{origin[1]};{destination[0]},{destination[1]}"
        route_params = urlencode({"overview": "full", "geometries": "geojson", "steps": "true"})
        result = fetch_json(
            f"https://router.project-osrm.org/route/v1/driving/{coordinates}?{route_params}",
            timeout=30,
        )
        self.send_json(result)

    @staticmethod
    def parse_coordinate(value: str) -> tuple[float, float]:
        try:
            lon_text, lat_text = value.split(",", maxsplit=1)
            lon, lat = float(lon_text), float(lat_text)
        except (ValueError, AttributeError) as error:
            raise ValueError("Invalid coordinate") from error
        if not math.isfinite(lon) or not math.isfinite(lat):
            raise ValueError("Coordinates must be finite")
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError("Coordinates are out of range")
        return lon, lat

    def send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), IloGPSHandler)
    print(f"Ilo GPS listo en http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nCerrando Ilo GPS…")
    finally:
        server.server_close()
