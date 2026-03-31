#!/usr/bin/env python3
"""
Preprocess NASA FIRMS fire hotspot data for the Myanmar Fire Dashboard.

Reads CSV files from MODIS and VIIRS sensors, filters to Myanmar and
neighboring countries, assigns state/region for Myanmar hotspots using
admin1.geojson (ray-casting point-in-polygon), and outputs optimized
JSON files for the web dashboard.

Requirements: Python 3.6+ (standard library only, no external packages)
"""

import csv
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

# ── Configuration ────────────────────────────────────────────────────────────

ROI_BOUNDS = {
    "lat_min": 5.0,
    "lat_max": 30.0,
    "lon_min": 86.0,
    "lon_max": 108.0,
}

MYANMAR_BOUNDS = {
    "lat_min": 9.4,
    "lat_max": 28.6,
    "lon_min": 91.8,
    "lon_max": 101.6,
}

# Approximate country bounding boxes (checked after Myanmar polygon test)
COUNTRY_BOXES = [
    ("Thailand", 5.5, 20.5, 97.3, 105.7),
    ("Laos", 13.9, 22.5, 100.1, 107.7),
    ("Cambodia", 10.0, 14.7, 102.3, 107.7),
    ("Vietnam", 8.4, 23.4, 102.1, 109.5),
    ("China", 21.0, 30.0, 97.5, 108.0),
    ("India", 6.0, 30.0, 86.0, 97.5),
    ("Bangladesh", 20.5, 26.6, 88.0, 92.7),
]

SENSOR_MAP = {
    "MODIS_C6_1": "MODIS",
    "SUOMI_VIIRS_C2": "VIIRS S-NPP",
    "J1_VIIRS_C2": "VIIRS NOAA-20",
    "J2_VIIRS_C2": "VIIRS NOAA-21",
}

TIME_PERIODS = ["24h", "48h", "7d"]


# ── Point-in-Polygon (Ray Casting) ──────────────────────────────────────────

