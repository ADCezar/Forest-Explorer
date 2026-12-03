/**
 * Native <dialog> Sentinel-2 Before/After Time-Lapse Comparator.
 */

import {
  SENTINEL_MAX_YEAR,
  SENTINEL_MIN_YEAR,
  SENTINEL_PERIODS,
  buildSentinelImageUrl,
  buildSpotBbox,
  searchSentinelScenes
} from "../api/sentinelApi.js";

function sentinel2ExternalUrl(lat, lon) {
  return `https://dataspace.copernicus.eu/browser/?zoom=15&lat=${lat.toFixed(5)}&lng=${lon.toFixed(5)}&datasetId=S2_L2A_CDAS&layerId=1_TRUE_COLOR&cloudCoverage=25`;
}

function setupLightDismissFallback(dialogEl) {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const isOutside = (ev) => {
    const r = dialogEl.getBoundingClientRect();
    return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialogEl.addEventListener("pointerdown", (ev) => {
    pressedOutside = isOutside(ev);
  });
  dialogEl.addEventListener("pointerup", (ev) => {
    if (pressedOutside && isOutside(ev)) dialogEl.close();
  });
}

function populateYearAndPeriod(yearSel, periodSel) {
  yearSel.innerHTML = "";
  for (let y = SENTINEL_MAX_YEAR; y >= SENTINEL_MIN_YEAR; y--) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    yearSel.appendChild(opt);
  }
  periodSel.innerHTML = "";
  for (const p of SENTINEL_PERIODS) {
    const opt = document.createElement("option");
    opt.value = p.value;
    opt.textContent = p.label;
    periodSel.appendChild(opt);
  }
}

function syncRadioGroup(groupEl, activeAttr, activeVal) {
  if (!groupEl) return;
  groupEl.querySelectorAll("[role='radio']").forEach((btn) => {
    const isMatch = btn.dataset[activeAttr] === String(activeVal);
    btn.classList.toggle("active", isMatch);
    btn.setAttribute("aria-checked", isMatch ? "true" : "false");
  });
}

