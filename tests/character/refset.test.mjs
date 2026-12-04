// SV-2: walk reference set with licences.
//
// Pass bar (BACKLOG.md, SV-2): at least 12 clean in-scope clips for the
// kill test plus at least 5 held-out references, every entry with a
// licence note a reader can check, no unclear licence in the
// joint-number set, frames deleted after measurement, and a test
// confirms only numbers and provenance remain.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { REQUIRED_JOINTS } from "../../src/rig/telemetry.mjs";

const root = new URL("../../refs/walk/", import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

test("SV-2: the set holds at least 12 killtest clips and at least 5 held-out references", () => {
  const kill = manifest.entries.filter((e) => e.split === "killtest");
  const held = manifest.entries.filter((e) => e.split === "heldout");
  assert.ok(kill.length >= 12, `expected >= 12 killtest entries, got ${kill.length}`);
  assert.ok(held.length >= 5, `expected >= 5 heldout entries, got ${held.length}`);
  const ids = new Set(manifest.entries.map((e) => e.id));
  assert.equal(ids.size, manifest.entries.length, "entry ids must be unique");
  for (const e of manifest.entries) assert.equal(e.description, "walk", `${e.id}: only plain walk trials are in scope`);
});

test("SV-2: every entry carries a checkable licence note and provenance", () => {
  for (const e of manifest.entries) {
    assert.match(e.sourceUrl, /^http:\/\/mocap\.cs\.cmu\.edu\//, `${e.id}: sourceUrl must name the CMU trial`);
    assert.match(e.measuredFromUrl, /^https:\/\//, `${e.id}: measuredFromUrl missing`);
    assert.ok(e.licence?.name && e.licence?.url && e.licence?.note, `${e.id}: licence needs name, url, and note`);
    assert.match(e.licence.url, /^http/, `${e.id}: licence url must be a page a reader can open`);
    assert.ok(!/unclear|unknown|tbd/i.test(e.licence.name + e.licence.note), `${e.id}: licence must not be unclear`);
    assert.equal(e.sourceFileDeletedAfterMeasurement, true, `${e.id}: source file must be recorded as deleted`);
    assert.ok(e.accessDate, `${e.id}: accessDate missing`);
  }
});

test("SV-2: only numbers and provenance remain in refs/walk (no frames, no source files)", () => {
  const allowed = new Set(["manifest.json", "README.md"]);
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix + name.name;
      if (name.isDirectory()) { walk(join(dir, name.name), rel + "/"); continue; }
      if (prefix === "") assert.ok(allowed.has(name.name), `unexpected file in refs/walk: ${rel}`);
      else assert.match(name.name, /^cmu-\d+-\d+\.json$/, `unexpected file in refs/walk: ${rel}`);
    }
  };
  walk(root, "");
});

test("SV-2: every numbers file matches its manifest hash and carries the full joint set", () => {
  for (const e of manifest.entries) {
    const body = readFileSync(join(root, e.numbersFile), "utf8");
    const doc = JSON.parse(body);
    assert.equal(createHash("sha256").update(JSON.stringify(doc)).digest("hex"), e.numbersSha256, `${e.id}: numbers hash differs from manifest`);
    assert.equal(doc.schema, "hme.walkref/1.0");
    assert.equal(doc.fps, 24, `${e.id}: references are stored at the domain card rate, 24 fps`);
    assert.ok(doc.frames.length >= 48, `${e.id}: expected at least 48 frames (2 s), got ${doc.frames.length}`);
    assert.equal(doc.frames.length, e.framesKept ?? doc.frames.length, `${e.id}: manifest frame count stale`);
    for (const frame of doc.frames) {
      for (const joint of REQUIRED_JOINTS) {
        const v = frame.joints[joint];
        assert.ok(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite), `${e.id} frame ${frame.frame}: joint ${joint} missing or non-finite`);
      }
    }
    // Scale-free plausibility, since the source states no metric scale:
    // the two legs agree, the ground sits just under the lowest foot
    // point, and the pelvis rides at about one leg length.
    const legAvg = (doc.legLength.left + doc.legLength.right) / 2;
    // CMU calibrates each subject's skeleton separately and the source
    // offsets are not perfectly symmetric (subject 8's femurs differ by
    // about 5 percent in the BVH itself), so the bound is 6 percent: it
    // catches a broken leg chain, not the calibration.
    assert.ok(Math.abs(doc.legLength.left - doc.legLength.right) / legAvg < 0.06, `${e.id}: leg lengths disagree`);
    assert.ok(doc.groundY > -2 && doc.groundY <= 0.5, `${e.id}: groundY ${doc.groundY} implausible`);
    let minPelvis = Infinity, maxPelvis = -Infinity;
    for (const frame of doc.frames) { minPelvis = Math.min(minPelvis, frame.joints.pelvis[1]); maxPelvis = Math.max(maxPelvis, frame.joints.pelvis[1]); }
    const ride = (minPelvis - doc.groundY) / legAvg;
    assert.ok(ride > 0.85 && ride < 1.25, `${e.id}: pelvis rides at ${ride.toFixed(2)} leg lengths, implausible for walking`);
    assert.ok(maxPelvis > minPelvis, `${e.id}: pelvis never bobs`);
  }
});
