/**
 * Live Hansen / University of Maryland Global Forest Change (v1.13, 2001-2025)
 * encoded raster tile client and pixel-level deforestation decoder.
 *
 * Tile encoding:
 *   Blue channel (B)  : Year index 1..25 => 2001..2025 (0 = intact / non-loss)
 *   Red channel  (R)  : Sub-pixel loss density 1..255 (intensity = R / 255)
 *   Alpha channel (A) : > 0 on valid land/loss pixels
 */

const GFW_METADATA_URL = "https://data-api.globalforestwatch.org/dataset/umd_tree_cover_loss/latest";
const GFW_TILE_URL = "https://tiles.globalforestwatch.org/umd_tree_cover_loss";
const EARTH_CIRCUMFERENCE_M = 40075016.686;
const MIN_YEAR = 2001;
const MAX_CACHED_TILES = 96;
const MAX_ANALYSIS_TILES = 24;
const TILE_FETCH_CONCURRENCY = 8;

let activeVersion = "v1.13";
let activeMaxYear = 2025;
let gfwVersions = ["v1.13", "v1.12"];

export function parseHansenVersionToMaxYear(versionStr) {
  const m = String(versionStr || "").trim().match(/^v1\.(\d+)/i);
  if (!m) return 2025;
  const candidate = 2012 + Number(m[1]);
  return candidate >= 2020 && candidate <= 2099 ? candidate : 2025;
}

export function getGfwDatasetInfo() {
  return {
    version: activeVersion,
    minYear: MIN_YEAR,
    maxYear: activeMaxYear
  };
}

export async function detectLatestGfwDataset() {
  try {
    const resp = await fetch(GFW_METADATA_URL, {
      mode: "cors",
      signal: AbortSignal.timeout(4500)
    });
    if (!resp.ok) return getGfwDatasetInfo();
    const payload = await resp.json();
    const ver = String(payload?.data?.version || "").trim();
    const m = ver.match(/^v1\.(\d+)/i);
    if (!m) return getGfwDatasetInfo();

    const minor = Number(m[1]);
    const parsedMax = parseHansenVersionToMaxYear(ver);
    const prevVer = minor > 1 ? `v1.${minor - 1}` : null;
    const candidates = [ver, prevVer, "v1.13", "v1.12"].filter(Boolean);

    activeVersion = ver;
    activeMaxYear = parsedMax;
    gfwVersions = Array.from(new Set(candidates));
  } catch {
    // Keep safe defaults if GFW metadata endpoint is unreachable
  }
  return getGfwDatasetInfo();
}

const tileCache = new Map();
const inflightTiles = new Map();

function getCachedTile(key) {
  if (!tileCache.has(key)) return undefined;
  const val = tileCache.get(key);
  tileCache.delete(key);
  tileCache.set(key, val);
  return val;
}

function setCachedTile(key, val) {
  if (!val || val.failed) return;
  if (tileCache.has(key)) tileCache.delete(key);
  tileCache.set(key, val);
  while (tileCache.size > MAX_CACHED_TILES) {
    const oldestKey = tileCache.keys().next().value;
    tileCache.delete(oldestKey);
  }
}

export function normalizeLon(lon) {
  const n = Number(lon);
  if (!Number.isFinite(n)) return 0;
  return ((((n + 180) % 360) + 360) % 360) - 180;
}

export function normalizeBbox(rawBbox) {
  if (!Array.isArray(rawBbox) || rawBbox.length !== 4) return null;
  const nums = rawBbox.map(Number);
  if (!nums.every((n) => Number.isFinite(n))) return null;
  const minLat = Math.max(-85, Math.min(85, nums[0]));
  const minLon = Math.max(-180, Math.min(180, nums[1]));
  const maxLat = Math.max(-85, Math.min(85, nums[2]));
  const maxLon = Math.max(-180, Math.min(180, nums[3]));
  if (minLat >= maxLat || minLon >= maxLon) return null;
  return [minLat, minLon, maxLat, maxLon];
}

export function latLonToTile(lat, lon, z) {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y))
  };
}

export function tileToLatLon(x, y, z) {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lon };
}

