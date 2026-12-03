/**
 * Carpathian Sector Catalog, Alpine Soil-Erosion Risk Model, Investigation Summary & Exports.
 */

export const CARPATHIAN_SECTORS = {
  maramures: {
    id: "maramures",
    name: "Maramureș — Munții Rodnei",
    region: "Northern Eastern Carpathians",
    bbox: [47.50, 24.50, 47.80, 25.00]
  },
  suceava: {
    id: "suceava",
    name: "Suceava — Bucovina (Obcinele)",
    region: "Bukovina Conifer Belt",
    bbox: [47.42, 25.30, 47.74, 25.85]
  },
  apuseni: {
    id: "apuseni",
    name: "Apuseni — Munții Bihor",
    region: "Western Carpathians Karst",
    bbox: [46.42, 22.62, 46.72, 23.12]
  },
  brasov: {
    id: "brasov",
    name: "Brașov — Munții Bârsei",
    region: "Curvature & Postăvaru Range",
    bbox: [45.50, 25.40, 45.80, 25.85]
  },
  fagaras: {
    id: "fagaras",
    name: "Făgăraș — Versantul Sudic",
    region: "Southern Carpathians Alpine Spine",
    bbox: [45.42, 24.55, 45.66, 25.05]
  },
  vrancea: {
    id: "vrancea",
    name: "Vrancea — Carpații de Curbură",
    region: "High-Gradient Flysch Zone",
    bbox: [45.70, 26.45, 46.00, 26.95]
  }
};

export function clamp(val, lo, hi) {
  return Math.min(hi, Math.max(lo, val));
}

export function computeErosionRisk(cluster) {
  const hasTerrain = cluster.terrainAvailable !== false && Number.isFinite(cluster.elevation);
  const elev = hasTerrain ? Number(cluster.elevation) : 0;
  const slope = hasTerrain && Number.isFinite(cluster.slopeDeg) ? Number(cluster.slopeDeg) : 0;
  const lossHa = Math.max(0, Number(cluster.lossHa) || 0);
  const recentHa = Math.max(0, Number(cluster.recentHa) || 0);

  // Canopy loss scale (0-50 pts): logarithmic saturation up to 120 ha/cluster
  const areaPts = Math.min(50, (Math.log1p(lossHa) / Math.log1p(120)) * 50);

  // Recency weighting (0-20 pts): proportion of cluster loss within recent 5 years
  const recencyPts = lossHa > 0.01 ? clamp(recentHa / lossHa, 0, 1) * 20 : 0;

  // Altitude terrain amplifier (0-15 pts): ramps linearly from 600 m to 1,300 m+
  const altPts = clamp((elev - 600) / 700, 0, 1) * 15;

  // Slope terrain amplifier (0-15 pts): ramps linearly from 5 deg to 25 deg+
  const slopePts = clamp((slope - 5) / 20, 0, 1) * 15;

  const score = Math.round(clamp(areaPts + recencyPts + altPts + slopePts, 0, 100));

  let band = "Low";
  let tone = "sage";
  if (score >= 70) {
    band = "Critical";
    tone = "coral";
  } else if (score >= 50) {
    band = "High";
    tone = "amber";
  } else if (score >= 30) {
    band = "Moderate";
    tone = "blue";
  }

  return { score, band, tone };
}

