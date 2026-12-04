// P2 workstream A ingest tests. Run: node --test tests/world/ingest.test.mjs
// All art is synthetic flat art generated in-test (pure-JS PNG encoder,
// no dependency): no real or copyrighted character is used anywhere.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ingest, IngestError, canonicalStringify } from "../../src/world/ingest.mjs";
import { validateRig } from "../../src/rig/validate.mjs";
import { validateScene } from "../../src/scene/validate.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const CLI = new URL("../../src/world/ingest-cli.mjs", import.meta.url).pathname;
const loadManifest = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));

// ---- minimal pure-JS PNG encoder (8-bit RGBA, filter 0) ----
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
function makePng(w, h, px) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = px(x, y);
      raw.writeUInt8(r, y * (1 + w * 4) + 1 + x * 4);
      raw.writeUInt8(g, y * (1 + w * 4) + 1 + x * 4 + 1);
      raw.writeUInt8(b, y * (1 + w * 4) + 1 + x * 4 + 2);
      raw.writeUInt8(a, y * (1 + w * 4) + 1 + x * 4 + 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
// Synthetic flat character: amber head, teal body, transparent background.
const figurePx = (headRgb, bodyRgb) => (x, y) => {
  if (inRect(x, y, 40, 10, 80, 60)) return [...headRgb, 255];
  if (inRect(x, y, 30, 70, 90, 190)) return [...bodyRgb, 255];
  return [0, 0, 0, 0];
};
const flatFigure = (headRgb = [232, 163, 61], bodyRgb = [42, 127, 127]) => makePng(120, 200, figurePx(headRgb, bodyRgb));
// Chroma sheet for the legacy path: solid green bg, narrow neck, wide body.
const sheetPx = (withNeck) => (x, y) => {
  if (withNeck && inRect(x, y, 30, 10, 70, 59)) return [30, 60, 160, 255]; // head
  if (withNeck && inRect(x, y, 45, 60, 55, 74)) return [30, 60, 160, 255]; // neck
  if (withNeck && inRect(x, y, 20, 75, 80, 190)) return [180, 40, 40, 255]; // body
  if (!withNeck && inRect(x, y, 20, 10, 80, 190)) return [30, 60, 160, 255]; // no narrowing
  return [0, 177, 64, 255]; // #00B140 green
};
const sheet = (withNeck) => makePng(100, 200, sheetPx(withNeck));

function setup(manifestName, files) {
  const dir = mkdtempSync(join(tmpdir(), "hme-ingest-test-"));
  for (const [name, buf] of Object.entries(files)) writeFileSync(join(dir, name), buf);
  const manifest = loadManifest(manifestName);
  return { dir, manifest, out: join(dir, "out") };
}
const expectCode = (fn, code, path) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof IngestError, `expected IngestError, got ${err}`);
    assert.equal(err.code, code, `expected ${code}, got ${err.code} ${err.path} ${err.message}`);
    assert.equal(err.path, path, `expected path ${path}, got ${err.path}`);
    return;
  }
  assert.fail(`expected ${code} at ${path}, ingest succeeded`);
};

