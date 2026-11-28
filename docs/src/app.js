/**
 * Forest-Explorer v2.0 Application Controller
 */

import { analyzeBboxFromTiles } from "./api/gfwTiles.js";
import { enrichClustersWithTerrain } from "./api/elevationApi.js";
import {
  fetchRegionalWildfires,
  fetchRomaniaForestMacro,
  fetchSectorWeather
} from "./api/contextApis.js";
import {
  CARPATHIAN_SECTORS,
  clustersToCsv,
  clustersToGeoJson,
  scoreAllHotspots,
  summarizeSector
} from "./engine/riskEngine.js";
import {
  renderAnnualLossChart,
  renderElevationDonut,
  renderMacroSparkline
} from "./ui/charts.js";
import { createForestMap } from "./ui/mapView.js";

const THEME_KEY = "fe_theme_v2";

let mapView = null;
let appState = {
  sectorId: "maramures",
  bbox: [...CARPATHIAN_SECTORS.maramures.bbox],
  sectorName: CARPATHIAN_SECTORS.maramures.name,
  regionName: CARPATHIAN_SECTORS.maramures.region,
  fromYear: 2001,
  toYear: 2025,
  overlayVisible: true,
  sortKey: "riskScore",
  sortDir: "desc",
  analysis: null,
  hotspots: [],
  summary: null
};

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 2600);
}

