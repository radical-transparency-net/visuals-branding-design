import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  computeLayout,
  parseMapYaml,
  renderMapSvg,
  serializeMapYaml,
  validateMap,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..", "..");
const repoRoot = path.resolve(pkgRoot, "..", "..");

function resolvePythonCommand(): { cmd: string; baseArgs: string[] } {
  const candidates: Array<{ cmd: string; baseArgs: string[] }> = [
    { cmd: "py", baseArgs: ["-3.12"] },
    { cmd: "python3", baseArgs: [] },
    { cmd: "python", baseArgs: [] },
  ];
  for (const cand of candidates) {
    try {
      execFileSync(cand.cmd, [...cand.baseArgs, "-c", "import yaml"], {
        stdio: "ignore",
      });
      return cand;
    } catch {
      // try next
    }
  }
  throw new Error("Could not find a working Python interpreter with PyYAML for parity testing.");
}

interface PyDumpMap {
  stem: string;
  strict_ok: boolean;
  issues: Array<{ severity: string; code: string; message: string }>;
  width: number;
  height: number;
  origin_x: number;
  origin_y: number;
  stations: Record<string, { cx: number; cy: number; inner_r: number; outer_r: number }>;
  threads: Array<{
    path_d: string;
    dock_pt: [number, number];
    chevrons: Array<[number, number, number]>;
    bundle_id: string | null;
  }>;
  bundle_labels: Array<{
    id: string;
    text: string;
    count_text: string | null;
    angle_deg: number;
    x: number;
    y: number;
    pill_rect: [number, number, number, number] | null;
  }>;
  zones: Array<{
    id: string;
    points: Array<[number, number]>;
  }>;
}

const PY_DUMP_SCRIPT = `
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "src"))
from rt_plot.tokens import load_tokens
from rt_plot.model import load_map
from rt_plot.validate import validate_map

repo = Path(sys.argv[1])
tokens = load_tokens(repo / "cartography" / "tokens.json")
files = sorted((repo / "cartography" / "maps").glob("*.map.yaml")) + sorted((repo / "cartography" / "examples").glob("*.map.yaml"))
out = []
for f in files:
    spec = load_map(f, tokens)
    rep = validate_map(spec, tokens)
    lay = rep.layout
    out.append({
        "stem": f.name.replace(".map.yaml", ""),
        "strict_ok": rep.strict_ok,
        "issues": [{"severity": i.severity, "code": i.code, "message": i.message} for i in rep.issues],
        "width": lay.width,
        "height": lay.height,
        "origin_x": lay.origin_x,
        "origin_y": lay.origin_y,
        "stations": {
            nid: {"cx": sl.cx, "cy": sl.cy, "inner_r": sl.inner_r, "outer_r": sl.outer_r}
            for nid, sl in lay.stations.items()
        },
        "threads": [
            {
                "path_d": tl.path_d,
                "dock_pt": list(tl.dock_pt),
                "chevrons": [[ch.cx, ch.cy, ch.angle_deg] for ch in tl.chevrons],
                "bundle_id": tl.bundle_id,
            }
            for tl in lay.threads
        ],
        "bundle_labels": [
            {
                "id": bl.id,
                "text": bl.label.text,
                "count_text": bl.label.count_text,
                "angle_deg": bl.label.angle_deg,
                "x": bl.label.x,
                "y": bl.label.y,
                "pill_rect": list(bl.label.pill_rect) if bl.label.pill_rect else None,
            }
            for bl in lay.bundle_labels
        ],
        "zones": [
            {
                "id": str(zl.spec.get("id", "")),
                "points": [list(pt) for pt in zl.points],
            }
            for zl in lay.zones
        ],
    })
print(json.dumps(out))
`;

function collectMapFiles(): string[] {
  const dirs = [
    path.join(repoRoot, "cartography", "maps"),
    path.join(repoRoot, "cartography", "examples"),
  ];
  const files: string[] = [];
  for (const dir of dirs) {
    const entries = fs
      .readdirSync(dir)
      .filter((n) => n.endsWith(".map.yaml"))
      .sort()
      .map((n) => path.join(dir, n));
    files.push(...entries);
  }
  return files;
}

function assertPathClose(actual: string, expected: string, label: string): void {
  const tokRe = /[MLQ,]|-?\d+(?:\.\d+)?/g;
  const aTokens = actual.match(tokRe) ?? [];
  const eTokens = expected.match(tokRe) ?? [];
  assert.equal(aTokens.length, eTokens.length, `${label} token count mismatch:\n${actual}\nvs\n${expected}`);
  for (let i = 0; i < aTokens.length; i++) {
    const at = aTokens[i]!;
    const et = eTokens[i]!;
    if (/^-?\d/.test(at) && /^-?\d/.test(et)) {
      assert.ok(
        Math.abs(Number(at) - Number(et)) <= 0.02,
        `${label} numeric token[${i}] mismatch (${at} vs ${et}):\n${actual}\nvs\n${expected}`,
      );
    } else {
      assert.equal(at, et, `${label} command mismatch at [${i}]`);
    }
  }
}

