/**
 * Interactive Leaflet Map Controller:
 *   - 4 basemaps: Esri Dark Gray Canvas, Esri Light Gray Canvas, Esri World Imagery (Satellite), OpenTopoMap
 *   - Live Hansen UMD 30m Canopy Loss Canvas GridLayer filtered by [fromYear, toYear]
 *   - Hotspot Risk Markers + Satellite Zoom Inspector + Regional Wildfire Markers
 */

import { fetchTileRaster, getGfwDatasetInfo, samplePixelAtLatLon } from "../api/gfwTiles.js";
import { findProtectedAreasAtPoint } from "../api/protectedAreasApi.js";

function sentinel2Url(lat, lon) {
  return `https://dataspace.copernicus.eu/browser/?zoom=15&lat=${lat.toFixed(5)}&lng=${lon.toFixed(5)}&datasetId=S2_L2A_CDAS&layerId=1_TRUE_COLOR&cloudCoverage=25`;
}

const BASEMAPS = {
  dark: {
    urls: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "&copy; Esri, HERE, Garmin, OpenStreetMap",
    maxNativeZoom: 16,
    maxZoom: 18
  },
  light: {
    urls: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "&copy; Esri, HERE, Garmin, OpenStreetMap",
    maxNativeZoom: 16,
    maxZoom: 18
  },
  satellite: {
    urls: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    ],
    attribution: "&copy; Esri World Imagery",
    maxNativeZoom: 17,
    maxZoom: 18
  },
  topo: {
    urls: [
      "https://tile.opentopomap.org/{z}/{x}/{y}.png"
    ],
    attribution: "&copy; OpenTopoMap (CC-BY-SA)",
    maxNativeZoom: 17,
    maxZoom: 17
  }
};

const RISK_COLORS = {
  Critical: "#EF4444",
  High: "#F59E0B",
  Moderate: "#3B82F6",
  Low: "#10B981"
};

