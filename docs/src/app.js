/**
 * Forest-Explorer v2.0 Application Controller
 */

import { analyzeBboxFromTiles, detectLatestGfwDataset, normalizeBbox } from "./api/gfwTiles.js";
import { enrichClustersWithTerrain } from "./api/elevationApi.js";
import { fetchProtectedAreas, tagClustersWithProtectedAreas } from "./api/protectedAreasApi.js";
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
import { createSentinelComparator } from "./ui/sentinelCompare.js";

const THEME_KEY = "fe_theme_v2";

let mapView = null;
let sentinelCompare = null;
let userPickedBasemap = false;
let activeAnalysisId = 0;
let activeContextId = 0;
let appState = {
  sectorId: "maramures",
  bbox: [...CARPATHIAN_SECTORS.maramures.bbox],
  sectorName: CARPATHIAN_SECTORS.maramures.name,
  regionName: CARPATHIAN_SECTORS.maramures.region,
  fromYear: 2001,
  toYear: 2025,
  maxYear: 2025,
  gfwVersion: "v1.13",
  overlayVisible: true,
  paVisible: true,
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

function copyCoordsForSumal(lat, lon) {
  const coords = `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(coords).catch(() => {});
  }
  showToast(`Copied ${coords} — paste in Inspectorul Pădurii & enable APV layer`);
}

function syncBasemapControl(activeKey) {
  document.querySelectorAll("#basemap-seg .seg-btn").forEach((b) => {
    const isActive = b.dataset.basemap === activeKey;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-checked", isActive ? "true" : "false");
  });
}

function setTheme(theme) {
  document.documentElement.classList.add("no-theme-transition");
  document.documentElement.setAttribute("data-theme", theme);
  const themeBtn = document.getElementById("btn-theme");
  if (themeBtn) {
    themeBtn.setAttribute("aria-label", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
  }
  const icon = document.getElementById("icon-theme");
  if (icon) {
    icon.innerHTML =
      theme === "light"
        ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
        : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }
  if (mapView && !userPickedBasemap) {
    const targetBasemap = theme === "light" ? "light" : "dark";
    mapView.setBasemap(targetBasemap);
    syncBasemapControl(targetBasemap);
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

function setLiveStatus(text, tone = "ready") {
  document.getElementById("live-status-text").textContent = text;
  const dot = document.querySelector("#live-status-pill .status-dot");
  if (!dot) return;
  if (tone === "error") {
    dot.style.background = "var(--coral)";
  } else if (tone === "loading" || tone === "partial") {
    dot.style.background = "var(--amber)";
  } else {
    dot.style.background = "var(--sage)";
  }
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
  for (let y = 2001; y <= appState.maxYear; y++) {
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

function syncDatasetUi({ version, maxYear }) {
  const shortMax = String(maxYear).slice(-2);
  const sub = document.getElementById("header-subtitle");
  if (sub) {
    sub.textContent = `Hansen UMD ${version} (2001–${maxYear}) 30m satellite loss · Open-Meteo DEM slope · Romanian Carpathians`;
  }
  const winLbl = document.getElementById("loss-window-label");
  if (winLbl) winLbl.textContent = `Loss Window (Hansen ${version})`;

  const recLbl = document.getElementById("legend-recent-label");
  if (recLbl) recLbl.textContent = `21–${shortMax}`;

  const chartTitle = document.getElementById("annual-chart-title");
  if (chartTitle) chartTitle.textContent = `Annual Tree Cover Loss (2001–${maxYear})`;

  const chartDesc = document.getElementById("annual-chart-desc");
  if (chartDesc) {
    chartDesc.textContent = `Hectares per year decoded directly from Hansen ${version} red/blue raster channels. Selected window highlighted.`;
  }

  const footerSrc = document.getElementById("footer-sources");
  if (footerSrc) {
    footerSrc.textContent = `Forest-Explorer v2.0 · Data: Hansen/UMD GFW ${version}, Sentinel-2 L2A, UNEP-WCMC WDPA, Open-Meteo DEM & Weather, World Bank, NASA EONET, Esri`;
  }

  const presetBtns = document.querySelectorAll("#year-presets-group .pill-btn[data-range]");
  const defs = [
    { range: `2001-${maxYear}`, label: `All (01–${shortMax})` },
    { range: `${maxYear - 5}-${maxYear}`, label: `${maxYear - 5}–${shortMax}` },
    { range: `${maxYear - 2}-${maxYear}`, label: `${maxYear - 2}–${shortMax}` }
  ];
  presetBtns.forEach((btn, idx) => {
    if (defs[idx]) {
      btn.dataset.range = defs[idx].range;
      btn.textContent = defs[idx].label;
    }
  });
}

function syncYearControls() {
  document.getElementById("select-from-year").value = String(appState.fromYear);
  document.getElementById("select-to-year").value = String(appState.toYear);
  const key = `${appState.fromYear}-${appState.toYear}`;
  document.querySelectorAll(".pill-btn[data-range]").forEach((b) => {
    const isActive = b.dataset.range === key;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
}

function renderHotspotsTable() {
  const tbody = document.getElementById("hotspots-tbody");
  tbody.innerHTML = "";
  document.getElementById("hotspot-count").textContent = String(appState.hotspots.length);

  if (!appState.hotspots.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 10;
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

    const tdRank = document.createElement("th");
    tdRank.scope = "row";
    tdRank.className = "mono sticky-col";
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

    const hasTerrain = c.terrainAvailable !== false && Number.isFinite(c.elevation);
    const tdElev = document.createElement("td");
    tdElev.className = "mono";
    tdElev.textContent = hasTerrain ? `${c.elevation} m` : "—";

    const tdSlope = document.createElement("td");
    tdSlope.className = "mono";
    tdSlope.textContent = hasTerrain && Number.isFinite(c.slopeDeg) ? `${c.slopeDeg.toFixed(1)}°` : "—";

    const tdYear = document.createElement("td");
    tdYear.className = "mono";
    tdYear.textContent = String(c.peakYear);

    const tdPa = document.createElement("td");
    if (c.primaryProtectedArea) {
      const paPill = document.createElement("span");
      paPill.className = `pa-pill tier-${c.primaryProtectedArea.tier}`;
      paPill.textContent = c.primaryProtectedArea.name;
      paPill.title = (c.protectedAreas || [])
        .map((p) => `${p.name} (${p.designation}${p.iucnCat && p.iucnCat !== "Not Reported" && p.iucnCat !== "Not Assigned" ? ` · IUCN ${p.iucnCat}` : ""})`)
        .join("\n");
      tdPa.appendChild(paPill);
    } else {
      tdPa.textContent = "—";
    }

    const tdCoords = document.createElement("td");
    tdCoords.className = "mono";
    tdCoords.textContent = `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`;

    const tdAct = document.createElement("td");
    tdAct.className = "print-hide";

    const btnInspect = document.createElement("button");
    btnInspect.type = "button";
    btnInspect.className = "tbl-btn";
    btnInspect.textContent = "Inspect";
    btnInspect.setAttribute("aria-label", `Inspect hotspot #${c.rank} on satellite`);
    btnInspect.addEventListener("click", () => inspectHotspot(c));

    const btnCompare = document.createElement("button");
    btnCompare.type = "button";
    btnCompare.className = "tbl-btn";
    btnCompare.textContent = "Compare";
    btnCompare.setAttribute("aria-label", `Compare Sentinel-2 before and after for hotspot #${c.rank}`);
    btnCompare.addEventListener("click", () =>
      openSentinelComparator({
        lat: c.lat,
        lon: c.lon,
        title: `Hotspot #${c.rank} (${appState.sectorName})`,
        peakYear: c.peakYear
      })
    );

    const s2A = document.createElement("a");
    s2A.className = "tbl-btn";
    s2A.href = `https://dataspace.copernicus.eu/browser/?zoom=15&lat=${c.lat.toFixed(5)}&lng=${c.lon.toFixed(5)}&datasetId=S2_L2A_CDAS&layerId=1_TRUE_COLOR&cloudCoverage=25`;
    s2A.target = "_blank";
    s2A.rel = "noopener noreferrer";
    s2A.title = "Open latest Copernicus Sentinel-2 L2A optical view";
    s2A.setAttribute("aria-label", `S2 Sentinel-2 optical imagery for hotspot #${c.rank}`);
    s2A.textContent = "S2";

    const sumalA = document.createElement("a");
    sumalA.className = "tbl-btn";
    sumalA.href = "https://inspectorulpadurii.ro/";
    sumalA.target = "_blank";
    sumalA.rel = "noopener noreferrer";
    sumalA.title = "Copy coordinates and open Inspectorul Pădurii (SUMAL 2.0)";
    sumalA.setAttribute("aria-label", `SUMAL 2.0 timber registry for hotspot #${c.rank}`);
    sumalA.textContent = "SUMAL";
    sumalA.addEventListener("click", () => copyCoordsForSumal(c.lat, c.lon));

    tdAct.append(btnInspect, btnCompare, s2A, sumalA);
    tr.append(tdRank, tdRisk, tdLoss, tdRecent, tdElev, tdSlope, tdYear, tdPa, tdCoords, tdAct);
    tbody.appendChild(tr);
  }
}