def point_in_ring(lon, lat, ring):
    """Ray-casting algorithm for a single ring (list of [lon, lat] pairs)."""
    n = len(ring)
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > lat) != (yj > lat)) and \
           (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def point_in_polygon(lon, lat, coords):
    """Check if point is inside a GeoJSON Polygon (handles holes)."""
    if not point_in_ring(lon, lat, coords[0]):
        return False
    for hole in coords[1:]:
        if point_in_ring(lon, lat, hole):
            return False
    return True


def point_in_geometry(lon, lat, geometry):
    """Check if point is inside a GeoJSON Polygon or MultiPolygon."""
    if geometry["type"] == "Polygon":
        return point_in_polygon(lon, lat, geometry["coordinates"])
    elif geometry["type"] == "MultiPolygon":
        return any(
            point_in_polygon(lon, lat, poly) for poly in geometry["coordinates"]
        )
    return False


# ── Data Loading ─────────────────────────────────────────────────────────────

def load_admin_boundaries(geojson_path):
    """Load Myanmar admin1 boundaries and compute per-feature bounding boxes."""
    with open(geojson_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    boundaries = []
    for feature in data["features"]:
        props = feature["properties"]
        geom = feature["geometry"]

        # Gather all coordinates for bounding box computation
        all_coords = []
        if geom["type"] == "Polygon":
            all_coords = geom["coordinates"][0]
        elif geom["type"] == "MultiPolygon":
            for poly in geom["coordinates"]:
                all_coords.extend(poly[0])

        lons = [c[0] for c in all_coords]
        lats = [c[1] for c in all_coords]

        boundaries.append(
            {
                "name": props["ST"],
                "pcode": props["ST_PCODE"],
                "geometry": geom,
                "bbox": {
                    "lon_min": min(lons),
                    "lon_max": max(lons),
                    "lat_min": min(lats),
                    "lat_max": max(lats),
                },
            }
        )
    return boundaries


def find_myanmar_state(lon, lat, boundaries):
    """Return the Myanmar state/region name for a point, or None."""
    for b in boundaries:
        bb = b["bbox"]
        if lon < bb["lon_min"] or lon > bb["lon_max"]:
            continue
        if lat < bb["lat_min"] or lat > bb["lat_max"]:
            continue
        if point_in_geometry(lon, lat, b["geometry"]):
            return b["name"]
    return None


def assign_country(lon, lat):
    """Assign a rough country label based on bounding boxes."""
    for name, lat_min, lat_max, lon_min, lon_max in COUNTRY_BOXES:
        if lat_min <= lat <= lat_max and lon_min <= lon <= lon_max:
            return name
    return "Other"


# ── CSV Processing ───────────────────────────────────────────────────────────

def process_csv(filepath, sensor_name, boundaries):
    """Read one CSV, filter to ROI, assign country/state, return records."""
    records = []
    is_modis = "MODIS" in sensor_name

    with open(filepath, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            lat = float(row["latitude"])
            lon = float(row["longitude"])

            if not (
                ROI_BOUNDS["lat_min"] <= lat <= ROI_BOUNDS["lat_max"]
                and ROI_BOUNDS["lon_min"] <= lon <= ROI_BOUNDS["lon_max"]
            ):
                continue

            brightness = float(row["brightness"] if is_modis else row["bright_ti4"])
            try:
                frp = float(row["frp"])
            except (ValueError, KeyError):
                frp = 0.0
            confidence = row["confidence"]

            # Myanmar polygon check (fast bbox pre-filter)
            country = None
            state = None
            if (
                MYANMAR_BOUNDS["lat_min"] <= lat <= MYANMAR_BOUNDS["lat_max"]
                and MYANMAR_BOUNDS["lon_min"] <= lon <= MYANMAR_BOUNDS["lon_max"]
            ):
                state = find_myanmar_state(lon, lat, boundaries)
                if state:
                    country = "Myanmar"

            if country is None:
                country = assign_country(lon, lat)

            records.append(
                [
                    round(lat, 4),
                    round(lon, 4),
                    round(brightness, 1),
                    round(frp, 1),
                    confidence,
                    row["acq_date"],
                    row["acq_time"],
                    sensor_name,
                    row["daynight"],
                    country,
                    state or "",
                ]
            )
    return records


# ── Statistics ───────────────────────────────────────────────────────────────

COLUMNS = [
    "lat", "lon", "brightness", "frp", "confidence",
    "date", "time", "sensor", "daynight", "country", "state",
]
COL = {name: idx for idx, name in enumerate(COLUMNS)}


def compute_stats(records):
    """Compute summary statistics from column-oriented records."""
    by_sensor = defaultdict(int)
    by_country = defaultdict(int)
    by_state = defaultdict(int)
    by_date = defaultdict(int)
    by_date_sensor = defaultdict(lambda: defaultdict(int))
    by_date_country = defaultdict(lambda: defaultdict(int))
    myanmar_by_date = defaultdict(int)
    by_confidence = defaultdict(int)
    myanmar_total = 0
    frp_sum, frp_count = 0.0, 0
    brightness_sum, brightness_count = 0.0, 0

    for r in records:
        sensor = r[COL["sensor"]]
        country = r[COL["country"]]
        state = r[COL["state"]]
        date = r[COL["date"]]
        conf = r[COL["confidence"]]
        brightness = r[COL["brightness"]]
        frp = r[COL["frp"]]

        by_sensor[sensor] += 1
        by_country[country] += 1
        by_date[date] += 1
        by_date_sensor[date][sensor] += 1
        by_date_country[date][country] += 1
        by_confidence[conf] += 1

        if country == "Myanmar":
            myanmar_total += 1
            myanmar_by_date[date] += 1
            if state:
                by_state[state] += 1

        if brightness > 0:
            brightness_sum += brightness
            brightness_count += 1
        if frp > 0:
            frp_sum += frp
            frp_count += 1

    dates = sorted(by_date.keys())
    return {
        "total": len(records),
        "myanmar_total": myanmar_total,
        "by_sensor": dict(by_sensor),
        "by_country": dict(sorted(by_country.items(), key=lambda x: -x[1])),
        "by_state": dict(sorted(by_state.items(), key=lambda x: -x[1])),
        "by_date": {d: by_date[d] for d in dates},
        "by_date_sensor": {d: dict(by_date_sensor[d]) for d in dates},
        "by_date_country": {d: dict(by_date_country[d]) for d in dates},
        "myanmar_by_date": {d: myanmar_by_date.get(d, 0) for d in dates},
        "by_confidence": dict(by_confidence),
        "dates": dates,
        "sensors": list(SENSOR_MAP.values()),
        "brightness_avg": round(brightness_sum / max(brightness_count, 1), 1),
        "frp_avg": round(frp_sum / max(frp_count, 1), 1),
    }


# ── Output ───────────────────────────────────────────────────────────────────

def save_hotspots(records, filepath):
    """Save hotspot data in compact column-oriented JSON."""
    output = {"columns": COLUMNS, "count": len(records), "data": records}
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(output, f, separators=(",", ":"))
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"  → {filepath}  ({len(records):,} records, {size_mb:.1f} MB)")


def save_stats(stats, filepath):
    """Save pre-aggregated statistics as pretty-printed JSON."""
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)
    print(f"  → {filepath}")


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    base_dir = Path(__file__).resolve().parent.parent
    data_dir = base_dir / "data"
    data_dir.mkdir(exist_ok=True)

    geojson_path = base_dir / "admin1.geojson"
    print("Loading Myanmar admin1 boundaries …")
    boundaries = load_admin_boundaries(str(geojson_path))
    print(f"  {len(boundaries)} state/region polygons loaded\n")

    for period in TIME_PERIODS:
        print(f"═══ {period} ═══════════════════════════════════════════")
        all_records = []

        for prefix, sensor_name in SENSOR_MAP.items():
            filename = f"{prefix}_SouthEast_Asia_{period}.csv"
            filepath = base_dir / filename
            if not filepath.exists():
                print(f"  ⚠ {filename} not found – skipping")
                continue

            print(f"  Reading {filename} …", end=" ", flush=True)
            recs = process_csv(str(filepath), sensor_name, boundaries)
            print(f"{len(recs):,} hotspots")
            all_records.extend(recs)

        print(f"  Total: {len(all_records):,} hotspots in ROI")
        save_hotspots(all_records, str(data_dir / f"hotspots_{period}.json"))

        stats = compute_stats(all_records)
        save_stats(stats, str(data_dir / f"stats_{period}.json"))
        print()

    print("✓ Preprocessing complete.")


if __name__ == "__main__":
    main()
