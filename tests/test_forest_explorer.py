"""Automated math, risk scoring, structure, and hygiene tests for Forest-Explorer v2.0."""

import math
import re
import unittest
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
DOCS_DIR = REPO_ROOT / "docs"


def lat_lon_to_tile(lat: float, lon: float, z: int) -> tuple[int, int]:
    n = 2 ** z
    clamped = max(-85.05112878, min(85.05112878, lat))
    x = math.floor(((lon + 180.0) / 360.0) * n)
    rad = math.radians(clamped)
    y = math.floor(((1.0 - math.log(math.tan(rad) + 1.0 / math.cos(rad)) / math.pi) / 2.0) * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


def pixel_area_ha(lat: float, z: int, tile_size: int = 512) -> float:
    px_m = (40075016.686 * math.cos(math.radians(lat))) / (tile_size * (2 ** z))
    return (px_m * px_m) / 10000.0


def compute_erosion_risk(elevation: float, slope_deg: float, loss_ha: float, recent_ha: float) -> tuple[int, str]:
    area = min(50.0, (math.log1p(max(0.0, loss_ha)) / math.log1p(120.0)) * 50.0)
    recency = (max(0.0, min(1.0, recent_ha / loss_ha)) * 20.0) if loss_ha > 0.01 else 0.0
    alt = max(0.0, min(1.0, (elevation - 600.0) / 700.0)) * 15.0
    slope = max(0.0, min(1.0, (slope_deg - 5.0) / 20.0)) * 15.0
    score = round(max(0.0, min(100.0, area + recency + alt + slope)))
    if score >= 70:
        band = "Critical"
    elif score >= 50:
        band = "High"
    elif score >= 30:
        band = "Moderate"
    else:
        band = "Low"
    return score, band


class ForestExplorerTests(unittest.TestCase):
    def test_mercator_tile_math_and_pixel_area(self):
        tx, ty = lat_lon_to_tile(47.65, 24.75, 10)
        self.assertEqual((tx, ty), (582, 357))
        ha = pixel_area_ha(47.65, 10, 512)
        # At 47.65N zoom 10 with 512px tile, ground pixel is ~51.5m (~0.265 ha)
        self.assertGreater(ha, 0.20)
        self.assertLess(ha, 0.35)

    def test_erosion_risk_model_bounds_and_monotonicity(self):
        low_score, low_band = compute_erosion_risk(420, 3.0, 2.0, 0.0)
        high_score, high_band = compute_erosion_risk(1420, 28.0, 140.0, 120.0)
        self.assertEqual(low_band, "Low")
        self.assertEqual(high_band, "Critical")
        self.assertGreaterEqual(low_score, 0)
        self.assertLessEqual(high_score, 100)
        self.assertGreater(high_score, low_score)

    def test_lowland_clearcut_not_low_risk(self):
        old_score, old_band = compute_erosion_risk(150, 1.0, 150.0, 0.0)
        recent_score, recent_band = compute_erosion_risk(150, 1.0, 150.0, 150.0)
        self.assertGreaterEqual(old_score, 50)
        self.assertEqual(old_band, "High")
        self.assertGreaterEqual(recent_score, 70)
        self.assertEqual(recent_band, "Critical")

    def test_hansen_version_to_max_year_mapping(self):
        def parse_max_year(ver: str) -> int:
            m = re.match(r"^v1\.(\d+)", ver.strip(), re.IGNORECASE)
            if not m:
                return 2025
            cand = 2012 + int(m.group(1))
            return cand if 2020 <= cand <= 2099 else 2025

        self.assertEqual(parse_max_year("v1.13"), 2025)
        self.assertEqual(parse_max_year("v1.14"), 2026)
        self.assertEqual(parse_max_year("v1.15"), 2027)

    def test_required_modules_and_workflow_present(self):
        required = [
            DOCS_DIR / "index.html",
            DOCS_DIR / "styles.css",
            DOCS_DIR / "src" / "app.js",
            DOCS_DIR / "src" / "api" / "gfwTiles.js",
            DOCS_DIR / "src" / "api" / "elevationApi.js",
            DOCS_DIR / "src" / "api" / "contextApis.js",
            DOCS_DIR / "src" / "api" / "sentinelApi.js",
            DOCS_DIR / "src" / "api" / "protectedAreasApi.js",
            DOCS_DIR / "src" / "engine" / "riskEngine.js",
            DOCS_DIR / "src" / "ui" / "charts.js",
            DOCS_DIR / "src" / "ui" / "mapView.js",
            DOCS_DIR / "src" / "ui" / "sentinelCompare.js",
            REPO_ROOT / ".github" / "workflows" / "deploy.yml",
            REPO_ROOT / "LICENSE",
        ]
        for p in required:
            self.assertTrue(p.exists(), f"Missing required file: {p.relative_to(REPO_ROOT)}")

        gfw_js = (DOCS_DIR / "src" / "api" / "gfwTiles.js").read_text(encoding="utf-8")
        map_js = (DOCS_DIR / "src" / "ui" / "mapView.js").read_text(encoding="utf-8")
        s2_js = (DOCS_DIR / "src" / "api" / "sentinelApi.js").read_text(encoding="utf-8")
        pa_js = (DOCS_DIR / "src" / "api" / "protectedAreasApi.js").read_text(encoding="utf-8")
        html = (DOCS_DIR / "index.html").read_text(encoding="utf-8")
        self.assertIn("samplePixelAtLatLon", gfw_js)
        self.assertIn("detectLatestGfwDataset", gfw_js)
        self.assertIn("data-api.globalforestwatch.org/dataset/umd_tree_cover_loss/latest", gfw_js)
        self.assertIn("normalizeLon", gfw_js)
        self.assertIn("normalizeBbox", gfw_js)
        self.assertIn("MAX_CACHED_TILES", gfw_js)
        self.assertIn("dataspace.copernicus.eu/browser/", map_js)
        self.assertIn("fe-loss-tile", map_js)
        self.assertIn("planetarycomputer.microsoft.com/api/stac/v1/search", s2_js)
        self.assertIn("getUTCFullYear", s2_js)
        self.assertIn("data-gis.unep-wcmc.org", pa_js)
        self.assertIn("range-loss-opacity", html)
        self.assertIn("toggle-pa-layer", html)
        self.assertIn("Peak Loss Yr", html)
        self.assertIn("sentinel-dialog", html)
        self.assertIn('integrity="sha256-', html)
        self.assertIn("<main", html)
        self.assertIn('<meta name="description"', html)
        self.assertIn('<link rel="icon"', html)

        wf = (REPO_ROOT / ".github" / "workflows" / "deploy.yml").read_text(encoding="utf-8")
        self.assertIn("path: ./docs", wf)
        self.assertIn("unittest", wf)
        self.assertNotIn("npm run build", wf)

    def test_no_dead_api_legacy_strings_secrets_or_sparkles(self):
        banned = [
            re.compile(r"zebra[h]ack", re.IGNORECASE),
            re.compile(r"tema4-[t]w", re.IGNORECASE),
            re.compile(r"proiect-final-[A]DCezar", re.IGNORECASE),
            re.compile(r"AIza[S]y[0-9A-Za-z_-]{12,}"),
            re.compile(r"sk-[p]roj-[0-9A-Za-z_-]{12,}"),
        ]
        exts = {".html", ".css", ".js", ".yml", ".md", ".py"}
        for path in REPO_ROOT.rglob("*"):
            if not path.is_file() or ".git" in path.parts or "__pycache__" in path.parts:
                continue
            if path.suffix.lower() in exts:
                text = path.read_text(encoding="utf-8", errors="replace")
                for pat in banned:
                    self.assertIsNone(pat.search(text), f"Legacy/banned match in {path.relative_to(REPO_ROOT)}")
            if path.suffix.lower() in {".html", ".css", ".js"}:
                text = path.read_text(encoding="utf-8", errors="replace")
                self.assertNotIn("\u2726", text, f"Sparkle glyph forbidden in {path.name}")
                self.assertNotIn("\u2728", text, f"Sparkles emoji forbidden in {path.name}")

    def test_screenshots_have_zero_metadata(self):
        assets_dir = DOCS_DIR / "assets"
        if not assets_dir.exists():
            return
        for png in assets_dir.glob("*.png"):
            with Image.open(png) as im:
                self.assertEqual(len(im.getexif()), 0, f"EXIF metadata in {png.name}")
                self.assertEqual(dict(im.info), {}, f"PNG metadata in {png.name}")


if __name__ == "__main__":
    unittest.main()
