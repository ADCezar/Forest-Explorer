# Forest-Explorer v2.0

[![Live Demo](https://img.shields.io/badge/Live%20App-adcezar.github.io%2FForest--Explorer-059669)](https://adcezar.github.io/Forest-Explorer/)
[![Architecture](https://img.shields.io/badge/Stack-Zero--Build%20ES%20Modules%20%2B%20Leaflet-2563EB)](#architecture)
[![Satellite Feed](https://img.shields.io/badge/Data-Hansen%20UMD%20(Auto--Latest)%20%2B%20Sentinel--2%20L2A-E5A93C)](#live-open-data-apis)
[![License: MIT](https://img.shields.io/badge/License-MIT-71717A.svg)](LICENSE)

A zero-backend geospatial intelligence web platform for monitoring **Carpathian tree cover loss (2001–present)**, **protected-area encroachment**, and **terrain erosion vulnerability**. Originally created around a course proxy API that later went offline, **v2.0** re-engineers the entire stack onto live, keyless, `CORS=*` satellite raster decoding, in-app Sentinel-2 before/after comparison, WDPA protected-area intersection, DEM slope computation, and environmental feeds running directly in the browser.

**Live Application:** https://adcezar.github.io/Forest-Explorer/

<p align="center">
  <a href="https://adcezar.github.io/Forest-Explorer/">
    <img src="docs/assets/forest_explorer_dashboard.png" alt="Forest-Explorer v2.0 Dashboard — Live Hansen UMD 30m Satellite Overlay over Maramures" width="900" />
  </a>
</p>

<p align="center">
  <img src="docs/assets/forest_explorer_analytics.png" alt="Annual Tree Cover Loss Chart, Elevation Distribution Donut, and Deforestation Severity Table" width="900" />
</p>

## Key Capabilities

- **Auto-Updating Hansen / UMD 30m Satellite Decoder (`docs/src/api/gfwTiles.js`)**: Queries `data-api.globalforestwatch.org/dataset/umd_tree_cover_loss/latest` at boot (currently `v1.13`, `2001–2025`, scaling automatically as `v1.14+` releases drop), decodes pixel-level loss year and sub-pixel intensity (`Red / 255`) using exact Web Mercator ground pixel areas with an LRU tile cache (`96` tiles), and renders a crisp (`image-rendering: pixelated`) canvas overlay onto Leaflet with live opacity adjustment (`0–100%`).
- **In-App Sentinel-2 L2A Before/After Time-Lapse Comparator (`docs/src/api/sentinelApi.js`, `docs/src/ui/sentinelCompare.js`)**: Compares `10 m` Sentinel-2 imagery (`2015–present`) for any hotspot or clicked point directly inside a native `<dialog>` using Microsoft Planetary Computer STAC + TiTiler. Supports **True Color**, **False Color (NIR `B08/B04/B03`)**, and **NDVI (`rdylgn`)** spectral modes, **Slider** & **Side-by-Side** views, `3/6/12 km` windows, and automatic cloud-cover + GeoJSON footprint/nodata swath filtering.
- **WDPA Protected Areas Overlay & Tagging (`docs/src/api/protectedAreasApi.js`)**: Fetches official **UNEP-WCMC World Database on Protected Areas** polygons (National Parks, Natural Parks, Nature Reserves, and Natura 2000 sites), renders them as a toggleable non-blocking map layer, and tags every overlapping hotspot across the table, popups, brief, and CSV/GeoJSON exports.
- **Click-Anywhere 30m Pixel Year Inspector**: Click any point on the map to sample the exact underlying 30m Hansen pixel (`lossYear`, canopy loss density `%`, protected-area status, and coordinates) with one-click launches into the Sentinel-2 Time-Lapse Comparator or Copernicus Browser.
- **5-Point DEM Terrain Slope Enrichment (`docs/src/api/elevationApi.js`)**: Batches center + cardinal (`±250 m` N/S/E/W) elevation queries per detected cluster in a single Open-Meteo DEM API call to compute terrain slope (`degrees` & `%`) alongside altitude (`m`).
- **Deforestation Severity & Erosion Index (`docs/src/engine/riskEngine.js`)**: Scores each hotspot `0–100` across **Canopy Loss Scale (`50%`)**, **Recent 5-Year Recency (`20%`)**, **Altitude (`15%`, `600–1300 m+`)**, and **Terrain Slope (`15%`, `5°–25°+`)**, ensuring major lowland clear-cuts still register `High`/`Critical` while steep alpine cuts receive maximum priority.
- **6 Carpathian Presets + Arbitrary Viewport Scanning**: Switch between `Maramureș — Munții Rodnei`, `Suceava — Bucovina (Obcinele)`, `Apuseni — Munții Bihor`, `Brașov — Munții Bârsei`, `Făgăraș — Versantul Sudic`, and `Vrancea — Carpații de Curbură`, or pan/zoom anywhere and click **Analyze Map View**.
- **Context-Aware Verification & Accessibility**: Theme-synced `Esri Dark Gray` / `Esri Light Gray`, `Esri World Imagery` (`z14` inspection), and `OpenTopoMap`; one-click **SUMAL 2.0 (`inspectorulpadurii.ro`)** coordinate auto-copy assist for checking **APV** harvest permits; sortable ARIA table, responsive HTML-axis SVG chart, collapsible mobile filters, **Export CSV / GeoJSON**, **Share Link**, **Print Dossier**, Leaflet 1.9.4 **SRI**, and **Lighthouse `100 / 100 / 100`** (Accessibility / Best Practices / SEO) on desktop.

## Live Open-Data APIs

| Data Layer | Provider & Endpoint | Usage in Browser | Auth / CORS |
| :--- | :--- | :--- | :---: |
| **GFW Dataset Metadata** | `data-api.globalforestwatch.org/dataset/umd_tree_cover_loss/latest` | Auto-detects latest Hansen UMD release (`v1.13+`) & max year | Keyless · `CORS=*` |
| **30m Canopy Loss (`2001–present`)** | `tiles.globalforestwatch.org/umd_tree_cover_loss/{ver}/dynamic/{z}/{x}/{y}.png?implementation=tcd_30` | Annual hectare totals, pixel year inspector, crisp canvas overlay | Keyless · `CORS=*` |
| **10m Sentinel-2 L2A Time-Lapse** | `planetarycomputer.microsoft.com/api/stac/v1/search` & `/api/data/v1/item/bbox/...` | Cloud-filtered Before/After True Color, False Color NIR & NDVI crops | Keyless · `CORS=*` |
| **Protected Areas (WDPA)** | `data-gis.unep-wcmc.org/.../The_World_Database_of_Protected_Areas/MapServer/1/query` | National/Natural Parks & Natura 2000 polygons + cluster tagging | Keyless · CORS |
| **Latest Optical Sentinel-2 L2A** | `dataspace.copernicus.eu/browser/?zoom=15&lat=...&lng=...&datasetId=S2_L2A_CDAS` | External Copernicus Browser deep links from hotspots, table & comparator | Keyless deep link |
| **Elevation & Slope Stencil** | `api.open-meteo.com/v1/elevation` | Batched 5-point cardinal elevation (`m`) & slope (`°`) per cluster | Keyless · `CORS=*` |
| **Mountain Weather & Runoff** | `api.open-meteo.com/v1/forecast` | Live temp, humidity, wind, and 7-day precipitation soil-wash badge | Keyless · `CORS=*` |
| **Base Maps & Satellite** | `Esri Dark Gray`, `Esri Light Gray`, `Esri World Imagery`, `OpenTopoMap` | Theme-matched basemaps, `z14` inspection & topographic contours | Keyless · `CORS=*` |
| **National Forest Cover** | `api.worldbank.org/v2/country/ROU/indicator/AG.LND.FRST.ZS` | Official Romania forest cover share & historical trend | Keyless · `CORS=*` |
| **Wildfire Alerts** | `eonet.gsfc.nasa.gov/api/v3/events` | Regional 1-year satellite wildfire pins over Romania/Carpathians | Keyless · `CORS=*` |

## Architecture

```text
Forest-Explorer/
├── .github/workflows/deploy.yml      # Runs Python unit/hygiene tests in build job, then deploys ./docs to Pages
├── docs/
│   ├── index.html                    # Main dashboard, Leaflet SRI, SEO meta & Sentinel-2 <dialog>
│   ├── styles.css                    # WCAG AA Dark/Light token system, comparator stage & mobile layout
│   ├── assets/                       # Verified UI screenshots (metadata-stripped)
│   └── src/
│       ├── app.js                    # Async dataset boot, state orchestrator, URL hydration & exports
│       ├── api/
│       │   ├── gfwTiles.js           # Dynamic Hansen decoder, LRU cache, Mercator math & bbox guards
│       │   ├── sentinelApi.js        # Planetary Computer STAC search, footprint/nodata filter & crop URLs
│       │   ├── protectedAreasApi.js  # UNEP-WCMC WDPA GeoJSON client & point-in-polygon tagging
│       │   ├── elevationApi.js       # Batched Open-Meteo 5-point DEM & slope computation
│       │   └── contextApis.js        # Weather, 7d rainfall runoff, World Bank & NASA EONET
│       ├── engine/
│       │   └── riskEngine.js         # Carpathian presets, 0-100 severity/erosion score, CSV/GeoJSON export
│       └── ui/
│           ├── charts.js             # Accessible HTML-axis SVG 2001-present bar chart, donut & sparkline
│           ├── mapView.js            # Leaflet basemaps, Hansen Canvas GridLayer, WDPA layer & popups
│           └── sentinelCompare.js    # Native <dialog> Sentinel-2 Before/After slider & side-by-side viewer
├── tests/
│   └── test_forest_explorer.py       # Mercator math, scoring, version mapping, structure & hygiene tests
├── LICENSE
└── README.md
```

## Run Locally & Test

```bash
git clone https://github.com/ADCezar/Forest-Explorer.git
cd Forest-Explorer

# Run automated unit and hygiene tests
python -B -m unittest discover -s tests -v

# Serve the static ES-module app locally
python -m http.server 8000 --directory docs
# Open http://localhost:8000/
```

## Ethical & Verification Notice

Satellite tree cover loss identifies canopy height removal regardless of cause — including licensed forestry management, storm/windthrow events, wildfires, and potentially unauthorized clearing. Because Romania's public **SUMAL 2.0** portal ([inspectorulpadurii.ro](https://inspectorulpadurii.ro/)) exposes transport notices only for a rolling 96-hour window without an open bulk API, **Forest-Explorer** provides direct coordinate clipboard copy on every `SUMAL` link so findings can be cross-checked against the official **APV** (harvesting permit) map layer or cited in formal **Law 544/2001** / **Garda Forestieră** verification requests.

## License

Released under the [MIT License](LICENSE).
