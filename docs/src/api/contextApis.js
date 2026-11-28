/**
 * Live contextual environmental feeds:
 *   1. Open-Meteo Forecast API (mountain weather + 7-day runoff/rainfall risk)
 *   2. World Bank Open Data API (Romania official forest area % 1990-2024)
 *   3. NASA EONET v3 Wildfires API (strictly timeout-guarded)
 */

let cachedWorldBankMacro = null;
let cachedWildfires = null;

export async function fetchSectorWeather(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation` +
    `&daily=precipitation_sum,temperature_2m_max,wind_speed_10m_max&forecast_days=7&timezone=auto`;

  try {
    const resp = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(7000) });
    if (!resp.ok) return null;
    const data = await resp.json();
    const cur = data.current || {};
    const dailyPrecip = Array.isArray(data.daily?.precipitation_sum) ? data.daily.precipitation_sum : [];
    const precip7d = dailyPrecip.reduce((acc, v) => acc + (Number(v) || 0), 0);

    let runoffStatus = "Low Runoff Risk";
    let runoffTone = "sage";
    if (precip7d >= 45) {
      runoffStatus = "High Soil Wash Risk";
      runoffTone = "coral";
    } else if (precip7d >= 20) {
      runoffStatus = "Moderate Runoff";
      runoffTone = "amber";
    }

    return {
      tempC: cur.temperature_2m ?? null,
      humidityPct: cur.relative_humidity_2m ?? null,
      windKmh: cur.wind_speed_10m ?? null,
      precipNowMm: cur.precipitation ?? 0,
      precip7dMm: Number(precip7d.toFixed(1)),
      runoffStatus,
      runoffTone
    };
  } catch {
    return null;
  }
}

export async function fetchRomaniaForestMacro() {
  if (cachedWorldBankMacro) return cachedWorldBankMacro;

  const url = "https://api.worldbank.org/v2/country/ROU/indicator/AG.LND.FRST.ZS?format=json&per_page=50";
  try {
    const resp = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return null;
    const payload = await resp.json();
    const rows = Array.isArray(payload?.[1]) ? payload[1] : [];
    const series = rows
      .filter((r) => r.value !== null && r.value !== undefined)
      .map((r) => ({ year: Number(r.date), pct: Number(r.value) }))
      .sort((a, b) => a.year - b.year);

    if (!series.length) return null;
    const latest = series[series.length - 1];
    const earliest = series[0];
    cachedWorldBankMacro = {
      latestYear: latest.year,
      latestPct: Number(latest.pct.toFixed(2)),
      deltaPct: Number((latest.pct - earliest.pct).toFixed(2)),
      baselineYear: earliest.year,
      series
    };
    return cachedWorldBankMacro;
  } catch {
    return null;
  }
}

export async function fetchRegionalWildfires() {
  if (cachedWildfires) return cachedWildfires;

  const url =
    "https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=all&days=365&bbox=19.5,43.2,30.5,48.6";
  try {
    const resp = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(5500) });
    if (!resp.ok) return { events: [], available: false };
    const payload = await resp.json();
    const raw = Array.isArray(payload?.events) ? payload.events : [];
    const events = raw
      .map((ev) => {
        const g = Array.isArray(ev.geometry) && ev.geometry.length ? ev.geometry[ev.geometry.length - 1] : null;
        if (!g || !Array.isArray(g.coordinates) || g.coordinates.length < 2) return null;
        return {
          id: ev.id,
          title: ev.title || "Satellite Wildfire Alert",
          date: String(g.date || "").slice(0, 10),
          lon: Number(g.coordinates[0]),
          lat: Number(g.coordinates[1]),
          status: ev.closed ? "Closed" : "Active"
        };
      })
      .filter(Boolean);

    cachedWildfires = { events, available: true };
    return cachedWildfires;
  } catch {
    return { events: [], available: false };
  }
}
