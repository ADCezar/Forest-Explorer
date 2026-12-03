/**
 * Microsoft Planetary Computer Sentinel-2 L2A STAC & TiTiler Data API client.
 * Keyless, CORS=* endpoints for cloud-filtered Before/After visual comparison.
 */

const PC_STAC_SEARCH = "https://planetarycomputer.microsoft.com/api/stac/v1/search";
const PC_DATA_BBOX = "https://planetarycomputer.microsoft.com/api/data/v1/item/bbox";

export const SENTINEL_MIN_YEAR = 2015;
export const SENTINEL_MAX_YEAR = Math.max(2026, new Date().getUTCFullYear());

export const SENTINEL_PERIODS = [
  { value: "summer", label: "Summer (Jun–Aug)" },
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" }
];

const MAX_STAC_CACHE = 80;
const stacCache = new Map();

function getCachedSearch(key) {
  if (!stacCache.has(key)) return undefined;
  const val = stacCache.get(key);
  stacCache.delete(key);
  stacCache.set(key, val);
  return val;
}

function setCachedSearch(key, val) {
  if (stacCache.has(key)) stacCache.delete(key);
  stacCache.set(key, val);
  while (stacCache.size > MAX_STAC_CACHE) {
    const oldest = stacCache.keys().next().value;
    stacCache.delete(oldest);
  }
}

export function buildSpotBbox(lat, lon, radiusKm = 3) {
  const safeLat = Math.max(-85, Math.min(85, Number(lat) || 0));
  const safeLon = Number(lon) || 0;
  const dLat = radiusKm / 111.32;
  const cosLat = Math.max(0.25, Math.cos((safeLat * Math.PI) / 180));
  const dLon = radiusKm / (111.32 * cosLat);
  return [
    Number((safeLon - dLon).toFixed(5)),
    Number((safeLat - dLat).toFixed(5)),
    Number((safeLon + dLon).toFixed(5)),
    Number((safeLat + dLat).toFixed(5))
  ];
}

export function buildDateRange(year, period = "summer") {
  const y = Math.max(SENTINEL_MIN_YEAR, Math.min(SENTINEL_MAX_YEAR, Number(year) || 2024));
  if (period === "summer") {
    return `${y}-06-01T00:00:00Z/${y}-08-31T23:59:59Z`;
  }
  const monthNum = Math.max(1, Math.min(12, Number(period) || 7));
  const mm = String(monthNum).padStart(2, "0");
  const lastDay = new Date(Date.UTC(y, monthNum, 0)).getUTCDate();
  const dd = String(lastDay).padStart(2, "0");
  return `${y}-${mm}-01T00:00:00Z/${y}-${mm}-${dd}T23:59:59Z`;
}