export function createForestMap(containerId, { onCompareSentinel = null, onSumalClick = null } = {}) {
  const L = window.L;
  if (!L) throw new Error("Leaflet library failed to load.");

  const map = L.map(containerId, {
    center: [47.65, 24.75],
    zoom: 10,
    zoomControl: true
  });

  function buildBaseLayer(key) {
    const cfg = BASEMAPS[key];
    return L.layerGroup(
      cfg.urls.map((u, idx) =>
        L.tileLayer(u, {
          attribution: idx === 0 ? cfg.attribution : "",
          maxNativeZoom: cfg.maxNativeZoom,
          maxZoom: cfg.maxZoom,
          zIndex: idx + 1
        })
      )
    );
  }

  let currentBasemapKey = "dark";
  let baseLayer = buildBaseLayer("dark").addTo(map);

  let overlayState = { fromYear: 2001, toYear: 2025, visible: true };
  let lastMarkerClickMs = 0;

  const GfwCanvasLayer = L.GridLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement("canvas");
      tile.classList.add("fe-loss-tile");
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;

      if (!overlayState.visible) {
        setTimeout(() => done(null, tile), 0);
        return tile;
      }

      fetchTileRaster(coords.z, coords.x, coords.y)
        .then((decoded) => {
          if (!decoded || decoded.empty || !decoded.data) {
            done(null, tile);
            return;
          }

          tile.width = decoded.width;
          tile.height = decoded.height;
          const ctx = tile.getContext("2d");
          const out = ctx.createImageData(decoded.width, decoded.height);
          const src = decoded.data;
          const dst = out.data;
          const { fromYear, toYear } = overlayState;
          const maxCode = getGfwDatasetInfo().maxYear - 2000;

          for (let i = 0; i < src.length; i += 4) {
            if (src[i + 3] === 0) continue;
            const b = src[i + 2];
            if (b < 1 || b > maxCode) continue;
            const year = 2000 + b;
            if (year < fromYear || year > toYear) continue;

            const intensity = src[i];
            if (year >= 2021) {
              dst[i] = 239;
              dst[i + 1] = 68;
              dst[i + 2] = 68;
            } else if (year >= 2015) {
              dst[i] = 245;
              dst[i + 1] = 158;
              dst[i + 2] = 11;
            } else {
              dst[i] = 217;
              dst[i + 1] = 179;
              dst[i + 2] = 92;
            }
            dst[i + 3] = Math.max(135, Math.min(242, 118 + Math.round(intensity * 0.48)));
          }

          ctx.putImageData(out, 0, 0);
          done(null, tile);
        })
        .catch(() => done(null, tile));

      return tile;
    }
  });

  const gfwLayer = new GfwCanvasLayer({
    tileSize: 256,
    maxNativeZoom: 14,
    maxZoom: 18,
    opacity: 0.85,
    zIndex: 250
  }).addTo(map);

  const protectedLayer = L.layerGroup().addTo(map);
  const bboxLayer = L.layerGroup().addTo(map);
  const hotspotLayer = L.layerGroup().addTo(map);
  const wildfireLayer = L.layerGroup().addTo(map);

  let currentPaFeatures = [];
  let paVisible = true;

  function drawProtectedAreas() {
    protectedLayer.clearLayers();
    if (!paVisible || !currentPaFeatures.length) return;
    for (const feat of currentPaFeatures) {
      const tier = feat?.properties?.tier || 3;
      const isStrict = tier <= 2;
      L.geoJSON(feat, {
        interactive: false,
        style: {
          color: isStrict ? "#10B981" : "#38BDF8",
          weight: isStrict ? 1.5 : 1,
          dashArray: isStrict ? "4 3" : "3 4",
          opacity: isStrict ? 0.8 : 0.6,
          fillColor: isStrict ? "#10B981" : "#38BDF8",
          fillOpacity: isStrict ? 0.09 : 0.05
        }
      }).addTo(protectedLayer);
    }
  }

  function renderProtectedAreas(features, visible = paVisible) {
    currentPaFeatures = Array.isArray(features) ? features : [];
    paVisible = Boolean(visible);
    drawProtectedAreas();
  }

  function setProtectedAreasVisible(visible) {
    paVisible = Boolean(visible);
    drawProtectedAreas();
  }

  function setBasemap(key) {
    if (!BASEMAPS[key] || key === currentBasemapKey) return;
    currentBasemapKey = key;
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = buildBaseLayer(key).addTo(map);
    baseLayer.eachLayer((lyr) => {
      if (typeof lyr.bringToBack === "function") lyr.bringToBack();
    });
  }

  function setLossOpacity(value01) {
    const clamped = Math.max(0, Math.min(1, Number(value01)));
    gfwLayer.setOpacity(clamped);
  }

  function updateLossOverlay({ fromYear, toYear, visible }) {
    overlayState = { fromYear, toYear, visible };
    if (visible && !map.hasLayer(gfwLayer)) {
      gfwLayer.addTo(map);
    } else if (!visible && map.hasLayer(gfwLayer)) {
      map.removeLayer(gfwLayer);
      return;
    }
    gfwLayer.redraw();
  }

  function fitBbox(bbox) {
    if (!bbox || bbox.length !== 4) return;
    const [minLat, minLon, maxLat, maxLon] = bbox;
    map.fitBounds([[minLat, minLon], [maxLat, maxLon]], { padding: [18, 18] });
  }

  function getCurrentBbox() {
    const b = map.getBounds();
    return [
      Number(b.getSouth().toFixed(4)),
      Number(b.getWest().toFixed(4)),
      Number(b.getNorth().toFixed(4)),
      Number(b.getEast().toFixed(4))
    ];
  }

  function renderSectorData(bbox, hotspots, onInspectSatellite, onCompareOverride = onCompareSentinel) {
    bboxLayer.clearLayers();
    hotspotLayer.clearLayers();

    if (bbox && bbox.length === 4) {
      L.rectangle(
        [[bbox[0], bbox[1]], [bbox[2], bbox[3]]],
        {
          color: "#34D399",
          weight: 1.5,
          dashArray: "5 5",
          fill: false,
          opacity: 0.75
        }
      ).addTo(bboxLayer);
    }

    for (const c of hotspots || []) {
      const col = RISK_COLORS[c.riskBand] || RISK_COLORS.Moderate;
      const radius = Math.max(6, Math.min(18, 4.5 + Math.sqrt(c.lossHa) * 0.85));

      const marker = L.circleMarker([c.lat, c.lon], {
        radius,
        color: col,
        fillColor: col,
        fillOpacity: 0.36,
        weight: 2
      });

      const popupEl = document.createElement("div");
      popupEl.className = "fe-popup";

      const badge = document.createElement("span");
      badge.className = "fe-popup-badge";
      badge.style.color = col;
      badge.textContent = `#${c.rank} · ${c.riskBand} Risk (${c.riskScore}/100)`;

      const terrainLabel =
        c.terrainAvailable !== false && Number.isFinite(c.elevation)
          ? `${c.elevation} m · ${c.slopeDeg}°`
          : "DEM n/a";
      const metrics = document.createElement("div");
      metrics.className = "fe-popup-metrics";
      metrics.innerHTML =
        `<div><span>Canopy Loss:</span> <strong>${c.lossHa.toFixed(1)} ha</strong></div>` +
        `<div><span>Recent 5y:</span> <strong>${c.recentHa.toFixed(1)} ha</strong></div>` +
        `<div><span>Elevation / Slope:</span> <strong>${terrainLabel}</strong></div>` +
        `<div><span>Peak Loss Yr:</span> <strong>${c.peakYear}</strong></div>` +
        `<div><span>Coordinates:</span> <strong>${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}</strong></div>`;

      if (c.primaryProtectedArea) {
        const paRow = document.createElement("div");
        const paLbl = document.createElement("span");
        paLbl.textContent = "Protected Area:";
        const paStrong = document.createElement("strong");
        const extra = c.protectedAreas && c.protectedAreas.length > 1 ? ` (+${c.protectedAreas.length - 1})` : "";
        paStrong.textContent = `${c.primaryProtectedArea.name}${extra}`;
        paRow.append(paLbl, paStrong);
        metrics.appendChild(paRow);
      }

      const actions = document.createElement("div");
      actions.className = "fe-popup-actions";

      const satBtn = document.createElement("button");
      satBtn.type = "button";
      satBtn.className = "fe-popup-btn primary";
      satBtn.textContent = "Inspect Satellite";
      satBtn.addEventListener("click", () => {
        if (onInspectSatellite) onInspectSatellite(c);
      });

      const cmpBtn = document.createElement("button");
      cmpBtn.type = "button";
      cmpBtn.className = "fe-popup-btn";
      cmpBtn.textContent = "Time-Lapse";
      cmpBtn.addEventListener("click", () => {
        if (onCompareOverride) {
          onCompareOverride({
            lat: c.lat,
            lon: c.lon,
            title: `Hotspot #${c.rank}`,
            peakYear: c.peakYear
          });
        }
      });

      const s2Link = document.createElement("a");
      s2Link.className = "fe-popup-btn";
      s2Link.href = sentinel2Url(c.lat, c.lon);
      s2Link.target = "_blank";
      s2Link.rel = "noopener noreferrer";
      s2Link.title = "Open latest Copernicus Sentinel-2 L2A optical imagery";
      s2Link.textContent = "Sentinel-2";

      const sumalLink = document.createElement("a");
      sumalLink.className = "fe-popup-btn";
      sumalLink.href = "https://inspectorulpadurii.ro/";
      sumalLink.target = "_blank";
      sumalLink.rel = "noopener noreferrer";
      sumalLink.title = "Copy coordinates and open Inspectorul Pădurii (SUMAL 2.0)";
      sumalLink.textContent = "SUMAL 2.0";
      sumalLink.addEventListener("click", () => {
        if (onSumalClick) onSumalClick(c.lat, c.lon);
      });

      const gmapsLink = document.createElement("a");
      gmapsLink.className = "fe-popup-btn";
      gmapsLink.href = `https://www.google.com/maps?q=${c.lat.toFixed(5)},${c.lon.toFixed(5)}&t=k`;
      gmapsLink.target = "_blank";
      gmapsLink.rel = "noopener noreferrer";
      gmapsLink.textContent = "Maps";

      let wdpaLink = null;
      if (c.primaryProtectedArea?.siteId) {
        wdpaLink = document.createElement("a");
        wdpaLink.className = "fe-popup-btn";
        wdpaLink.href = `https://www.protectedplanet.net/${encodeURIComponent(String(c.primaryProtectedArea.siteId))}`;
        wdpaLink.target = "_blank";
        wdpaLink.rel = "noopener noreferrer";
        wdpaLink.title = "View Protected Planet (WDPA) designation details";
        wdpaLink.textContent = "WDPA";
      }

      function syncPopupActions() {
        const onSat = currentBasemapKey === "satellite";
        const zoomedIn = map.getZoom() >= 14;
        if (!onSat) {
          satBtn.hidden = false;
          satBtn.textContent = "Inspect Satellite";
          satBtn.classList.add("primary");
          cmpBtn.classList.remove("primary");
        } else if (!zoomedIn) {
          satBtn.hidden = false;
          satBtn.textContent = "Zoom In (z14)";
          satBtn.classList.add("primary");
          cmpBtn.classList.remove("primary");
        } else {
          satBtn.hidden = true;
          satBtn.classList.remove("primary");
          cmpBtn.classList.add("primary");
        }
      }
      syncPopupActions();

      actions.append(satBtn, cmpBtn, s2Link, sumalLink, gmapsLink);
      if (wdpaLink) actions.appendChild(wdpaLink);
      popupEl.append(badge, metrics, actions);
      marker.bindPopup(popupEl, { maxWidth: 270 });
      marker.on("popupopen", syncPopupActions);
      marker.on("click", (ev) => {
        lastMarkerClickMs = performance.now();
        if (ev.originalEvent) L.DomEvent.stopPropagation(ev);
      });
      marker.addTo(hotspotLayer);
    }
  }

  function renderWildfires(events) {
    wildfireLayer.clearLayers();
    for (const ev of events || []) {
      const m = L.circleMarker([ev.lat, ev.lon], {
        radius: 6,
        color: "#FB7185",
        fillColor: "#FB7185",
        fillOpacity: 0.75,
        weight: 2
      });
      const wrap = document.createElement("div");
      wrap.className = "fe-popup";
      const t = document.createElement("strong");
      t.textContent = ev.title;
      const meta = document.createElement("div");
      meta.className = "fe-popup-metrics";
      meta.textContent = `NASA EONET · ${ev.date} · ${ev.status}`;
      wrap.append(t, meta);
      m.bindPopup(wrap);
      m.on("click", (evClick) => {
        lastMarkerClickMs = performance.now();
        if (evClick.originalEvent) L.DomEvent.stopPropagation(evClick);
      });
      m.addTo(wildfireLayer);
    }
  }

  function buildPixelPopupNode(hit) {
    const wrap = document.createElement("div");
    wrap.className = "fe-popup";

    const ds = getGfwDatasetInfo();
    const shortMax = String(ds.maxYear).slice(-2);

    const badge = document.createElement("span");
    badge.className = "fe-popup-badge";
    if (hit.lossYear) {
      badge.style.color =
        hit.lossYear >= 2021 ? "#EF4444" : hit.lossYear >= 2015 ? "#F59E0B" : "#D9B35C";
      badge.textContent = `30m Pixel Loss · ${hit.lossYear}`;
    } else {
      badge.style.color = "#34D399";
      badge.textContent = `No Canopy Loss (2001–${ds.maxYear})`;
    }

    const metrics = document.createElement("div");
    metrics.className = "fe-popup-metrics";
    metrics.innerHTML =
      `<div><span>Loss Year:</span> <strong>${hit.lossYear ? hit.lossYear : `Intact (01–${shortMax})`}</strong></div>` +
      `<div><span>Pixel Density:</span> <strong>${hit.lossYear ? `${hit.intensity}%` : "0%"}</strong></div>` +
      `<div><span>Dataset:</span> <strong>Hansen ${hit.version} · z${hit.zoom}</strong></div>` +
      `<div><span>Coordinates:</span> <strong>${hit.lat.toFixed(5)}, ${hit.lon.toFixed(5)}</strong></div>`;

    const paMatches = findProtectedAreasAtPoint(hit.lat, hit.lon, currentPaFeatures);
    const paRow = document.createElement("div");
    const paLbl = document.createElement("span");
    paLbl.textContent = "Protected Area:";
    const paStrong = document.createElement("strong");
    paStrong.textContent = paMatches.length ? paMatches[0].name : "Outside WDPA";
    paRow.append(paLbl, paStrong);
    metrics.appendChild(paRow);

    const note = document.createElement("div");
    note.className = "fe-popup-note";
    note.textContent = hit.lossYear
      ? "Note: Esri World Imagery can trail recent Landsat cuts by 2–5 yrs. Cross-check current canopy in Sentinel-2 L2A."
      : `No Hansen ${ds.version} tree cover loss event encoded at this 30m pixel between 2001 and ${ds.maxYear}.`;

    const actions = document.createElement("div");
    actions.className = "fe-popup-actions";

    const cmpBtn = document.createElement("button");
    cmpBtn.type = "button";
    cmpBtn.className = "fe-popup-btn primary";
    cmpBtn.textContent = "Time-Lapse";
    cmpBtn.addEventListener("click", () => {
      if (onCompareSentinel) {
        onCompareSentinel({
          lat: hit.lat,
          lon: hit.lon,
          title: hit.lossYear ? `30m Pixel Loss · ${hit.lossYear}` : "30m Pixel Sample",
          peakYear: hit.lossYear
        });
      }
    });

    const s2A = document.createElement("a");
    s2A.className = "fe-popup-btn";
    s2A.href = sentinel2Url(hit.lat, hit.lon);
    s2A.target = "_blank";
    s2A.rel = "noopener noreferrer";
    s2A.textContent = "Sentinel-2 (Latest)";

    const sumalA = document.createElement("a");
    sumalA.className = "fe-popup-btn";
    sumalA.href = "https://inspectorulpadurii.ro/";
    sumalA.target = "_blank";
    sumalA.rel = "noopener noreferrer";
    sumalA.title = "Copy coordinates and open Inspectorul Pădurii (SUMAL 2.0)";
    sumalA.textContent = "SUMAL 2.0";
    sumalA.addEventListener("click", () => {
      if (onSumalClick) onSumalClick(hit.lat, hit.lon);
    });

    actions.append(cmpBtn, s2A, sumalA);
    wrap.append(badge, metrics, note, actions);
    return wrap;
  }

  let activePixelReqId = 0;
  map.on("click", async (ev) => {
    if (performance.now() - lastMarkerClickMs < 120) return;
    const reqId = ++activePixelReqId;
    const { lat, lng } = ev.latlng;
    const sampleZ = Math.min(14, Math.max(12, Math.round(map.getZoom())));

    const loading = document.createElement("div");
    loading.className = "fe-popup fe-popup-loading";
    loading.textContent = "Sampling 30m Hansen pixel...";

    const popup = L.popup({ maxWidth: 280 }).setLatLng(ev.latlng).setContent(loading).openOn(map);
    try {
      const hit = await samplePixelAtLatLon(lat, lng, sampleZ);
      if (reqId !== activePixelReqId) return;
      if (hit.failed) {
        loading.textContent = "Hansen pixel tile request failed or timed out.";
        return;
      }
      popup.setContent(buildPixelPopupNode(hit));
      popup.update();
    } catch {
      if (reqId !== activePixelReqId) return;
      loading.textContent = "Could not sample Hansen pixel tile.";
    }
  });

  function inspectHotspot(cluster) {
    setBasemap("satellite");
    map.flyTo([cluster.lat, cluster.lon], 14, { duration: 0.8 });
  }

  return {
    map,
    setBasemap,
    setLossOpacity,
    updateLossOverlay,
    fitBbox,
    getCurrentBbox,
    renderSectorData,
    renderProtectedAreas,
    setProtectedAreasVisible,
    renderWildfires,
    inspectHotspot,
    getBasemapKey: () => currentBasemapKey
  };
}