export function pixelAreaHa(lat, z, tileSize = 512) {
  const pxMeters = (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / (tileSize * (2 ** z));
  return (pxMeters * pxMeters) / 10000;
}

export function pickAnalysisZoom(bbox, maxTiles = 16) {
  const [minLat, minLon, maxLat, maxLon] = bbox;
  for (let z = 11; z >= 4; z--) {
    const nw = latLonToTile(maxLat, minLon, z);
    const se = latLonToTile(minLat, maxLon, z);
    const count = (se.x - nw.x + 1) * (se.y - nw.y + 1);
    if (count > 0 && count <= maxTiles) {
      return z;
    }
  }
  return 4;
}

async function decodeTileFromBlob(blob, version, z, x, y) {
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  if (typeof bitmap.close === "function") bitmap.close();
  const imgData = ctx.getImageData(0, 0, width, height);
  return { empty: false, version, z, x, y, width, height, data: imgData.data };
}

export async function fetchTileRaster(z, x, y) {
  const key = `${z}/${x}/${y}`;
  const cached = getCachedTile(key);
  if (cached) return cached;
  if (inflightTiles.has(key)) return inflightTiles.get(key);

  const task = (async () => {
    for (const ver of gfwVersions) {
      const urls = [
        `${GFW_TILE_URL}/${ver}/dynamic/${z}/${x}/${y}.png?implementation=tcd_30`,
        `${GFW_TILE_URL}/${ver}/tcd_30/${z}/${x}/${y}.png`
      ];
      for (const url of urls) {
        try {
          const resp = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(12000) });
          if (resp.status === 404 || resp.status === 204) {
            const emptyRec = { empty: true, failed: false, version: ver, z, x, y, width: 512, height: 512, data: null };
            setCachedTile(key, emptyRec);
            return emptyRec;
          }
          if (!resp.ok) continue;
          const blob = await resp.blob();
          const decoded = await decodeTileFromBlob(blob, ver, z, x, y);
          const rec = { ...decoded, failed: false };
          setCachedTile(key, rec);
          return rec;
        } catch {
          // Fallback cleanly to legacy/next dataset endpoint
        }
      }
    }
    return { empty: true, failed: true, version: "none", z, x, y, width: 512, height: 512, data: null };
  })();

  inflightTiles.set(key, task);
  try {
    return await task;
  } finally {
    inflightTiles.delete(key);
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function analyzeBboxFromTiles(bbox, fromYear = MIN_YEAR, toYear = activeMaxYear, onProgress = null) {
  const validBbox = normalizeBbox(bbox);
  if (!validBbox) {
    throw new Error("Invalid map bounding box coordinates.");
  }
  const [minLat, minLon, maxLat, maxLon] = validBbox;
  const z = pickAnalysisZoom(validBbox, 16);
  const nw = latLonToTile(maxLat, minLon, z);
  const se = latLonToTile(minLat, maxLon, z);

  const coords = [];
  for (let tx = nw.x; tx <= se.x; tx++) {
    for (let ty = nw.y; ty <= se.y; ty++) {
      coords.push({ x: tx, y: ty, z });
    }
  }

  if (coords.length > MAX_ANALYSIS_TILES) {
    throw new Error("Selected map viewport is too wide to decode. Zoom in and try again.");
  }

  let completed = 0;
  const tiles = await mapWithConcurrency(coords, TILE_FETCH_CONCURRENCY, async (c) => {
    const t = await fetchTileRaster(c.z, c.x, c.y);
    completed++;
    if (onProgress) onProgress(completed, coords.length, z);
    return t;
  });

  const failedTileCount = tiles.filter((t) => t?.failed).length;
  if (coords.length > 0 && failedTileCount === coords.length) {
    throw new Error("Hansen satellite tile requests failed or timed out.");
  }

  const annualLossHa = {};
  for (let yr = MIN_YEAR; yr <= activeMaxYear; yr++) annualLossHa[yr] = 0;

  const GRID_ROWS = 18;
  const GRID_COLS = 24;
  const latSpan = Math.max(1e-5, maxLat - minLat);
  const lonSpan = Math.max(1e-5, maxLon - minLon);
  const cells = new Array(GRID_ROWS * GRID_COLS).fill(null);

  const recentCutoff = Math.max(fromYear, toYear - 4);
  const maxYearCode = activeMaxYear - 2000;
  let totalFilteredHa = 0;
  let totalAllYearsHa = 0;
  let recentFilteredHa = 0;
  let filteredPixelCount = 0;
  let resolvedVersion = activeVersion;

  for (const tile of tiles) {
    if (!tile || tile.empty || !tile.data) continue;
    if (tile.version && tile.version !== "none") resolvedVersion = tile.version;

    const { width, height, data, x: tx, y: ty, z: tz } = tile;
    const nwCoord = tileToLatLon(tx, ty, tz);
    const seCoord = tileToLatLon(tx + 1, ty + 1, tz);
    const midLat = (nwCoord.lat + seCoord.lat) * 0.5;
    const pxHa = pixelAreaHa(midLat, tz, width);

    // Exact per-row Mercator latitude lookup and per-col longitude lookup
    const nTiles = 2 ** tz;
    const rowLats = new Float64Array(height);
    for (let r = 0; r < height; r++) {
      const tyFrac = ty + (r + 0.5) / height;
      rowLats[r] = (Math.atan(Math.sinh(Math.PI * (1 - (2 * tyFrac) / nTiles))) * 180) / Math.PI;
    }
    const colLons = new Float64Array(width);
    for (let c = 0; c < width; c++) {
      const txFrac = tx + (c + 0.5) / width;
      colLons[c] = (txFrac / nTiles) * 360 - 180;
    }

    for (let r = 0; r < height; r++) {
      const pLat = rowLats[r];
      if (pLat < minLat || pLat > maxLat) continue;
      const gRow = Math.min(GRID_ROWS - 1, Math.max(0, Math.floor(((pLat - minLat) / latSpan) * GRID_ROWS)));

      for (let c = 0; c < width; c++) {
        const pLon = colLons[c];
        if (pLon < minLon || pLon > maxLon) continue;

        const off = (r * width + c) * 4;
        const alpha = data[off + 3];
        if (alpha === 0) continue;

        const yearCode = data[off + 2];
        if (yearCode < 1 || yearCode > maxYearCode) continue;

        const year = 2000 + yearCode;
        const intensity = data[off] > 0 ? data[off] / 255 : 0.5;
        const wHa = pxHa * intensity;

        annualLossHa[year] += wHa;
        totalAllYearsHa += wHa;

        if (year < fromYear || year > toYear) continue;

        filteredPixelCount++;
        totalFilteredHa += wHa;
        if (year >= recentCutoff) recentFilteredHa += wHa;

        const gCol = Math.min(GRID_COLS - 1, Math.max(0, Math.floor(((pLon - minLon) / lonSpan) * GRID_COLS)));
        const idx = gRow * GRID_COLS + gCol;
        let cell = cells[idx];
        if (!cell) {
          cell = {
            lossHa: 0,
            recentHa: 0,
            weightedLat: 0,
            weightedLon: 0,
            pixelCount: 0,
            latestYear: year,
            byYear: {}
          };
          cells[idx] = cell;
        }
        cell.lossHa += wHa;
        if (year >= recentCutoff) cell.recentHa += wHa;
        cell.weightedLat += pLat * wHa;
        cell.weightedLon += pLon * wHa;
        cell.pixelCount += 1;
        if (year > cell.latestYear) cell.latestYear = year;
        cell.byYear[year] = (cell.byYear[year] || 0) + wHa;
      }
    }
  }

  const clusters = cells
    .filter((c) => c && c.lossHa >= 0.35)
    .map((c, idx) => {
      let peakYear = c.latestYear;
      let peakVal = -1;
      let activeYears = 0;
      for (const [yrStr, val] of Object.entries(c.byYear)) {
        if (val >= 0.1) activeYears++;
        if (val > peakVal) {
          peakVal = val;
          peakYear = Number(yrStr);
        }
      }
      return {
        id: idx + 1,
        lat: c.weightedLat / c.lossHa,
        lon: c.weightedLon / c.lossHa,
        lossHa: c.lossHa,
        recentHa: c.recentHa,
        pixelCount: c.pixelCount,
        peakYear,
        latestYear: c.latestYear,
        activeYears
      };
    })
    .sort((a, b) => b.lossHa - a.lossHa)
    .slice(0, 20)
    .map((c, i) => ({ ...c, rank: i + 1 }));

  return {
    version: resolvedVersion,
    zoom: z,
    tileCount: coords.length,
    failedTileCount,
    bbox: validBbox,
    fromYear,
    toYear,
    recentCutoff,
    annualLossHa,
    totalFilteredHa,
    totalAllYearsHa,
    recentFilteredHa,
    filteredPixelCount,
    clusters
  };
}

export async function samplePixelAtLatLon(lat, lon, z = 12) {
  const normLon = normalizeLon(lon);
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const xFloat = ((normLon + 180) / 360) * n;
  const yFloat = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;

  const tx = Math.max(0, Math.min(n - 1, Math.floor(xFloat)));
  const ty = Math.max(0, Math.min(n - 1, Math.floor(yFloat)));
  const decoded = await fetchTileRaster(z, tx, ty);

  if (!decoded || decoded.empty || !decoded.data) {
    return {
      lossYear: null,
      intensity: 0,
      version: decoded?.version || activeVersion,
      failed: Boolean(decoded?.failed),
      lat,
      lon: normLon,
      zoom: z
    };
  }

  const px = Math.max(0, Math.min(decoded.width - 1, Math.floor((xFloat - tx) * decoded.width)));
  const py = Math.max(0, Math.min(decoded.height - 1, Math.floor((yFloat - ty) * decoded.height)));
  const idx = (py * decoded.width + px) * 4;
  const a = decoded.data[idx + 3];
  const b = decoded.data[idx + 2];
  const r = decoded.data[idx];
  const maxYearCode = activeMaxYear - 2000;

  if (a > 0 && b >= 1 && b <= maxYearCode) {
    return {
      lossYear: 2000 + b,
      intensity: Math.round((r / 255) * 100),
      version: decoded.version,
      failed: false,
      lat,
      lon: normLon,
      zoom: z
    };
  }

  return { lossYear: null, intensity: 0, version: decoded.version, failed: false, lat, lon: normLon, zoom: z };
}