function inspectHotspot(cluster) {
  userPickedBasemap = true;
  mapView.inspectHotspot(cluster);
  syncBasemapControl("satellite");
  document.getElementById("map-title").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openSentinelComparator(opts) {
  if (sentinelCompare) sentinelCompare.open(opts);
}

function renderTopHotspotCard(summary) {
  const el = document.getElementById("top-hotspot-body");
  const top = summary.topHotspot;
  if (!top) {
    el.textContent = "No high-risk cluster in this filter window.";
    return;
  }
  const terrainText =
    top.terrainAvailable !== false && Number.isFinite(top.elevation)
      ? `${top.elevation} m elevation · ${top.slopeDeg.toFixed(1)}° slope · peak ${top.peakYear}`
      : `DEM offline · peak ${top.peakYear}`;
  el.innerHTML =
    `<div><strong>Rank #${top.rank} — ${top.riskBand} (${top.riskScore}/100)</strong></div>` +
    `<div>${top.lossHa.toFixed(1)} ha lost · ${top.recentHa.toFixed(1)} ha in recent 5y</div>` +
    `<div class="mono">${terrainText}</div>` +
    `<div class="mono">${top.lat.toFixed(5)}°N, ${top.lon.toFixed(5)}°E</div>`;

  if (top.primaryProtectedArea) {
    const paBadge = document.createElement("span");
    paBadge.className = `pa-pill tier-${top.primaryProtectedArea.tier} top-pa-pill`;
    paBadge.textContent = `Protected: ${top.primaryProtectedArea.name}`;
    paBadge.title = `${top.primaryProtectedArea.designation}`;
    el.appendChild(paBadge);
  }

  const cmpBtn = document.createElement("button");
  cmpBtn.type = "button";
  cmpBtn.className = "ghost-btn top-compare-btn print-hide";
  cmpBtn.textContent = "Compare Sentinel-2 (Before / After)";
  cmpBtn.addEventListener("click", () =>
    openSentinelComparator({
      lat: top.lat,
      lon: top.lon,
      title: `Hotspot #${top.rank} (${appState.sectorName})`,
      peakYear: top.peakYear
    })
  );
  el.appendChild(cmpBtn);
}

async function loadContextualCards() {
  const reqId = ++activeContextId;
  const centerLat = (appState.bbox[0] + appState.bbox[2]) / 2;
  const centerLon = (appState.bbox[1] + appState.bbox[3]) / 2;

  const [weather, macro, fires] = await Promise.all([
    fetchSectorWeather(centerLat, centerLon),
    fetchRomaniaForestMacro(),
    fetchRegionalWildfires()
  ]);

  if (reqId !== activeContextId) return;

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
  } else {
    document.getElementById("kpi-macro").textContent = "Unavailable";
    document.getElementById("kpi-macro-sub").textContent = "World Bank feed timed out";
  }

  if (fires.available) {
    mapView.renderWildfires(fires.events);
  }
}