function pointInRing(lon, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(lon, lat, rings) {
  if (!Array.isArray(rings) || rings.length === 0) return false;
  if (!pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

function pointInGeometry(lon, lat, geometry) {
  if (!geometry || !geometry.coordinates) return false;
  if (geometry.type === "Polygon") {
    return pointInPolygonCoords(lon, lat, geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((poly) => pointInPolygonCoords(lon, lat, poly));
  }
  return false;
}

function geometryContainsBbox(geometry, bbox) {
  if (!geometry || !Array.isArray(bbox) || bbox.length !== 4) return false;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const midLon = (minLon + maxLon) * 0.5;
  const midLat = (minLat + maxLat) * 0.5;
  const points = [
    [midLon, midLat],
    [minLon, minLat],
    [minLon, maxLat],
    [maxLon, minLat],
    [maxLon, maxLat]
  ];
  return points.every(([x, y]) => pointInGeometry(x, y, geometry));
}

async function runStacPost(bbox, datetime, maxCloudPct) {
  const resp = await fetch(PC_STAC_SEARCH, {
    method: "POST",
    mode: "cors",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      collections: ["sentinel-2-l2a"],
      bbox,
      datetime,
      query: { "eo:cloud_cover": { lt: maxCloudPct } },
      limit: 25
    })
  });
  if (!resp.ok) {
    throw new Error(`STAC HTTP ${resp.status}`);
  }
  const payload = await resp.json();
  return Array.isArray(payload?.features) ? payload.features : [];
}

function normalizeScene(feature, bbox) {
  const p = feature?.properties || {};
  return {
    id: feature.id,
    date: String(p.datetime || "").slice(0, 10),
    cloudPct: Number((Number(p["eo:cloud_cover"]) || 0).toFixed(1)),
    nodataPct: Number((Number(p["s2:nodata_pixel_percentage"]) || 0).toFixed(1)),
    platform: p.platform || "Sentinel-2",
    coversBbox: geometryContainsBbox(feature.geometry, bbox)
  };
}

function sceneScoreTier(sc) {
  if (sc.coversBbox && sc.nodataPct <= 5) return 0;
  if (sc.coversBbox && sc.nodataPct <= 25) return 1;
  if (sc.coversBbox) return 2;
  return 3;
}

function isBetterScene(candidate, current) {
  const cTier = sceneScoreTier(candidate);
  const curTier = sceneScoreTier(current);
  if (cTier !== curTier) return cTier < curTier;
  if (candidate.cloudPct !== current.cloudPct) return candidate.cloudPct < current.cloudPct;
  return candidate.nodataPct < current.nodataPct;
}

export async function searchSentinelScenes(lat, lon, year, period = "summer", radiusKm = 3) {
  const bbox = buildSpotBbox(lat, lon, radiusKm);
  const datetime = buildDateRange(year, period);
  const cacheKey = `${bbox.join(",")}|${datetime}`;
  const cached = getCachedSearch(cacheKey);
  if (cached) return cached;

  const rawPrimary = await runStacPost(bbox, datetime, 25);
  const merged = new Map();
  for (const feat of rawPrimary) {
    if (feat?.id) merged.set(feat.id, normalizeScene(feat, bbox));
  }

  const cleanCount = Array.from(merged.values()).filter((s) => sceneScoreTier(s) === 0).length;
  if (cleanCount < 2) {
    const rawRelaxed = await runStacPost(bbox, datetime, 70);
    for (const feat of rawRelaxed) {
      if (feat?.id && !merged.has(feat.id)) {
        merged.set(feat.id, normalizeScene(feat, bbox));
      }
    }
  }

  const byDate = new Map();
  for (const scene of merged.values()) {
    if (!scene.date) continue;
    const prev = byDate.get(scene.date);
    if (!prev || isBetterScene(scene, prev)) {
      byDate.set(scene.date, scene);
    }
  }

  const sorted = Array.from(byDate.values())
    .sort((a, b) => {
      const tierDiff = sceneScoreTier(a) - sceneScoreTier(b);
      if (tierDiff !== 0) return tierDiff;
      if (a.cloudPct !== b.cloudPct) return a.cloudPct - b.cloudPct;
      return a.nodataPct - b.nodataPct;
    })
    .slice(0, 8);

  setCachedSearch(cacheKey, sorted);
  return sorted;
}

export function buildSentinelImageUrl(itemId, date, bbox, mode = "visual", size = 512) {
  const bstr = bbox.map((v) => Number(v).toFixed(5)).join(",");
  const base = `${PC_DATA_BBOX}/${bstr}/${size}x${size}.png?collection=sentinel-2-l2a&item=${encodeURIComponent(itemId)}`;

  if (mode === "falseColor") {
    const rescale = date >= "2022-01-25" ? "1000,4500" : "0,3500";
    return `${base}&assets=B08&assets=B04&assets=B03&rescale=${rescale}`;
  }

  if (mode === "ndvi") {
    const expr =
      date >= "2022-01-25"
        ? "(B08_b1-B04_b1)/(B08_b1+B04_b1-2000)"
        : "(B08_b1-B04_b1)/(B08_b1+B04_b1)";
    return `${base}&assets=B08&assets=B04&expression=${encodeURIComponent(expr)}&rescale=-0.1,0.85&colormap_name=rdylgn`;
  }

  return `${base}&assets=visual`;
}