describe("Python <-> TypeScript parity suite across all 14 canonical & example maps", () => {
  const py = resolvePythonCommand();
  const stdout = execFileSync(py.cmd, [...py.baseArgs, "-c", PY_DUMP_SCRIPT, repoRoot], {
    encoding: "utf-8",
  });
  const pyDumps = JSON.parse(stdout) as PyDumpMap[];
  const mapFiles = collectMapFiles();

  it("covers all 14 maps", () => {
    assert.equal(mapFiles.length, 14);
    assert.equal(pyDumps.length, 14);
  });

  for (let i = 0; i < mapFiles.length; i++) {
    const filePath = mapFiles[i]!;
    const pyData = pyDumps[i]!;

    it(`matches Python 1:1 on ${pyData.stem}`, () => {
      const yamlText = fs.readFileSync(filePath, "utf-8");
      const spec = parseMapYaml(yamlText);
      const report = validateMap(spec);

      assert.equal(report.strictOk, pyData.strict_ok, JSON.stringify(report.issues));
      assert.equal(report.strictOk, true);
      assert.ok(report.layout);
      const lay = report.layout;

      assert.equal(lay.width, pyData.width, `${pyData.stem} width`);
      assert.equal(lay.height, pyData.height, `${pyData.stem} height`);
      assert.ok(Math.abs(lay.originX - pyData.origin_x) < 0.05, `${pyData.stem} originX`);
      assert.ok(Math.abs(lay.originY - pyData.origin_y) < 0.05, `${pyData.stem} originY`);

      for (const [nid, pySt] of Object.entries(pyData.stations)) {
        const tsSt = lay.stations[nid];
        assert.ok(tsSt, `Missing station ${nid}`);
        assert.ok(Math.abs(tsSt.cx - pySt.cx) < 0.05, `${pyData.stem} ${nid}.cx`);
        assert.ok(Math.abs(tsSt.cy - pySt.cy) < 0.05, `${pyData.stem} ${nid}.cy`);
        assert.equal(tsSt.innerR, pySt.inner_r);
        assert.equal(tsSt.outerR, pySt.outer_r);
      }

      assert.equal(lay.threads.length, pyData.threads.length);
      for (let t = 0; t < pyData.threads.length; t++) {
        const pyTh = pyData.threads[t]!;
        const tsTh = lay.threads[t]!;
        assertPathClose(tsTh.pathD, pyTh.path_d, `${pyData.stem} thread[${t}].pathD`);
        assert.equal(tsTh.bundleId, pyTh.bundle_id, `${pyData.stem} thread[${t}].bundleId`);
        assert.ok(Math.abs(tsTh.dockPt[0] - pyTh.dock_pt[0]) < 0.05);
        assert.ok(Math.abs(tsTh.dockPt[1] - pyTh.dock_pt[1]) < 0.05);
        assert.equal(tsTh.chevrons.length, pyTh.chevrons.length, `${pyData.stem} thread[${t}] chevron count`);
        for (let c = 0; c < pyTh.chevrons.length; c++) {
          const [pcx, pcy, pang] = pyTh.chevrons[c]!;
          const tch = tsTh.chevrons[c]!;
          assert.ok(Math.abs(tch.cx - pcx) < 0.05);
          assert.ok(Math.abs(tch.cy - pcy) < 0.05);
          assert.ok(Math.abs(tch.angleDeg - pang) < 0.05);
        }
      }

      assert.equal(lay.bundleLabels.length, pyData.bundle_labels.length);
      for (let b = 0; b < pyData.bundle_labels.length; b++) {
        const pyBl = pyData.bundle_labels[b]!;
        const tsBl = lay.bundleLabels[b]!;
        assert.equal(tsBl.id, pyBl.id);
        assert.equal(tsBl.label.text, pyBl.text);
        assert.equal(tsBl.label.countText ?? null, pyBl.count_text);
        assert.ok(Math.abs(tsBl.label.angleDeg - pyBl.angle_deg) < 0.05);
        assert.ok(Math.abs(tsBl.label.x - pyBl.x) < 0.05);
        assert.ok(Math.abs(tsBl.label.y - pyBl.y) < 0.05);
      }

      assert.equal(lay.zones.length, pyData.zones.length);
      for (let z = 0; z < pyData.zones.length; z++) {
        const pyZ = pyData.zones[z]!;
        const tsZ = lay.zones[z]!;
        assert.equal(tsZ.points.length, pyZ.points.length);
        for (let p = 0; p < pyZ.points.length; p++) {
          assert.ok(Math.abs(tsZ.points[p]![0] - pyZ.points[p]![0]) < 0.05);
          assert.ok(Math.abs(tsZ.points[p]![1] - pyZ.points[p]![1]) < 0.05);
        }
      }

      // Render both themes cleanly
      for (const theme of ["light", "dark"] as const) {
        const svg = renderMapSvg(spec, { theme, layout: lay });
        assert.match(svg, /^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      }

      // Round-trip YAML serialization invariance
      const reserialized = serializeMapYaml(spec);
      const reparsed = parseMapYaml(reserialized);
      const lay2 = computeLayout(reparsed);
      assert.equal(lay2.width, lay.width, `${pyData.stem} round-trip width`);
      assert.equal(lay2.height, lay.height, `${pyData.stem} round-trip height`);
      assert.deepEqual(
        lay2.threads.map((t) => t.pathD),
        lay.threads.map((t) => t.pathD),
      );
    });
  }
});