async function runAnalysis({ refitMap = true } = {}) {
  const reqId = ++activeAnalysisId;
  setLiveStatus("Analyzing satellite tiles...", "loading");
  setLoader(true, `Fetching live Hansen UMD ${appState.gfwVersion} tiles...`);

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
      (done, total, z) => {
        if (reqId === activeAnalysisId) {
          setLoader(true, `Decoding Hansen 30m tiles (${done}/${total} at z${z})...`);
        }
      }
    );
    if (reqId !== activeAnalysisId) return;

    setLoader(true, `Sampling Open-Meteo DEM & WDPA Protected Areas (${analysis.clusters.length} hotspots)...`);
    const [terrainClusters, paResult] = await Promise.all([
      enrichClustersWithTerrain(analysis.clusters),
      fetchProtectedAreas(appState.bbox)
    ]);
    if (reqId !== activeAnalysisId) return;

    const scored = tagClustersWithProtectedAreas(scoreAllHotspots(terrainClusters), paResult.features);
    const summary = summarizeSector(analysis, scored, appState.sectorName, appState.fromYear, appState.toYear);

    appState.analysis = analysis;
    appState.hotspots = scored;
    appState.summary = summary;

    // KPI 1: Canopy Loss
    document.getElementById("kpi-loss-ha").textContent = `${analysis.totalFilteredHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha`;
    document.getElementById("kpi-loss-sub").textContent =
      `Peak ${summary.peakYear} (${summary.peakHa.toFixed(1)} ha) · ${analysis.filteredPixelCount.toLocaleString()} px`;

    // KPI 2: Alpine Risk
    if (summary.terrainAvailable) {
      document.getElementById("kpi-alpine").textContent = `${summary.highRiskHotspots} / ${scored.length} hotspots`;
      document.getElementById("kpi-alpine-sub").textContent =
        `${summary.alpineHa.toFixed(0)} ha in montane zone (>=800 m)`;
    } else {
      document.getElementById("kpi-alpine").textContent = "DEM offline";
      document.getElementById("kpi-alpine-sub").textContent = "Open-Meteo elevation unavailable";
    }

    document.getElementById("brief-text").textContent = summary.brief;
    document.getElementById("tile-tech-note").textContent =
      `Hansen ${analysis.version} · ${analysis.tileCount} tiles @ z${analysis.zoom}`;

    renderTopHotspotCard(summary);
    renderAnnualLossChart(
      document.getElementById("annual-chart"),
      analysis.annualLossHa,
      appState.fromYear,
      appState.toYear,
      summary.peakYear,
      appState.maxYear
    );
    renderElevationDonut(document.getElementById("elevation-chart"), summary);
    renderHotspotsTable();
    mapView.renderProtectedAreas(paResult.features, appState.paVisible);
    mapView.renderSectorData(appState.bbox, scored, inspectHotspot, openSentinelComparator);

    if (analysis.failedTileCount > 0 || !summary.terrainAvailable) {
      const notes = [];
      if (analysis.failedTileCount > 0) notes.push(`${analysis.failedTileCount} tiles failed`);
      if (!summary.terrainAvailable) notes.push("DEM offline");
      setLiveStatus(`Partial GFW ${analysis.version} · ${notes.join(" · ")}`, "partial");
    } else {
      setLiveStatus(`Live GFW ${analysis.version} · ${scored.length} hotspots`, "ready");
    }
  } catch (err) {
    if (reqId !== activeAnalysisId) return;
    setLiveStatus("Satellite feed error", "error");
    showToast(`Analysis error: ${err.message}`);
  } finally {
    if (reqId === activeAnalysisId) {
      setLoader(false);
    }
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

  const filterBtn = document.getElementById("btn-toggle-filters");
  const advFilters = document.getElementById("advanced-filters");
  if (filterBtn && advFilters) {
    filterBtn.addEventListener("click", () => {
      const open = advFilters.classList.toggle("is-open");
      filterBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  const basemapBtns = Array.from(document.querySelectorAll("#basemap-seg .seg-btn"));
  basemapBtns.forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.basemap;
      userPickedBasemap = true;
      mapView.setBasemap(key);
      syncBasemapControl(key);
    });
    btn.addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      ev.preventDefault();
      const nextIdx = (idx + (ev.key === "ArrowRight" ? 1 : -1) + basemapBtns.length) % basemapBtns.length;
      basemapBtns[nextIdx].focus();
      basemapBtns[nextIdx].click();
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

  document.getElementById("toggle-pa-layer").addEventListener("change", (ev) => {
    appState.paVisible = Boolean(ev.target.checked);
    mapView.setProtectedAreasVisible(appState.paVisible);
  });

  const opacitySlider = document.getElementById("range-loss-opacity");
  const opacityReadout = document.getElementById("val-loss-opacity");
  opacitySlider.addEventListener("input", () => {
    const pct = Number(opacitySlider.value);
    opacityReadout.textContent = `${pct}%`;
    mapView.setLossOpacity(pct / 100);
  });

  document.querySelectorAll(".hotspot-table th[data-sort] .th-sort-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const th = btn.closest("th");
      const key = th.dataset.sort;
      if (appState.sortKey === key) {
        appState.sortDir = appState.sortDir === "desc" ? "asc" : "desc";
      } else {
        appState.sortKey = key;
        appState.sortDir = key === "rank" ? "asc" : "desc";
      }
      document.querySelectorAll(".hotspot-table th").forEach((x) => {
        x.classList.remove("sorted");
        x.removeAttribute("aria-sort");
      });
      th.classList.add("sorted");
      const ariaDir = appState.sortDir === "asc" ? "ascending" : "descending";
      th.setAttribute("aria-sort", ariaDir);
      renderHotspotsTable();
      const sortStatus = document.getElementById("table-sort-status");
      if (sortStatus) {
        sortStatus.textContent = `Sorted by ${btn.textContent.trim()}, ${ariaDir}, ${appState.hotspots.length} rows`;
      }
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

  const openTimelapseBtn = document.getElementById("btn-open-timelapse");
  if (openTimelapseBtn) {
    openTimelapseBtn.addEventListener("click", () => {
      const top = appState.summary?.topHotspot;
      if (top) {
        openSentinelComparator({
          lat: top.lat,
          lon: top.lon,
          title: `Hotspot #${top.rank} (${appState.sectorName})`,
          peakYear: top.peakYear
        });
      } else {
        const cLat = (appState.bbox[0] + appState.bbox[2]) / 2;
        const cLon = (appState.bbox[1] + appState.bbox[3]) / 2;
        openSentinelComparator({
          lat: cLat,
          lon: cLon,
          title: appState.sectorName,
          peakYear: appState.summary?.peakYear
        });
      }
    });
  }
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
    const valid = normalizeBbox(parts);
    if (valid && valid[2] - valid[0] <= 20 && valid[3] - valid[1] <= 30) {
      appState.sectorId = "custom";
      appState.sectorName = "Shared Region";
      appState.regionName = "Custom BBOX";
      appState.bbox = valid;
    }
  }

  if (Number.isInteger(fromY) && fromY >= 2001 && fromY <= appState.maxYear) appState.fromYear = fromY;
  if (Number.isInteger(toY) && toY >= appState.fromYear && toY <= appState.maxYear) appState.toYear = toY;
}

async function boot() {
  let savedTheme = "dark";
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    if (t === "light" || t === "dark") savedTheme = t;
  } catch {}
  setTheme(savedTheme);

  const gfw = await detectLatestGfwDataset();
  appState.gfwVersion = gfw.version;
  appState.maxYear = gfw.maxYear;
  appState.toYear = gfw.maxYear;
  syncDatasetUi(gfw);

  hydrateFromUrl();
  populateSelectors();
  syncYearControls();
  sentinelCompare = createSentinelComparator(document.getElementById("sentinel-dialog"));
  mapView = createForestMap("forest-map", {
    onCompareSentinel: openSentinelComparator,
    onSumalClick: copyCoordsForSumal
  });
  const initialBasemap = savedTheme === "light" ? "light" : "dark";
  mapView.setBasemap(initialBasemap);
  syncBasemapControl(initialBasemap);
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
