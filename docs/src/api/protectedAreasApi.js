/**
 * UNEP-WCMC World Database on Protected Areas (WDPA) client.
 * Queries official ArcGIS REST GeoJSON polygons for National Parks,
 * Natural Parks, Nature Reserves, and Natura 2000 sites.
 */

const WDPA_QUERY_URL =
  "https://data-gis.unep-wcmc.org/server/rest/services/ProtectedSites/The_World_Database_of_Protected_Areas/MapServer/1/query";

const MAX_PA_CACHE = 24;
const paCache = new Map();

function getCachedPa(key) {
  if (!paCache.has(key)) return undefined;
  const val = paCache.get(key);
  paCache.delete(key);
  paCache.set(key, val);
  return val;
}

function setCachedPa(key, val) {
  if (paCache.has(key)) paCache.delete(key);
  paCache.set(key, val);
  while (paCache.size > MAX_PA_CACHE) {
    const oldest = paCache.keys().next().value;
    paCache.delete(oldest);
  }
}

function classifyTier(designation, iucnCat) {
  const d = String(designation || "").toLowerCase();
  const cat = String(iucnCat || "").toUpperCase();
  if (cat === "IA" || cat === "IB" || cat === "II" || d.includes("national park") || d.includes("scientific") || d.includes("nature reserve")) {
    return 1;
  }
  if (cat === "III" || cat === "IV" || cat === "V" || d.includes("natural park") || d.includes("monument") || d.includes("zakaznyk")) {
    return 2;
  }
  return 3;
}

function computeRingEnvelope(ring, env) {
  for (const pt of ring) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const [x, y] = pt;
    if (x < env[0]) env[0] = x;
    if (y < env[1]) env[1] = y;
    if (x > env[2]) env[2] = x;
    if (y > env[3]) env[3] = y;
  }
}

function computeGeometryEnvelope(geometry) {
  if (!geometry || !geometry.coordinates) return null;
  const env = [Infinity, Infinity, -Infinity, -Infinity];
  if (geometry.type === "Polygon") {
    if (geometry.coordinates[0]) computeRingEnvelope(geometry.coordinates[0], env);
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      if (poly?.[0]) computeRingEnvelope(poly[0], env);
    }
  }
  return Number.isFinite(env[0]) ? env : null;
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

export async function fetchProtectedAreas(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) {
    return { available: false, features: [] };
  }
  const [minLat, minLon, maxLat, maxLon] = bbox;
  const key = [minLat, minLon, maxLat, maxLon].map((n) => Number(n).toFixed(3)).join(",");
  const cached = getCachedPa(key);
  if (cached) return cached;

  const params = new URLSearchParams({
    geometry: `${minLon.toFixed(5)},${minLat.toFixed(5)},${maxLon.toFixed(5)},${maxLat.toFixed(5)}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "name,desig,desig_eng,desig_type,iucn_cat,site_id,iso3",
    returnGeometry: "true",
    maxAllowableOffset: "0.0015",
    outSR: "4326",
    f: "geojson"
  });

  try {
    const resp = await fetch(`${WDPA_QUERY_URL}?${params.toString()}`, {
      mode: "cors",
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) return { available: false, features: [] };
    const gj = await resp.json();
    const raw = Array.isArray(gj?.features) ? gj.features : [];

    const features = raw
      .filter((f) => f?.geometry && f?.properties)
      .map((f) => {
        const p = f.properties;
        const name = String(p.name || p.name_eng || "Protected Area").trim();
        const designation = String(p.desig_eng || p.desig || p.desig_type || "Protected Site").trim();
        const iucnCat = String(p.iucn_cat || "").trim();
        const siteId = p.site_id ?? null;
        return {
          type: "Feature",
          geometry: f.geometry,
          properties: {
            name,
            designation,
            iucnCat,
            siteId,
            tier: classifyTier(designation, iucnCat),
            envelope: computeGeometryEnvelope(f.geometry)
          }
        };
      });

    const result = { available: true, features };
    setCachedPa(key, result);
    return result;
  } catch {
    return { available: false, features: [] };
  }
}

export function findProtectedAreasAtPoint(lat, lon, paFeatures) {
  if (!Array.isArray(paFeatures) || paFeatures.length === 0) return [];
  const byName = new Map();
  for (const feat of paFeatures) {
    const props = feat?.properties;
    const env = props?.envelope;
    if (env && (lon < env[0] || lon > env[2] || lat < env[1] || lat > env[3])) {
      continue;
    }
    if (!pointInGeometry(lon, lat, feat.geometry)) continue;
    const existing = byName.get(props.name);
    if (!existing || props.tier < existing.tier) {
      byName.set(props.name, {
        name: props.name,
        designation: props.designation,
        iucnCat: props.iucnCat,
        siteId: props.siteId,
        tier: props.tier
      });
    }
  }
  return Array.from(byName.values()).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
}

export function tagClustersWithProtectedAreas(clusters, paFeatures) {
  return (clusters || []).map((c) => {
    const matches = findProtectedAreasAtPoint(c.lat, c.lon, paFeatures);
    return {
      ...c,
      protectedAreas: matches,
      primaryProtectedArea: matches[0] || null
    };
  });
}
