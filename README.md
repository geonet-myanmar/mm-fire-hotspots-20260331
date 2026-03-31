# 🔥 Myanmar Active Fire Hotspot Dashboard

An interactive web dashboard for exploring NASA FIRMS active fire hotspot data in Myanmar and Southeast Asia. Built as a static web application suitable for deployment on **GitHub Pages**.

![Dashboard](https://img.shields.io/badge/Status-Active-brightgreen) ![License](https://img.shields.io/badge/License-MIT-blue)

---

## Overview

This dashboard visualizes near-real-time fire hotspot detections from four NASA satellite sensors across Myanmar and its neighboring countries (Thailand, Laos, China, India, Bangladesh, Vietnam, Cambodia). It provides:

- **Interactive map** with fire hotspot locations and Myanmar administrative boundaries
- **Charts and analytics** showing temporal trends, spatial distributions, and sensor comparisons
- **Myanmar-focused analysis** with state/region-level breakdowns
- **Filtering controls** for sensor, date range, and day/night observations

## Data Sources

| Source | Sensor | Resolution | Satellite(s) |
|--------|--------|-----------|---------------|
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) | MODIS | 1 km | Terra / Aqua |
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) | VIIRS | 375 m | Suomi NPP |
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) | VIIRS | 375 m | NOAA-20 |
| [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) | VIIRS | 375 m | NOAA-21 |

**Boundary data:** Myanmar admin level-1 (state/region) boundaries from `admin1.geojson` (15 states/regions sourced from MIMU).

### CSV File Naming Convention

```
{SENSOR}_SouthEast_Asia_{PERIOD}.csv
```

- **Sensors:** `MODIS_C6_1`, `SUOMI_VIIRS_C2`, `J1_VIIRS_C2`, `J2_VIIRS_C2`
- **Periods:** `24h`, `48h`, `7d`

## Project Structure

```
├── index.html                  # Main dashboard page
├── css/
│   └── dashboard.css           # Styles (dark theme)
├── js/
│   └── dashboard.js            # Dashboard application logic
├── data/                       # Preprocessed data (generated)
│   ├── hotspots_24h.json       # 24-hour hotspot data
│   ├── hotspots_48h.json       # 48-hour hotspot data
│   ├── hotspots_7d.json        # 7-day hotspot data
│   ├── stats_24h.json          # Pre-aggregated stats (24h)
│   ├── stats_48h.json          # Pre-aggregated stats (48h)
│   └── stats_7d.json           # Pre-aggregated stats (7d)
├── scripts/
│   └── preprocess.py           # Data preprocessing script
├── admin1.geojson              # Myanmar state/region boundaries
├── *.csv                       # Raw NASA FIRMS CSV files
└── README.md                   # This file
```

## Preprocessing

The Python script `scripts/preprocess.py` transforms the raw CSV data into optimized JSON files for the web dashboard. It:

1. **Reads** all 12 CSV files (4 sensors × 3 time periods)
2. **Filters** to the region of interest (lat 5°–30°N, lon 86°–108°E)
3. **Assigns country** using approximate bounding boxes
4. **Assigns Myanmar state/region** using ray-casting point-in-polygon against `admin1.geojson`
5. **Outputs** compact column-oriented JSON files for map rendering
6. **Computes** pre-aggregated statistics for chart rendering

### Running the preprocessor

```bash
# Requires Python 3.6+ (standard library only, no external packages)
python scripts/preprocess.py
```

This generates the `data/` directory with 6 JSON files. The script has **no external dependencies** — it uses only the Python standard library.

## Running Locally

### Option 1: Python HTTP server

```bash
cd /path/to/this/project
python -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) in your browser.

### Option 2: VS Code Live Server

Install the **Live Server** extension in VS Code, then right-click `index.html` → "Open with Live Server".

### Option 3: Node.js

```bash
npx serve .
```

> **Note:** The dashboard must be served over HTTP (not opened as a local file) because it uses `fetch()` to load JSON data files.

## Deploying on GitHub Pages

1. **Push** this repository to GitHub.

2. Go to **Settings → Pages** in your repository.

3. Under **Source**, select the branch (e.g., `main`) and folder (`/ (root)`).

4. Click **Save**. Your dashboard will be available at:
   ```
   https://<username>.github.io/<repo-name>/
   ```

### Keeping data fresh

To update the dashboard with new FIRMS data:

1. Download fresh CSV files from [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/download/)
2. Replace the CSV files in the project root
3. Re-run `python scripts/preprocess.py`
4. Commit and push

## Dashboard Features

### Interactive Map (Leaflet)
- Fire hotspot markers color-coded by sensor
- Myanmar state/region boundary overlay with hover highlighting
- Three base map options: Dark, Light, Satellite
- Zoom/pan with mouse or touch
- Click any hotspot for detailed attributes (brightness, FRP, confidence, etc.)

### Filtering Controls
- **Sensor toggles** — show/hide individual sensor layers
- **Date range** — filter to specific dates within the loaded period
- **Day/Night** — toggle daytime vs. nighttime observations
- **Time period** — switch between 24h, 48h, and 7d datasets

### Charts & Analytics
| Chart | Description |
|-------|-------------|
| **Hotspots by Sensor** | Doughnut chart showing distribution across sensors |
| **Myanmar vs Neighbors** | Horizontal bar comparing country-level hotspot counts |
| **Confidence Distribution** | Bar chart of low / nominal / high confidence levels |
| **Hotspot Trends Over Time** | Line chart with total, Myanmar, and per-sensor trends |
| **Myanmar by State/Region** | Horizontal bar ranking all 15 states/regions |
| **Average FRP by Sensor** | Bar chart comparing fire radiative power across sensors |

## Dependencies

All external libraries are loaded via CDN — **no build step required**.

| Library | Version | Purpose |
|---------|---------|---------|
| [Leaflet](https://leafletjs.com/) | 1.9.4 | Interactive map |
| [Chart.js](https://www.chartjs.org/) | 4.4.7 | Charts and visualizations |
| [Inter font](https://fonts.google.com/specimen/Inter) | — | Typography |
| [CARTO basemaps](https://carto.com/basemaps/) | — | Map tile layers |

## Technical Notes

- **No server-side backend** — fully static, client-side application
- **Canvas rendering** for map markers (handles 50K+ points efficiently)
- **Column-oriented JSON** format minimizes data file size
- **Responsive design** adapts to desktop, tablet, and mobile screens
- The 7-day dataset (~31 MB) shows a confirmation prompt before loading
- MODIS numeric confidence values are bucketed into low/nominal/high for consistency with VIIRS categorical confidence

## License

This project is provided for educational and humanitarian purposes. NASA FIRMS data is freely available under NASA's open data policy.
