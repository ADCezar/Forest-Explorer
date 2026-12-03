/**
 * Open-Meteo Digital Elevation Model client with batched 5-point cardinal
 * stencil sampling per hotspot to compute elevation (m) and terrain slope (deg / %).
 */

const ELEVATION_ENDPOINT = "https://api.open-meteo.com/v1/elevation";
const STEP_METERS = 250;
const DEG_PER_METER_LAT = 1 / 111320;

export function computeSlopeFromStencil(eN, eS, eE, eW, spanMeters = STEP_METERS * 2) {
  const dzdy = (eN - eS) / spanMeters;
  const dzdx = (eE - eW) / spanMeters;
  const gradient = Math.hypot(dzdx, dzdy);
  const slopeDeg = (Math.atan(gradient) * 180) / Math.PI;
  const slopePct = gradient * 100;
  return {
    slopeDeg: Number.isFinite(slopeDeg) ? slopeDeg : 0,
    slopePct: Number.isFinite(slopePct) ? slopePct : 0
  };
}

export async function enrichClustersWithTerrain(clusters) {
  if (!clusters || clusters.length === 0) return [];

  const batch = clusters.slice(0, 20);
  const lats = [];
  const lons = [];

  for (const item of batch) {
    const dLat = STEP_METERS * DEG_PER_METER_LAT;
    const cosLat = Math.max(0.25, Math.cos((item.lat * Math.PI) / 180));
    const dLon = STEP_METERS / (111320 * cosLat);

    // Order per hotspot: center, N, S, E, W (5 points => 100 max coords per GET)
    lats.push(item.lat, item.lat + dLat, item.lat - dLat, item.lat, item.lat);
    lons.push(item.lon, item.lon, item.lon, item.lon + dLon, item.lon - dLon);
  }

  const latParam = lats.map((v) => v.toFixed(5)).join(",");
  const lonParam = lons.map((v) => v.toFixed(5)).join(",");

  try {
    const resp = await fetch(`${ELEVATION_ENDPOINT}?latitude=${latParam}&longitude=${lonParam}`, {
      mode: "cors",
      signal: AbortSignal.timeout(9000)
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    const elevs = Array.isArray(payload.elevation) ? payload.elevation : [];
    if (elevs.length < batch.length * 5) {
      throw new Error("Incomplete Open-Meteo elevation payload");
    }

    return batch.map((item, idx) => {
      const base = idx * 5;
      const center = Number(elevs[base]);
      if (!Number.isFinite(center)) {
        return {
          ...item,
          elevation: null,
          slopeDeg: null,
          slopePct: null,
          terrainAvailable: false
        };
      }
      const eN = Number.isFinite(Number(elevs[base + 1])) ? Number(elevs[base + 1]) : center;
      const eS = Number.isFinite(Number(elevs[base + 2])) ? Number(elevs[base + 2]) : center;
      const eE = Number.isFinite(Number(elevs[base + 3])) ? Number(elevs[base + 3]) : center;
      const eW = Number.isFinite(Number(elevs[base + 4])) ? Number(elevs[base + 4]) : center;
      const { slopeDeg, slopePct } = computeSlopeFromStencil(eN, eS, eE, eW);
      return {
        ...item,
        elevation: Math.round(center),
        slopeDeg: Number(slopeDeg.toFixed(1)),
        slopePct: Number(slopePct.toFixed(1)),
        terrainAvailable: true
      };
    });
  } catch {
    return batch.map((item) => ({
      ...item,
      elevation: null,
      slopeDeg: null,
      slopePct: null,
      terrainAvailable: false
    }));
  }
}
