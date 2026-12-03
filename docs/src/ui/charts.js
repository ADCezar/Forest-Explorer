/**
 * Pure-SVG Analytics Charts:
 *   1. Annual Tree Cover Loss Bar Chart (2001-2025, ha/yr)
 *   2. Elevation Band Breakdown Donut Chart (>1000m / 800-1000m / <800m)
 *   3. World Bank National Forest Trend Sparkline
 */

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

export function renderAnnualLossChart(container, annualLossHa, fromYear, toYear, peakYear, maxYear = 2025) {
  container.innerHTML = "";
  const years = [];
  for (let y = 2001; y <= maxYear; y++) {
    years.push({ year: y, ha: Number(annualLossHa?.[y] || 0) });
  }

  const maxHa = Math.max(10, ...years.map((d) => d.ha));
  const W = 500;
  const H = 172;
  const padT = 8;
  const plotH = H - padT;

  const yAxis = document.createElement("div");
  yAxis.className = "fe-y-axis mono";
  yAxis.setAttribute("aria-hidden", "true");
  const ticks = 4;
  for (let i = ticks; i >= 0; i--) {
    const val = (maxHa * i) / ticks;
    const lbl = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${Math.round(val)}`;
    const span = document.createElement("span");
    span.textContent = lbl;
    yAxis.appendChild(span);
  }

  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    class: "fe-chart-svg",
    role: "img",
    "aria-label": `Annual tree cover loss from 2001 to ${maxYear}`
  });

  for (let i = 0; i <= ticks; i++) {
    const frac = i / ticks;
    const yPos = padT + plotH - frac * plotH;
    svg.appendChild(svgEl("line", { x1: 0, x2: W, y1: yPos, y2: yPos, class: "fe-grid-line" }));
  }

  const slotW = W / years.length;
  const barW = slotW * 0.68;
  const tooltip = document.createElement("div");
  tooltip.className = "fe-chart-tooltip hidden";

  const showTip = (d, idx) => {
    tooltip.textContent = `${d.year}: ${d.ha.toFixed(1)} ha lost`;
    tooltip.classList.remove("hidden");
    const rawPct = ((idx + 0.5) / years.length) * 100;
    const clampedPct = Math.max(12, Math.min(88, rawPct));
    tooltip.style.left = `${clampedPct}%`;
  };
  const hideTip = () => tooltip.classList.add("hidden");

  years.forEach((d, idx) => {
    const inWindow = d.year >= fromYear && d.year <= toYear;
    const barH = Math.max(d.ha > 0 ? 2 : 0, (d.ha / maxHa) * plotH);
    const x = idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;

    let cls = "fe-bar";
    if (!inWindow) {
      cls += " muted";
    } else if (d.year === peakYear && d.ha > 0) {
      cls += " peak";
    } else if (d.year >= 2021) {
      cls += " recent";
    } else {
      cls += " active";
    }

    const rect = svgEl("rect", {
      x: x.toFixed(1),
      y: y.toFixed(1),
      width: barW.toFixed(1),
      height: barH.toFixed(1),
      rx: 2,
      class: cls
    });

    const hit = svgEl("rect", {
      x: (idx * slotW).toFixed(1),
      y: padT,
      width: slotW.toFixed(1),
      height: plotH,
      fill: "transparent",
      tabindex: "0",
      role: "button",
      "aria-label": `${d.year}: ${d.ha.toFixed(1)} ha lost`,
      class: "fe-bar-hit"
    });

    hit.addEventListener("mouseenter", () => showTip(d, idx));
    hit.addEventListener("focus", () => showTip(d, idx));
    hit.addEventListener("click", () => showTip(d, idx));
    hit.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        showTip(d, idx);
      }
    });
    hit.addEventListener("mouseleave", hideTip);
    hit.addEventListener("blur", hideTip);

    svg.appendChild(rect);
    svg.appendChild(hit);
  });

  const xAxis = document.createElement("div");
  xAxis.className = "fe-x-axis mono";
  xAxis.setAttribute("aria-hidden", "true");
  const axisYears = [2001];
  for (let yr = 2005; yr <= maxYear - 2; yr += 5) {
    axisYears.push(yr);
  }
  axisYears.push(maxYear);
  for (const yr of axisYears) {
    const idx = yr - 2001;
    const span = document.createElement("span");
    span.textContent = String(yr);
    span.style.left = `${((idx + 0.5) / years.length) * 100}%`;
    xAxis.appendChild(span);
  }

  const plotArea = document.createElement("div");
  plotArea.className = "fe-chart-plot";
  plotArea.append(svg, tooltip);

  const frame = document.createElement("div");
  frame.className = "fe-chart-frame";
  frame.append(yAxis, plotArea, xAxis);

  const wrap = document.createElement("div");
  wrap.className = "fe-chart-wrap";
  wrap.appendChild(frame);
  container.appendChild(wrap);
}

export function renderElevationDonut(container, summary) {
  container.innerHTML = "";
  if (summary.terrainAvailable === false) {
    const empty = document.createElement("p");
    empty.className = "empty-note";
    empty.textContent = "Elevation breakdown unavailable (Open-Meteo DEM offline).";
    container.appendChild(empty);
    return;
  }
  const total = (summary.alpineCount || 0) + (summary.montaneCount || 0) + (summary.foothillCount || 0);
  if (total === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-note";
    empty.textContent = "No hotspot clusters detected in the selected window.";
    container.appendChild(empty);
    return;
  }

  const slices = [
    { label: "Alpine (>1000 m)", count: summary.alpineCount, color: "var(--coral)" },
    { label: "Montane (800-1000 m)", count: summary.montaneCount, color: "var(--amber)" },
    { label: "Foothill (<800 m)", count: summary.foothillCount, color: "var(--sage)" }
  ];

  const size = 180;
  const r = 64;
  const circ = 2 * Math.PI * r;
  const svg = svgEl("svg", {
    viewBox: `0 0 ${size} ${size}`,
    class: "fe-donut-svg",
    role: "img",
    "aria-label": "Hotspot distribution by elevation zone"
  });

  let offset = 0;
  for (const s of slices) {
    if (s.count <= 0) continue;
    const len = (s.count / total) * circ;
    const gap = slices.filter((x) => x.count > 0).length > 1 ? 3 : 0;
    const seg = svgEl("circle", {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: "none",
      stroke: s.color,
      "stroke-width": 16,
      "stroke-dasharray": `${Math.max(1, len - gap)} ${circ}`,
      "stroke-dashoffset": (-offset).toFixed(2),
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
      "stroke-linecap": "butt"
    });
    svg.appendChild(seg);
    offset += len;
  }

  const centerPct = `${summary.montaneSharePct}%`;
  svg.appendChild(svgEl("text", { x: size / 2, y: size / 2 - 2, "text-anchor": "middle", class: "fe-donut-val" }, centerPct));
  svg.appendChild(svgEl("text", { x: size / 2, y: size / 2 + 16, "text-anchor": "middle", class: "fe-donut-lbl" }, ">=800 m Share"));

  const legend = document.createElement("div");
  legend.className = "fe-donut-legend";
  for (const s of slices) {
    const pct = Math.round((s.count / total) * 100);
    const row = document.createElement("div");
    row.className = "fe-donut-row";
    const left = document.createElement("span");
    left.className = "fe-donut-key";
    const sw = document.createElement("span");
    sw.className = "fe-donut-swatch";
    sw.style.background = s.color;
    const txt = document.createElement("span");
    txt.textContent = s.label;
    left.append(sw, txt);

    const val = document.createElement("span");
    val.className = "mono fe-donut-num";
    val.textContent = `${s.count} (${pct}%)`;
    row.append(left, val);
    legend.appendChild(row);
  }

  const layout = document.createElement("div");
  layout.className = "fe-donut-layout";
  layout.append(svg, legend);
  container.appendChild(layout);
}

export function renderMacroSparkline(container, series) {
  container.innerHTML = "";
  if (!series || series.length < 2) return;

  const W = 120;
  const H = 26;
  const vals = series.map((d) => d.pct);
  const minV = Math.min(...vals) - 0.15;
  const maxV = Math.max(...vals) + 0.15;
  const span = Math.max(0.5, maxV - minV);

  const pts = series
    .map((d, i) => {
      const x = (i / (series.length - 1)) * (W - 4) + 2;
      const y = H - 3 - ((d.pct - minV) / span) * (H - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "fe-spark-svg", "aria-hidden": "true" });
  svg.appendChild(svgEl("polyline", { points: pts, fill: "none", stroke: "var(--sage)", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round" }));
  container.appendChild(svg);
}