export function scoreAllHotspots(clusters) {
  return (clusters || [])
    .map((c) => {
      const risk = computeErosionRisk(c);
      return {
        ...c,
        terrainAvailable: c.terrainAvailable !== false && Number.isFinite(c.elevation),
        riskScore: risk.score,
        riskBand: risk.band,
        riskTone: risk.tone
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore || b.lossHa - a.lossHa)
    .map((c, idx) => ({ ...c, rank: idx + 1 }));
}

export function summarizeSector(analysis, enrichedClusters, sectorName, fromYear, toYear) {
  let alpineCount = 0;
  let montaneCount = 0;
  let foothillCount = 0;
  let alpineHa = 0;
  let highRiskHotspots = 0;
  const terrainAvailable =
    enrichedClusters.length === 0 || enrichedClusters.some((c) => c.terrainAvailable !== false && Number.isFinite(c.elevation));

  for (const c of enrichedClusters) {
    if (c.terrainAvailable === false || !Number.isFinite(c.elevation)) continue;
    if (c.elevation > 1000) {
      alpineCount++;
      alpineHa += c.lossHa;
    } else if (c.elevation >= 800) {
      montaneCount++;
      alpineHa += c.lossHa;
    } else {
      foothillCount++;
    }
    if (c.elevation >= 800) highRiskHotspots++;
  }

  let peakYear = fromYear;
  let peakHa = -1;
  for (let yr = fromYear; yr <= toYear; yr++) {
    const val = analysis.annualLossHa?.[yr] || 0;
    if (val > peakHa) {
      peakHa = val;
      peakYear = yr;
    }
  }

  const topHotspot = enrichedClusters[0] || null;
  const totalCount = enrichedClusters.length || 1;
  const montaneSharePct = terrainAvailable ? Math.round(((alpineCount + montaneCount) / totalCount) * 100) : 0;

  let protectedHotspotCount = 0;
  const paNameSet = new Set();
  for (const c of enrichedClusters) {
    if (c.primaryProtectedArea) {
      protectedHotspotCount++;
      paNameSet.add(c.primaryProtectedArea.name);
    }
  }
  const topProtectedNames = Array.from(paNameSet).slice(0, 2);

  let brief = "";
  if (enrichedClusters.length === 0) {
    brief = `Scanned ${sectorName} across ${fromYear}-${toYear} (${analysis.totalFilteredHa.toFixed(1)} ha total). No clustered hotspots exceeded the 0.35 ha aggregation threshold.`;
  } else {
    const terrainSentence = terrainAvailable
      ? `${alpineCount + montaneCount} of ${enrichedClusters.length} primary clusters (${montaneSharePct}%, ${alpineHa.toFixed(0)} ha) sit above 800 m elevation. `
      : `Open-Meteo DEM elevation feed was unavailable; altitude and slope terms were excluded from cluster scoring. `;
    const paSentence =
      protectedHotspotCount > 0
        ? `${protectedHotspotCount} of ${enrichedClusters.length} clusters overlap protected areas (${topProtectedNames.join(", ")}). `
        : "";
    const topMeta =
      topHotspot && topHotspot.terrainAvailable !== false && Number.isFinite(topHotspot.elevation)
        ? `${topHotspot.elevation} m / ${topHotspot.slopeDeg}° slope`
        : "DEM offline";
    brief =
      `Analyzed ${sectorName} (${fromYear}-${toYear}) using Hansen UMD ${analysis.version} 30m satellite tiles at zoom ${analysis.zoom}. ` +
      `Detected ${analysis.totalFilteredHa.toFixed(0)} ha cumulative tree cover loss, peaking in ${peakYear} (${peakHa.toFixed(1)} ha). ` +
      terrainSentence +
      paSentence +
      (topHotspot
        ? `Highest vulnerability cluster: Rank #1 at ${topMeta} (${topHotspot.lossHa.toFixed(1)} ha, Risk Score ${topHotspot.riskScore}/100, peak ${topHotspot.peakYear}).`
        : "");
  }

  return {
    terrainAvailable,
    alpineCount,
    montaneCount,
    foothillCount,
    highRiskHotspots,
    montaneSharePct,
    alpineHa,
    protectedHotspotCount,
    peakYear,
    peakHa: Math.max(0, peakHa),
    topHotspot,
    brief
  };
}

export function clustersToCsv(clusters, sectorName) {
  const header = [
    "rank",
    "sector",
    "latitude",
    "longitude",
    "loss_ha",
    "recent_5y_ha",
    "elevation_m",
    "slope_deg",
    "slope_pct",
    "risk_score",
    "risk_band",
    "peak_year",
    "latest_year",
    "active_years",
    "protected_area",
    "iucn_category",
    "sumal_portal"
  ];
  const lines = [header.join(",")];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

  for (const c of clusters) {
    lines.push(
      [
        c.rank,
        esc(sectorName),
        c.lat.toFixed(5),
        c.lon.toFixed(5),
        c.lossHa.toFixed(2),
        c.recentHa.toFixed(2),
        Number.isFinite(c.elevation) ? c.elevation : "",
        Number.isFinite(c.slopeDeg) ? c.slopeDeg : "",
        Number.isFinite(c.slopePct) ? c.slopePct : "",
        c.riskScore,
        c.riskBand,
        c.peakYear,
        c.latestYear,
        c.activeYears,
        esc(c.primaryProtectedArea?.name || ""),
        esc(c.primaryProtectedArea?.iucnCat || ""),
        esc(`https://inspectorulpadurii.ro/`)
      ].join(",")
    );
  }
  return lines.join("\n");
}

export function clustersToGeoJson(clusters, sectorName, fromYear, toYear) {
  return JSON.stringify(
    {
      type: "FeatureCollection",
      metadata: {
        generator: "Forest-Explorer v2.0",
        sector: sectorName,
        period: `${fromYear}-${toYear}`,
        source: "Hansen/UMD Global Forest Change via Global Forest Watch + Open-Meteo DEM + UNEP-WCMC WDPA"
      },
      features: clusters.map((c) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: Number.isFinite(c.elevation)
            ? [Number(c.lon.toFixed(5)), Number(c.lat.toFixed(5)), c.elevation]
            : [Number(c.lon.toFixed(5)), Number(c.lat.toFixed(5))]
        },
        properties: {
          rank: c.rank,
          loss_ha: Number(c.lossHa.toFixed(2)),
          recent_5y_ha: Number(c.recentHa.toFixed(2)),
          elevation_m: Number.isFinite(c.elevation) ? c.elevation : null,
          slope_deg: Number.isFinite(c.slopeDeg) ? c.slopeDeg : null,
          risk_score: c.riskScore,
          risk_band: c.riskBand,
          peak_year: c.peakYear,
          latest_year: c.latestYear,
          protected_area: c.primaryProtectedArea?.name || null,
          iucn_category: c.primaryProtectedArea?.iucnCat || null
        }
      }))
    },
    null,
    2
  );
}