test("happy production path: rig + scene validate, hashes recorded, neck pivot in scene px", () => {
  const { dir, manifest, out } = setup("happy-production.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure([200, 120, 40], [40, 90, 120]),
    "three-quarter-right.png": flatFigure([210, 140, 50], [50, 100, 110]),
    "profile.png": flatFigure([190, 110, 30], [60, 110, 100]),
  });
  const { rig, scene, report, outputHash } = ingest(manifest, { outDir: out, manifestDir: dir });
  assert.match(outputHash, /^[0-9a-f]{64}$/);
  assert.equal(report.outputHash, outputHash);
  assert.deepEqual(validateRig(rig).errors, []);
  assert.deepEqual(validateScene(scene).errors, []);
  assert.equal(rig.schema, "hme.rig/1.0");
  assert.equal(rig.meta.id, "pip-rig");
  assert.deepEqual(rig.parts, [{ id: "figure", kind: "body", node: "pip-front" }]);
  // Box: 120x200 at scale 1, centred in 1920x1080 -> x 900, y 440.
  // Neck (0.5, 0.3) -> (960, 500); sockets (0.3/0.7, 0.42) -> (936/984, 524).
  const neck = rig.joints.find((j) => j.id === "neck");
  assert.deepEqual(neck.pivot, { x: 960, y: 500 });
  assert.deepEqual(rig.joints.find((j) => j.id === "shoulder-left").pivot, { x: 936, y: 524 });
  assert.equal(scene.nodes.length, 4);
  assert.equal(scene.meta.id, "scene-pip");
  assert.equal(report.assets.length, 4);
  for (const a of report.assets) {
    assert.match(a.sha256, /^[0-9a-f]{64}$/);
    assert.equal(a.sha256, createHash("sha256").update(readFileSync(join(out, a.uri))).digest("hex"));
    assert.ok(existsSync(join(out, a.uri)));
  }
  const manifestHash = createHash("sha256").update(canonicalStringify(
    [...report.assets].sort((a, b) => a.slot.localeCompare(b.slot))
      .map((a) => ({ slot: a.slot, uri: a.uri, sha256: a.sha256, kind: a.kind })),
  ), "utf8").digest("hex");
  assert.equal(report.manifestHash, manifestHash);
  assert.equal(report.measurements.source, "manifest");
  assert.equal(report.measurements.eyes, null);
  assert.match(report.measurements.eyesReason, /no eye detector/);
  assert.ok(existsSync(join(out, "rig.json")));
  assert.ok(existsSync(join(out, "scene.json")));
  assert.ok(existsSync(join(out, "manifest.json")));
});

test("deterministic: same inputs -> same output hash and identical rig/scene bytes", () => {
  const files = {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  };
  const a = setup("happy-production.json", files);
  const b = setup("happy-production.json", files);
  const ra = ingest(a.manifest, { outDir: a.out, manifestDir: a.dir });
  const rb = ingest(b.manifest, { outDir: b.out, manifestDir: b.dir });
  assert.equal(ra.outputHash, rb.outputHash);
  assert.equal(readFileSync(join(a.out, "rig.json"), "utf8"), readFileSync(join(b.out, "rig.json"), "utf8"));
  assert.equal(readFileSync(join(a.out, "scene.json"), "utf8"), readFileSync(join(b.out, "scene.json"), "utf8"));
});

test("missing view fails with INGEST_VIEW_MISSING, no default substituted", () => {
  const { dir, manifest, out } = setup("missing-view.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_VIEW_MISSING", "/views/profile");
});

