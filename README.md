# Forest-Explorer v2.0

[![Live Demo](https://img.shields.io/badge/Live%20App-adcezar.github.io%2FForest--Explorer-059669)](https://adcezar.github.io/Forest-Explorer/)
[![Architecture](https://img.shields.io/badge/Stack-Zero--Build%20ES%20Modules%20%2B%20Leaflet-2563EB)](#architecture)
[![Satellite Feed](https://img.shields.io/badge/Data-Hansen%20UMD%20v1.13%20(2001--2025)-E5A93C)](#live-open-data-apis)
[![License: MIT](https://img.shields.io/badge/License-MIT-71717A.svg)](LICENSE)

A zero-backend geospatial intelligence web platform for monitoring **Carpathian tree cover loss (2001–2025)** and **alpine soil-erosion vulnerability**. Originally created around a course proxy API that later went offline, **v2.0** re-engineers the entire stack onto live, keyless, `CORS=*` satellite raster decoding, DEM slope computation, and multi-source environmental feeds running directly in the browser.

**Live Application:** https://adcezar.github.io/Forest-Explorer/

<p align="center">
  <a href="https://adcezar.github.io/Forest-Explorer/">
    <img src="docs/assets/forest_explorer_dashboard.png" alt="Forest-Explorer v2.0 Dashboard — Live Hansen UMD v1.13 30m Satellite Overlay over Maramures" width="900" />
  </a>
</p>

<p align="center">
  <img src="docs/assets/forest_explorer_analytics.png" alt="Annual Tree Cover Loss Chart, Elevation Distribution Donut, and Terrain Erosion Risk Table" width="900" />
</p>

## Key Capabilities

- **Client-Side 30m Satellite Raster Decoding (`docs/src/api/gfwTiles.js`)**: Fetches Hansen / University of Maryland Global Forest Change `v1.13` encoded PNG tiles directly from `tiles.globalforestwatch.org`, decodes pixel-level loss year (`2001–2025` from Blue channel `1..25`) and sub-pixel intensity (`Red / 255`) using exact Web Mercator ground pixel areas, and renders a crisp (`image-rendering: pixelated`) canvas overlay onto Leaflet with live opacity adjustment (`0–100%`).
- **Click-Anywhere 30m Pixel Year Inspector**: Click any point on the map to sample the exact underlying 30m Hansen pixel (`lossYear`, canopy loss density `%`, dataset version, and coordinates) alongside context on Esri mosaic imagery lag vs recent Landsat detections.
- **5-Point DEM Terrain Slope Enrichment (`docs/src/api/elevationApi.js`)**: Batches center + cardinal (`±250 m` N/S/E/W) elevation queries per detected cluster in a single Open-Meteo DEM API call to compute terrain slope (`degrees` & `%`) alongside altitude (`m`).
- **Composite Terrain Erosion Risk Index (`docs/src/engine/riskEngine.js`)**: Scores each hotspot `0–100` across **Altitude** (`600–1300 m+`), **Terrain Slope** (`5°–25°+`), **Log Canopy Loss Area**, and **Recent 5-Year Recency**, classifying clusters into `Critical`, `High`, `Moderate`, and `Low` risk bands.
- **6 Carpathian Presets + Arbitrary Viewport Scanning**: Switch between `Maramureș — Munții Rodnei`, `Suceava — Bucovina (Obcinele)`, `Apuseni — Munții Bihor`, `Brașov — Munții Bârsei`, `Făgăraș — Versantul Sudic`, and `Vrancea — Carpații de Curbură`, or pan/zoom anywhere in Europe and click **Analyze Map View**.
- **Interactive Inspection & Cross-Verification**: Toggle between `Esri Dark Gray Canvas`, `Esri World Imagery (Satellite)`, and `OpenTopoMap`; click **Inspect** on any hotspot to fly straight to `z14` satellite imagery, launch a targeted **Copernicus Sentinel-2 L2A (Latest)** optical frame at exact coordinates, or jump to Romania's official **SUMAL 2.0 (`inspectorulpadurii.ro`)** portal to cross-check active timber permits.
- **Full Reporting & Data Export**: Sortable hotspot table, custom `From`/`To` year range filtering (`< 30 ms` cached re-scoring), **Export CSV**, **Export GeoJSON**, clipboard **Share Link** (`?zone=...&bbox=...&from=...&to=...`), **Print Dossier** stylesheet, and instant **Dark / Light** theme toggle.

## Live Open-Data APIs

| Data Layer | Provider & Endpoint | Usage in Browser | Auth / CORS |
| :--- | :--- | :--- | :---: |
| **30m Canopy Loss (`2001–2025`)** | `tiles.globalforestwatch.org/umd_tree_cover_loss/v1.13/tcd_30/{z}/{x}/{y}.png` | Annual hectare totals, pixel year inspector, crisp canvas overlay | Keyless · `CORS=*` |
| **Latest Optical Sentinel-2 L2A** | `dataspace.copernicus.eu/browser/?zoom=15&lat=...&lng=...&datasetId=S2_L2A_CDAS` | Coordinate deep links from hotspots, table (`S2`), and pixel popups | Keyless deep link |
| **Elevation & Slope Stencil** | `api.open-meteo.com/v1/elevation` | Batched 5-point cardinal elevation (`m`) & slope (`°`) per cluster | Keyless · `CORS=*` |
| **Mountain Weather & Runoff** | `api.open-meteo.com/v1/forecast` | Live temp, humidity, wind, and 7-day precipitation soil-wash badge | Keyless · `CORS=*` |
| **Base Maps & Satellite** | `Esri Dark Gray Canvas`, `Esri World Imagery`, `OpenTopoMap` | Inspection zoom (`z14`) onto cleared ridges & topographic contours | Keyless · `CORS=*` |
| **National Forest Cover** | `api.worldbank.org/v2/country/ROU/indicator/AG.LND.FRST.ZS` | Official Romania forest cover share (`30.21%` in `2024`) & trend | Keyless · `CORS=*` |
| **Wildfire Alerts** | `eonet.gsfc.nasa.gov/api/v3/events` | Regional 1-year satellite wildfire pins over Romania/Carpathians | Keyless · `CORS=*` |

## Architecture

```text
Forest-Explorer/
├── .github/workflows/deploy.yml      # GitHub Pages deployment directly from ./docs
├── docs/
│   ├── index.html                    # Main application layout & controls
│   ├── styles.css                    # Dark & Light matte token system + print layout
│   ├── assets/                       # Verified UI screenshots (metadata-stripped)
│   └── src/
│       ├── app.js                    # State orchestrator, URL hydration, exports & events
│       ├── api/
│       │   ├── gfwTiles.js           # Hansen v1.13 PNG tile decoder, cache & Mercator math
│       │   ├── elevationApi.js       # Batched Open-Meteo 5-point DEM & slope computation
│       │   └── contextApis.js        # Weather, 7d rainfall runoff, World Bank & NASA EONET
│       ├── engine/
│       │   └── riskEngine.js         # Carpathian presets, 0-100 risk index, CSV/GeoJSON export
│       └── ui/
│           ├── charts.js             # Pure-SVG 2001-2025 bar chart, elevation donut & sparkline
│           └── mapView.js            # Leaflet basemaps, Hansen Canvas GridLayer & markers
├── tests/
│   └── test_forest_explorer.py       # Mercator math, risk scoring, structure & hygiene tests
├── LICENSE
└── README.md
```

## Run Locally & Test

```bash
git clone https://github.com/ADCezar/Forest-Explorer.git
cd Forest-Explorer

# Run automated unit and hygiene tests
python -m unittest discover -s tests -v

# Serve the static ES-module app locally
python -m http.server 8000 --directory docs
# Open http://localhost:8000/
```

## Ethical & Verification Notice

Satellite tree cover loss identifies canopy height removal regardless of cause — including licensed forestry management, storm/windthrow events, wildfires, and potentially unauthorized clearing. Elevated **Terrain Erosion Risk** scores prioritize steep high-altitude slopes for hydrological sensitivity and should always be cross-checked on site or through official timber transport registries ([inspectorulpadurii.ro](https://inspectorulpadurii.ro/)).

## License

Released under the [MIT License](LICENSE).
