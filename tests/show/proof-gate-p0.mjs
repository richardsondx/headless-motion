// P0 proof gate, run for real (not a unit test): node tests/show/proof-gate-p0.mjs
//   (a) bone length changed inside a scene file -> validator rejects (TOPOLOGY_OVERRIDE).
//   (b) bone length changed in the character file -> all scenes using it update,
//       bundle hash changes, and the resolved-bundle diff touches only that
//       character (and the scenes casting it); the other scene is byte-identical.
// Writes tests/show/proof-gate-p0-result.json with the numbers and exits
// non-zero if either half fails. The diff is at resolved-bundle level:
// it proves the renderer's input changes only for that character. A
// pixel-level render diff is NOT run here (see the result file's limits).
import { readFileSync, writeFileSync } from "node:fs";
import { validateShow } from "../../src/show/validate.mjs";
import { resolveShow, bundleDiffPaths } from "../../src/show/resolver.mjs";
import { validateScene } from "../../src/scene/validate.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const fresh = () => ({
  bible: load("bible.json"),
  milo: load("character-milo.json"),
  nia: load("character-nia.json"),
  episode: load("episode.json"),
  scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
});
const show = (f) => validateShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById, validateSceneFn: validateScene });
const resolve = (f) => resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById });

const result = { gate: "P0 proof gate", date: new Date().toISOString(), parts: {}, pass: false };

// (a) Scene-side bone change: L1 52 -> 70 on the milo node (70/400 = 0.175 vs character 0.13).
const a = fresh();
a.scenesById.get("scene-milo").nodes.find((n) => n.id === "milo").rig.L1 = 70;
const aErrors = show(a).errors;
const aTopo = aErrors.find((e) => e.code === "TOPOLOGY_OVERRIDE");
result.parts.a_scene_bone_change_rejected = {
  changed: "scene-milo.json nodes[2] (milo) rig.L1 52 -> 70",
  rejected: aErrors.length > 0 && aTopo !== undefined,
  error: aTopo ?? null,
  allErrors: aErrors,
};

// (b) Character-side bone change: milo upperArm 0.13 -> 0.14.
const b0 = fresh();
const before = resolve(b0);
const b1 = fresh();
b1.milo.rig.bones.find((x) => x.id === "upperArm").length = 0.14;
const after = resolve(b1);
const diff = bundleDiffPaths(before.bundle, after.bundle);
const scene1Unchanged = JSON.stringify(before.bundle.scenes[1]) === JSON.stringify(after.bundle.scenes[1]);
result.parts.b_character_bone_change_propagates = {
  changed: "character-milo.json rig.bones upperArm.length 0.13 -> 0.14",
  hashBefore: before.hash,
  hashAfter: after.hash,
  hashChanged: before.hash !== after.hash,
  diffPathCount: diff.length,
  diffPaths: diff,
  onlyMiloPaths: diff.every((p) => p.startsWith("/characters/") || p.startsWith("/scenes/0/") || p === "/hash"),
  sceneUsingMiloChanged: diff.some((p) => p.startsWith("/scenes/0/")),
  sceneUsingNiaByteIdentical: scene1Unchanged,
};

result.pass = result.parts.a_scene_bone_change_rejected.rejected
  && result.parts.b_character_bone_change_propagates.hashChanged
  && result.parts.b_character_bone_change_propagates.onlyMiloPaths
  && result.parts.b_character_bone_change_propagates.sceneUsingNiaByteIdentical;
result.limits = [
  "Diff is at resolved-bundle level (the renderer's input), not pixel level: no Playwright render was run in this gate, so a pixel-level 'render diff is only that character' claim is NOT proven here.",
  "Scene-side rejection only applies when the scene is bound to a character via the episode cast; a standalone scene has no character to compare against, and plain `hme validate` on it is unchanged by design.",
];
const out = new URL("./proof-gate-p0-result.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`, "utf8");
console.log(JSON.stringify(result, null, 2));
console.log(result.pass ? "PROOF GATE P0: PASS" : "PROOF GATE P0: FAIL");
process.exitCode = result.pass ? 0 : 1;