test("fully-opaque PNG fails with INGEST_BAD_ALPHA", () => {
  const { dir, manifest, out } = setup("bad-alpha.json", {
    "front.png": makePng(120, 200, () => [232, 163, 61, 255]),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_BAD_ALPHA", "/views/front/file");
});

test("fully-transparent PNG fails with INGEST_BAD_ALPHA", () => {
  const { dir, manifest, out } = setup("bad-alpha.json", {
    "front.png": makePng(120, 200, () => [0, 0, 0, 0]),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_BAD_ALPHA", "/views/front/file");
});

test("production front without neck/sockets fails with INGEST_UNMEASURED_SOCKET", () => {
  const { dir, manifest, out } = setup("unmeasured-socket.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_UNMEASURED_SOCKET", "/views/front/neck");
});

test("missing asset file fails with INGEST_MISSING_ASSET", () => {
  const { dir, manifest, out } = setup("happy-production.json", {
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_MISSING_ASSET", "/views/front/file");
});

test("pivot outside 0..1 fails with INGEST_BAD_PIVOT", () => {
  const { dir, manifest, out } = setup("happy-production.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  manifest.views.front.pivot = { x: 1.5, y: 0.5 };
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_BAD_PIVOT", "/views/front/pivot");
});

test("SVG views pass; a full-bleed opaque SVG rect fails with INGEST_BAD_ALPHA", () => {
  const svg = readFileSync(new URL("figure.svg", FX), "utf8");
  const { dir, manifest, out } = setup("svg.json", { "figure.svg": svg });
  const { rig, scene } = ingest(manifest, { outDir: out, manifestDir: dir });
  assert.deepEqual(validateRig(rig).errors, []);
  assert.deepEqual(validateScene(scene).errors, []);
  assert.equal(scene.nodes[0].props.src, "assets/front.svg");

  const badSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="200" viewBox="0 0 120 200"><rect x="0" y="0" width="120" height="200" fill="#ffffff"/><rect x="40" y="10" width="40" height="50" fill="#e8a33d"/></svg>`;
  const bad = setup("svg.json", {});
  writeFileSync(join(bad.dir, "figure.svg"), badSvg);
  expectCode(() => ingest(bad.manifest, { outDir: bad.out, manifestDir: bad.dir }), "INGEST_BAD_ALPHA", "/views/front/file");
});

test("legacy chroma path: cutout measures neck + sockets, head/body split, null eyes with reason", () => {
  const { dir, manifest, out } = setup("legacy.json", {
    "sheet-front.png": sheet(true),
    "sheet-three-quarter-left.png": sheet(true),
    "sheet-three-quarter-right.png": sheet(true),
    "sheet-profile.png": sheet(true),
  });
  const { rig, scene, report } = ingest(manifest, { outDir: out, manifestDir: dir });
  assert.deepEqual(validateRig(rig).errors, []);
  assert.deepEqual(validateScene(scene).errors, []);
  assert.equal(report.measurements.source, "cutout");
  assert.equal(report.measurements.cutout.chroma, "green");
  assert.equal(report.measurements.cutout.neck_y, 60);
  assert.deepEqual(report.measurements.cutout.sockets_px, { left: { x: 20, y: 81 }, right: { x: 80, y: 81 } });
  assert.equal(report.measurements.eyes, null);
  assert.match(report.measurements.eyesReason, /alpha alone cannot tell an eye/);
  assert.deepEqual(rig.parts.map((p) => p.id), ["head", "body"]);
  assert.deepEqual(rig.joints.map((j) => j.id), ["neck", "shoulder-left", "shoulder-right"]);
  // Figure bbox x20..80 (w 61), y10..190 (h 181); neck_y 60 -> y frac 50/181.
  // Box 100x200 centred -> x 910, y 440; neck pivot y = 440 + round(50/181*200) = 495.
  assert.equal(rig.joints.find((j) => j.id === "neck").pivot.y, 495);
  assert.ok(scene.nodes.some((n) => n.id === "pip-head-front"));
  assert.ok(scene.nodes.some((n) => n.id === "pip-body-front"));
  assert.ok(report.assets.some((a) => a.slot === "head-front"));
  assert.ok(report.assets.some((a) => a.slot === "body-front"));
});

test("legacy sheet with no neck split fails with INGEST_UNMEASURED_SOCKET", () => {
  const { dir, manifest, out } = setup("legacy.json", {
    "sheet-front.png": sheet(false),
    "sheet-three-quarter-left.png": sheet(true),
    "sheet-three-quarter-right.png": sheet(true),
    "sheet-profile.png": sheet(true),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_UNMEASURED_SOCKET", "/views/front/neck");
});

test("vtracer path fails loudly when no vtracer is installed", () => {
  const { dir, manifest, out } = setup("trace.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  expectCode(() => ingest(manifest, { outDir: out, manifestDir: dir }), "INGEST_TRACE_UNAVAILABLE", "/source");
});

test("CLI: happy manifest exits 0 with JSON summary; missing-view manifest exits 1 with the code", () => {
  const good = setup("happy-production.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
    "profile.png": flatFigure(),
  });
  const goodManifest = join(good.dir, "manifest.json");
  writeFileSync(goodManifest, JSON.stringify(good.manifest));
  const ok = spawnSync("node", [CLI, goodManifest, "--out-dir", good.out], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const summary = JSON.parse(ok.stdout);
  assert.equal(summary.ok, true);
  assert.match(summary.outputHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(summary.assets, ["body-front", "body-profile", "body-threeQuarterLeft", "body-threeQuarterRight"]);

  const bad = setup("missing-view.json", {
    "front.png": flatFigure(),
    "three-quarter-left.png": flatFigure(),
    "three-quarter-right.png": flatFigure(),
  });
  const badManifest = join(bad.dir, "manifest.json");
  writeFileSync(badManifest, JSON.stringify(bad.manifest));
  const failRun = spawnSync("node", [CLI, badManifest, "--out-dir", bad.out], { encoding: "utf8" });
  assert.equal(failRun.status, 1);
  assert.match(failRun.stderr, /INGEST_VIEW_MISSING \/views\/profile/);
});