function setTheme(theme) {
  document.documentElement.classList.add("no-theme-transition");
  document.documentElement.setAttribute("data-theme", theme);
  const icon = document.getElementById("icon-theme");
  if (icon) {
    icon.innerHTML =
      theme === "light"
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {}
  void document.documentElement.offsetHeight;
  document.documentElement.classList.remove("no-theme-transition");
}

function setLoader(visible, text = "Fetching satellite tiles...") {
  const loader = document.getElementById("map-loader");
  const txt = document.getElementById("map-loader-text");
  if (txt) txt.textContent = text;
  if (loader) loader.classList.toggle("hidden", !visible);
}

function setLiveStatus(text, isReady = true) {
  document.getElementById("live-status-text").textContent = text;
  const dot = document.querySelector("#live-status-pill .status-dot");
  if (dot) dot.style.background = isReady ? "var(--sage)" : "var(--amber)";
}

function populateSelectors() {
  const secSel = document.getElementById("select-sector");
  secSel.innerHTML = "";
  for (const s of Object.values(CARPATHIAN_SECTORS)) {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = s.name;
    secSel.appendChild(opt);
  }
  const customOpt = document.createElement("option");
  customOpt.value = "custom";
  customOpt.textContent = "Custom Map Viewport";
  secSel.appendChild(customOpt);
  secSel.value = appState.sectorId;

  const fromSel = document.getElementById("select-from-year");
  const toSel = document.getElementById("select-to-year");
  fromSel.innerHTML = "";
  toSel.innerHTML = "";
  for (let y = 2001; y <= 2025; y++) {
    const o1 = document.createElement("option");
    o1.value = String(y);
    o1.textContent = String(y);
    fromSel.appendChild(o1);

    const o2 = document.createElement("option");
    o2.value = String(y);
    o2.textContent = String(y);
    toSel.appendChild(o2);
  }
  fromSel.value = String(appState.fromYear);
  toSel.value = String(appState.toYear);
}

function syncYearControls() {
  document.getElementById("select-from-year").value = String(appState.fromYear);
  document.getElementById("select-to-year").value = String(appState.toYear);
  const key = `${appState.fromYear}-${appState.toYear}`;
  document.querySelectorAll(".pill-btn[data-range]").forEach((b) => {
    b.classList.toggle("active", b.dataset.range === key);
  });
}

function renderHotspotsTable() {
  const tbody = document.getElementById("hotspots-tbody");
  tbody.innerHTML = "";
  document.getElementById("hotspot-count").textContent = String(appState.hotspots.length);

  if (!appState.hotspots.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 9;
    td.textContent = "No significant deforestation clusters found for the active filter.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  const key = appState.sortKey;
  const mul = appState.sortDir === "asc" ? 1 : -1;
  const sorted = [...appState.hotspots].sort((a, b) => ((Number(a[key]) || 0) - (Number(b[key]) || 0)) * mul);

  for (const c of sorted) {
    const tr = document.createElement("tr");

    const tdRank = document.createElement("td");
    tdRank.className = "mono";
    tdRank.textContent = `#${c.rank}`;

    const tdRisk = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `risk-pill ${c.riskTone}`;
    badge.textContent = `${c.riskBand} · ${c.riskScore}`;
    tdRisk.appendChild(badge);

    const tdLoss = document.createElement("td");
    tdLoss.className = "mono";
    tdLoss.textContent = `${c.lossHa.toFixed(1)} ha`;

    const tdRecent = document.createElement("td");
    tdRecent.className = "mono";
    tdRecent.textContent = `${c.recentHa.toFixed(1)} ha`;

    const tdElev = document.createElement("td");
    tdElev.className = "mono";
    tdElev.textContent = `${c.elevation} m`;

    const tdSlope = document.createElement("td");
    tdSlope.className = "mono";
    tdSlope.textContent = `${c.slopeDeg.toFixed(1)}°`;

    const tdYear = document.createElement("td");
    tdYear.className = "mono";
    tdYear.textContent = String(c.peakYear);

    const tdCoords = document.createElement("td");
    tdCoords.className = "mono";
    tdCoords.textContent = `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`;

    const tdAct = document.createElement("td");
    tdAct.className = "print-hide";

    const btnInspect = document.createElement("button");
    btnInspect.type = "button";
    btnInspect.className = "tbl-btn";
    btnInspect.textContent = "Inspect";
    btnInspect.addEventListener("click", () => inspectHotspot(c));

    const s2A = document.createElement("a");
    s2A.className = "tbl-btn";
    s2A.href = `https://dataspace.copernicus.eu/browser/?zoom=15&lat=${c.lat.toFixed(5)}&lng=${c.lon.toFixed(5)}&datasetId=S2_L2A_CDAS&layerId=1_TRUE_COLOR&cloudCoverage=25`;
    s2A.target = "_blank";
    s2A.rel = "noopener noreferrer";
    s2A.title = "Open latest Copernicus Sentinel-2 L2A optical view";
    s2A.textContent = "S2";

    const sumalA = document.createElement("a");
    sumalA.className = "tbl-btn";
    sumalA.href = "https://inspectorulpadurii.ro/";
    sumalA.target = "_blank";
    sumalA.rel = "noopener noreferrer";
    sumalA.textContent = "SUMAL";

    tdAct.append(btnInspect, s2A, sumalA);
    tr.append(tdRank, tdRisk, tdLoss, tdRecent, tdElev, tdSlope, tdYear, tdCoords, tdAct);
    tbody.appendChild(tr);
  }
}

function inspectHotspot(cluster) {
  mapView.inspectHotspot(cluster);
  document.querySelectorAll("#basemap-seg .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.basemap === "satellite");
  });
  document.getElementById("map-title").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderTopHotspotCard(summary) {
  const el = document.getElementById("top-hotspot-body");
  const top = summary.topHotspot;
  if (!top) {
    el.textContent = "No high-risk cluster in this filter window.";
    return;
  }
  el.innerHTML =
    `<div><strong>Rank #${top.rank} — ${top.riskBand} (${top.riskScore}/100)</strong></div>` +
    `<div>${top.lossHa.toFixed(1)} ha lost · ${top.recentHa.toFixed(1)} ha in recent 5y</div>` +
    `<div class="mono">${top.elevation} m elevation · ${top.slopeDeg.toFixed(1)}° slope · peak ${top.peakYear}</div>` +
    `<div class="mono">${top.lat.toFixed(5)}°N, ${top.lon.toFixed(5)}°E</div>`;
}

async function loadContextualCards() {
  const centerLat = (appState.bbox[0] + appState.bbox[2]) / 2;
  const centerLon = (appState.bbox[1] + appState.bbox[3]) / 2;

  const [weather, macro, fires] = await Promise.all([
    fetchSectorWeather(centerLat, centerLon),
    fetchRomaniaForestMacro(),
    fetchRegionalWildfires()
  ]);

  if (weather) {
    document.getElementById("kpi-weather").textContent =
      weather.tempC !== null ? `${weather.tempC.toFixed(1)}°C · ${weather.precip7dMm} mm` : `${weather.precip7dMm} mm (7d)`;
    document.getElementById("kpi-weather-sub").textContent =
      `${weather.runoffStatus} · Wind ${weather.windKmh ?? "—"} km/h · RH ${weather.humidityPct ?? "—"}%`;
  } else {
    document.getElementById("kpi-weather").textContent = "Unavailable";
    document.getElementById("kpi-weather-sub").textContent = "Open-Meteo weather timed out";
  }

  if (macro) {
    document.getElementById("kpi-macro").textContent = `${macro.latestPct}% (${macro.latestYear})`;
    const fireCount = fires.events.length;
    const fireTxt = fires.available ? `${fireCount} EONET fires (1y RO)` : "World Bank data";
    const sign = macro.deltaPct >= 0 ? "+" : "";
    document.getElementById("kpi-macro-sub").textContent = `${sign}${macro.deltaPct}% vs ${macro.baselineYear} · ${fireTxt}`;
    renderMacroSparkline(document.getElementById("macro-spark"), macro.series);
  }

  if (fires.available) {
    mapView.renderWildfires(fires.events);
  }
}

async function runAnalysis({ refitMap = true } = {}) {
  setLiveStatus("Analyzing satellite tiles...", false);
  setLoader(true, "Fetching live Hansen UMD v1.13 tiles...");

  document.getElementById("map-title").textContent = `Geospatial Monitor — ${appState.sectorName}`;
  document.getElementById("sector-region-tag").textContent = appState.regionName;

  if (refitMap) {
    mapView.fitBbox(appState.bbox);
  }
  mapView.updateLossOverlay({
    fromYear: appState.fromYear,
    toYear: appState.toYear,
    visible: appState.overlayVisible
  });

  try {
    const analysis = await analyzeBboxFromTiles(
      appState.bbox,
      appState.fromYear,
      appState.toYear,
      (done, total, z) => setLoader(true, `Decoding Hansen 30m tiles (${done}/${total} at z${z})...`)
    );

    setLoader(true, `Sampling Open-Meteo DEM (${analysis.clusters.length} hotspots)...`);
    const terrainClusters = await enrichClustersWithTerrain(analysis.clusters);
    const scored = scoreAllHotspots(terrainClusters);
    const summary = summarizeSector(analysis, scored, appState.sectorName, appState.fromYear, appState.toYear);

    appState.analysis = analysis;
    appState.hotspots = scored;
    appState.summary = summary;

    // KPI 1: Canopy Loss
    document.getElementById("kpi-loss-ha").textContent = `${analysis.totalFilteredHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha`;
    document.getElementById("kpi-loss-sub").textContent =
      `Peak ${summary.peakYear} (${summary.peakHa.toFixed(1)} ha) · ${analysis.filteredPixelCount.toLocaleString()} px`;

    // KPI 2: Alpine Risk
    document.getElementById("kpi-alpine").textContent = `${summary.highRiskHotspots} / ${scored.length} hotspots`;
    document.getElementById("kpi-alpine-sub").textContent =
      `${summary.alpineHa.toFixed(0)} ha in montane zone (>=800 m)`;

    document.getElementById("brief-text").textContent = summary.brief;
    document.getElementById("tile-tech-note").textContent =
      `Hansen ${analysis.version} · ${analysis.tileCount} tiles @ z${analysis.zoom}`;

    renderTopHotspotCard(summary);
    renderAnnualLossChart(
      document.getElementById("annual-chart"),
      analysis.annualLossHa,
      appState.fromYear,
      appState.toYear,
      summary.peakYear
    );
    renderElevationDonut(document.getElementById("elevation-chart"), summary);
    renderHotspotsTable();
    mapView.renderSectorData(appState.bbox, scored, inspectHotspot);

    setLiveStatus(`Live GFW ${analysis.version} · ${scored.length} hotspots`, true);
  } catch (err) {
    setLiveStatus("Satellite feed error", false);
    showToast(`Analysis error: ${err.message}`);
  } finally {
    setLoader(false);
  }

  loadContextualCards();
}

function downloadBlob(filename, mime, content) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function wireEvents() {
  document.getElementById("btn-theme").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    setTheme(cur === "dark" ? "light" : "dark");
  });

  document.getElementById("select-sector").addEventListener("change", (ev) => {
    const id = ev.target.value;
    if (CARPATHIAN_SECTORS[id]) {
      appState.sectorId = id;
      appState.sectorName = CARPATHIAN_SECTORS[id].name;
      appState.regionName = CARPATHIAN_SECTORS[id].region;
      appState.bbox = [...CARPATHIAN_SECTORS[id].bbox];
      runAnalysis({ refitMap: true });
    }
  });

  document.getElementById("btn-analyze-view").addEventListener("click", () => {
    appState.sectorId = "custom";
    appState.sectorName = "Custom Map Viewport";
    appState.regionName = "User Viewport Selection";
    appState.bbox = mapView.getCurrentBbox();
    document.getElementById("select-sector").value = "custom";
    runAnalysis({ refitMap: false });
  });

  const onYearChange = () => {
    let fromY = Number(document.getElementById("select-from-year").value);
    let toY = Number(document.getElementById("select-to-year").value);
    if (fromY > toY) {
      toY = fromY;
    }
    appState.fromYear = fromY;
    appState.toYear = toY;
    syncYearControls();
    runAnalysis({ refitMap: false });
  };
  document.getElementById("select-from-year").addEventListener("change", onYearChange);
  document.getElementById("select-to-year").addEventListener("change", onYearChange);

  document.querySelectorAll(".pill-btn[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [f, t] = btn.dataset.range.split("-").map(Number);
      appState.fromYear = f;
      appState.toYear = t;
      syncYearControls();
      runAnalysis({ refitMap: false });
    });
  });

  document.querySelectorAll("#basemap-seg .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.basemap;
      mapView.setBasemap(key);
      document.querySelectorAll("#basemap-seg .seg-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
    });
  });

  document.getElementById("toggle-loss-layer").addEventListener("change", (ev) => {
    appState.overlayVisible = Boolean(ev.target.checked);
    mapView.updateLossOverlay({
      fromYear: appState.fromYear,
      toYear: appState.toYear,
      visible: appState.overlayVisible
    });
  });

  const opacitySlider = document.getElementById("range-loss-opacity");
  const opacityReadout = document.getElementById("val-loss-opacity");
  opacitySlider.addEventListener("input", () => {
    const pct = Number(opacitySlider.value);
    opacityReadout.textContent = `${pct}%`;
    mapView.setLossOpacity(pct / 100);
  });

  document.querySelectorAll(".hotspot-table th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (appState.sortKey === key) {
        appState.sortDir = appState.sortDir === "desc" ? "asc" : "desc";
      } else {
        appState.sortKey = key;
        appState.sortDir = key === "rank" ? "asc" : "desc";
      }
      document.querySelectorAll(".hotspot-table th").forEach((x) => x.classList.remove("sorted"));
      th.classList.add("sorted");
      renderHotspotsTable();
    });
  });

  document.getElementById("btn-export-csv").addEventListener("click", () => {
    if (!appState.hotspots.length) return;
    const csv = clustersToCsv(appState.hotspots, appState.sectorName);
    downloadBlob(`forest-explorer-${appState.sectorId}-${appState.fromYear}-${appState.toYear}.csv`, "text/csv;charset=utf-8", csv);
    showToast("Downloaded hotspots CSV");
  });

  document.getElementById("btn-export-geojson").addEventListener("click", () => {
    if (!appState.hotspots.length) return;
    const gj = clustersToGeoJson(appState.hotspots, appState.sectorName, appState.fromYear, appState.toYear);
    downloadBlob(`forest-explorer-${appState.sectorId}-${appState.fromYear}-${appState.toYear}.geojson`, "application/geo+json;charset=utf-8", gj);
    showToast("Downloaded hotspots GeoJSON");
  });

  document.getElementById("btn-share").addEventListener("click", async () => {
    const params = new URLSearchParams({
      zone: appState.sectorId,
      bbox: appState.bbox.join(","),
      from: String(appState.fromYear),
      to: String(appState.toYear)
    });
    const shareUrl = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Shareable analysis URL copied to clipboard");
    } catch {
      window.history.replaceState(null, "", `?${params.toString()}`);
      showToast("Updated address bar with shareable link");
    }
  });

  document.getElementById("btn-print").addEventListener("click", () => {
    window.print();
  });
}

function hydrateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const zone = params.get("zone");
  const bboxStr = params.get("bbox");
  const fromY = Number(params.get("from"));
  const toY = Number(params.get("to"));

  if (zone && CARPATHIAN_SECTORS[zone]) {
    appState.sectorId = zone;
    appState.sectorName = CARPATHIAN_SECTORS[zone].name;
    appState.regionName = CARPATHIAN_SECTORS[zone].region;
    appState.bbox = [...CARPATHIAN_SECTORS[zone].bbox];
  } else if (bboxStr) {
    const parts = bboxStr.split(",").map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      appState.sectorId = "custom";
      appState.sectorName = "Shared Region";
      appState.regionName = "Custom BBOX";
      appState.bbox = parts;
    }
  }

  if (Number.isInteger(fromY) && fromY >= 2001 && fromY <= 2025) appState.fromYear = fromY;
  if (Number.isInteger(toY) && toY >= appState.fromYear && toY <= 2025) appState.toYear = toY;
}

function boot() {
  let savedTheme = "dark";
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    if (t === "light" || t === "dark") savedTheme = t;
  } catch {}
  setTheme(savedTheme);

  hydrateFromUrl();
  populateSelectors();
  syncYearControls();
  mapView = createForestMap("forest-map");
  wireEvents();

  window.__FE_DEBUG__ = {
    getState: () => ({
      sectorId: appState.sectorId,
      fromYear: appState.fromYear,
      toYear: appState.toYear,
      totalFilteredHa: appState.analysis?.totalFilteredHa ?? 0,
      hotspotCount: appState.hotspots.length,
      basemap: mapView.getBasemapKey()
    })
  };

  runAnalysis({ refitMap: true });
}

boot();