function wireRadioGroup(groupEl, attrName, onSelect) {
  if (!groupEl) return;
  const btns = Array.from(groupEl.querySelectorAll("[role='radio']"));
  btns.forEach((btn, idx) => {
    btn.addEventListener("click", () => onSelect(btn.dataset[attrName]));
    btn.addEventListener("keydown", (ev) => {
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      ev.preventDefault();
      const next = (idx + (ev.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length;
      btns[next].focus();
      btns[next].click();
    });
  });
}

export function createSentinelComparator(dialogEl) {
  if (!dialogEl) {
    return { open: () => {} };
  }

  setupLightDismissFallback(dialogEl);

  const elTitle = document.getElementById("s2-dialog-title");
  const elSub = document.getElementById("s2-dialog-sub");
  const elExtLink = document.getElementById("s2-ext-copernicus");
  const btnClose = document.getElementById("s2-btn-close");
  const stageEl = document.getElementById("s2-stage");
  const splitRange = document.getElementById("s2-split-range");
  const pinToggle = document.getElementById("s2-toggle-pin");

  const bandGroup = document.getElementById("s2-band-group");
  const radiusGroup = document.getElementById("s2-radius-group");
  const viewGroup = document.getElementById("s2-view-group");

  const sides = {
    A: {
      yearSel: document.getElementById("s2-year-a"),
      periodSel: document.getElementById("s2-period-a"),
      sceneSel: document.getElementById("s2-scene-a"),
      img: document.getElementById("s2-img-a"),
      badge: document.getElementById("s2-badge-a"),
      loader: document.getElementById("s2-loader-a"),
      emptyBox: document.getElementById("s2-empty-a"),
      scenes: [],
      selectedIdx: 0,
      reqId: 0
    },
    B: {
      yearSel: document.getElementById("s2-year-b"),
      periodSel: document.getElementById("s2-period-b"),
      sceneSel: document.getElementById("s2-scene-b"),
      img: document.getElementById("s2-img-b"),
      badge: document.getElementById("s2-badge-b"),
      loader: document.getElementById("s2-loader-b"),
      emptyBox: document.getElementById("s2-empty-b"),
      scenes: [],
      selectedIdx: 0,
      reqId: 0
    }
  };

  populateYearAndPeriod(sides.A.yearSel, sides.A.periodSel);
  populateYearAndPeriod(sides.B.yearSel, sides.B.periodSel);

  const footnoteEl = document.getElementById("s2-footnote");
  if (footnoteEl) {
    footnoteEl.textContent = `Source: Copernicus Sentinel-2 L2A (10m) via Microsoft Planetary Computer STAC (June 2015–${SENTINEL_MAX_YEAR}). Captures are auto-sorted by lowest cloud cover and full tile coverage; switch capture dates above if a local cloud sits over the target.`;
  }

  const state = {
    lat: 47.65,
    lon: 24.75,
    radiusKm: 3,
    bandMode: "visual",
    viewMode: "slider",
    splitPct: 50
  };

  function setSplit(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 50));
    state.splitPct = clamped;
    stageEl.style.setProperty("--split", `${clamped}%`);
    if (Number(splitRange.value) !== Math.round(clamped)) {
      splitRange.value = String(Math.round(clamped));
    }
  }

  function showSideEmpty(which, msg, allowRetry = false) {
    const s = sides[which];
    s.loader.classList.add("hidden");
    s.img.removeAttribute("src");
    s.img.classList.add("hidden");
    s.badge.textContent = `${which === "A" ? "Before" : "After"} · No image`;
    s.emptyBox.innerHTML = "";
    const p = document.createElement("span");
    p.textContent = msg;
    s.emptyBox.appendChild(p);
    if (allowRetry) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ghost-btn";
      btn.textContent = "Retry";
      btn.addEventListener("click", () => loadSide(which));
      s.emptyBox.appendChild(btn);
    }
    s.emptyBox.classList.remove("hidden");
  }

  function hasExcessiveNodata(imgEl) {
    try {
      const c = document.createElement("canvas");
      c.width = 24;
      c.height = 24;
      const ctx = c.getContext("2d");
      ctx.drawImage(imgEl, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      let dark = 0;
      const total = 24 * 24;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 20 || data[i] + data[i + 1] + data[i + 2] <= 12) {
          dark++;
        }
      }
      return dark / total > 0.35;
    } catch {
      return false;
    }
  }

  function renderSelectedScene(which, autoFallback = false) {
    const s = sides[which];
    const scene = s.scenes[s.selectedIdx];
    if (!scene) {
      showSideEmpty(which, "No cloud-free Sentinel-2 capture found for this period — try Summer or another month.");
      return;
    }

    const reqId = s.reqId;
    const bbox = buildSpotBbox(state.lat, state.lon, state.radiusKm);
    const url = buildSentinelImageUrl(scene.id, scene.date, bbox, state.bandMode, 512);
    const labelPrefix = which === "A" ? "Before" : "After";

    s.emptyBox.classList.add("hidden");
    s.loader.classList.remove("hidden");
    s.badge.textContent = `${labelPrefix} · ${scene.date} (${scene.cloudPct}% clouds)`;

    const tmp = new Image();
    tmp.crossOrigin = "anonymous";
    tmp.onload = () => {
      if (s.reqId !== reqId) return;
      if (autoFallback && hasExcessiveNodata(tmp) && s.selectedIdx + 1 < s.scenes.length) {
        s.selectedIdx += 1;
        s.sceneSel.value = String(s.selectedIdx);
        renderSelectedScene(which, true);
        return;
      }
      s.img.src = url;
      s.img.alt = `${labelPrefix} Sentinel-2 L2A (${scene.date}, ${scene.cloudPct}% cloud cover)`;
      s.img.classList.remove("hidden");
      s.loader.classList.add("hidden");
    };
    tmp.onerror = () => {
      if (s.reqId !== reqId) return;
      showSideEmpty(which, "Failed to render Sentinel-2 crop.", true);
    };
    tmp.src = url;
  }

  async function loadSide(which) {
    const s = sides[which];
    const reqId = ++s.reqId;
    const year = Number(s.yearSel.value);
    const period = s.periodSel.value;

    s.emptyBox.classList.add("hidden");
    s.loader.classList.remove("hidden");
    s.sceneSel.innerHTML = '<option value="">Searching captures...</option>';
    s.sceneSel.disabled = true;

    try {
      const scenes = await searchSentinelScenes(state.lat, state.lon, year, period, state.radiusKm);
      if (s.reqId !== reqId) return;

      s.scenes = scenes;
      s.selectedIdx = 0;
      s.sceneSel.innerHTML = "";

      if (!scenes.length) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "No captures found";
        s.sceneSel.appendChild(opt);
        showSideEmpty(which, "No cloud-free Sentinel-2 capture found for this period — try Summer or another month.");
        return;
      }

      scenes.forEach((sc, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        const edgeWarn = sc.coversBbox ? "" : " · edge";
        opt.textContent = `${sc.date} · ${sc.cloudPct}% clouds${edgeWarn}`;
        s.sceneSel.appendChild(opt);
      });
      s.sceneSel.disabled = false;
      s.sceneSel.value = "0";
      renderSelectedScene(which, true);
    } catch {
      if (s.reqId !== reqId) return;
      s.scenes = [];
      s.sceneSel.innerHTML = '<option value="">STAC query failed</option>';
      showSideEmpty(which, "Planetary Computer STAC request timed out.", true);
    }
  }

  // Event wiring
  btnClose.addEventListener("click", () => dialogEl.close());

  for (const which of ["A", "B"]) {
    const s = sides[which];
    s.yearSel.addEventListener("change", () => loadSide(which));
    s.periodSel.addEventListener("change", () => loadSide(which));
    s.sceneSel.addEventListener("change", () => {
      s.selectedIdx = Math.max(0, Number(s.sceneSel.value) || 0);
      s.reqId++;
      renderSelectedScene(which);
    });
  }

  wireRadioGroup(bandGroup, "band", (val) => {
    if (val === state.bandMode) return;
    state.bandMode = val;
    syncRadioGroup(bandGroup, "band", val);
    sides.A.reqId++;
    sides.B.reqId++;
    if (sides.A.scenes.length) renderSelectedScene("A");
    if (sides.B.scenes.length) renderSelectedScene("B");
  });

  wireRadioGroup(radiusGroup, "radius", (val) => {
    const km = Number(val);
    if (!Number.isFinite(km) || km === state.radiusKm) return;
    state.radiusKm = km;
    syncRadioGroup(radiusGroup, "radius", val);
    elSub.textContent = `${state.lat.toFixed(5)}°N, ${state.lon.toFixed(5)}°E · ${km * 2}×${km * 2} km window`;
    loadSide("A");
    loadSide("B");
  });

  wireRadioGroup(viewGroup, "view", (val) => {
    state.viewMode = val;
    syncRadioGroup(viewGroup, "view", val);
    stageEl.classList.toggle("is-side-by-side", val === "side");
  });

  pinToggle.addEventListener("change", () => {
    stageEl.classList.toggle("hide-pin", !pinToggle.checked);
  });

  splitRange.addEventListener("input", () => setSplit(splitRange.value));

  let draggingSplit = false;
  const updateSplitFromPointer = (ev) => {
    const rect = stageEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((ev.clientX - rect.left) / rect.width) * 100;
    setSplit(pct);
  };
  stageEl.addEventListener("pointerdown", (ev) => {
    if (state.viewMode !== "slider" || ev.target === splitRange) return;
    draggingSplit = true;
    stageEl.setPointerCapture?.(ev.pointerId);
    updateSplitFromPointer(ev);
  });
  stageEl.addEventListener("pointermove", (ev) => {
    if (!draggingSplit || state.viewMode !== "slider") return;
    updateSplitFromPointer(ev);
  });
  stageEl.addEventListener("pointerup", () => {
    draggingSplit = false;
  });
  stageEl.addEventListener("pointercancel", () => {
    draggingSplit = false;
  });

  function open({ lat, lon, title = "Sentinel-2 Time-Lapse Comparator", peakYear = null } = {}) {
    state.lat = Number(lat) || 47.65;
    state.lon = Number(lon) || 24.75;

    const beforeYear =
      peakYear && peakYear >= 2016 && peakYear <= SENTINEL_MAX_YEAR
        ? Math.max(SENTINEL_MIN_YEAR, peakYear - 1)
        : 2016;
    const afterYear = SENTINEL_MAX_YEAR;

    elTitle.textContent = `Sentinel-2 Time-Lapse — ${title}`;
    elSub.textContent = `${state.lat.toFixed(5)}°N, ${state.lon.toFixed(5)}°E · ${state.radiusKm * 2}×${state.radiusKm * 2} km window`;
    elExtLink.href = sentinel2ExternalUrl(state.lat, state.lon);

    sides.A.yearSel.value = String(beforeYear);
    sides.A.periodSel.value = "summer";
    sides.B.yearSel.value = String(afterYear);
    sides.B.periodSel.value = "summer";

    setSplit(50);
    if (!dialogEl.open) {
      dialogEl.showModal();
    }
    loadSide("A");
    loadSide("B");
  }

  return { open };
}
