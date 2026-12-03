// Storyboard-to-scene compiler — P5. Script -> shot list -> animatic
// -> compiled hme.episode/1.0 + resolved hme.bundle/1.0.
//
// One data model, one resolver, one renderer, one QA gate. This
// module calls the P1 directive compiler (compileMotion) and the P0
// resolver (resolveShow); it never re-implements either, and it
// never emits raw joint keyframes: the only tracks in a compiled
// scene are the ones compileMotion (and the P2 prop post-processor)
// write. Dialogue is applied last with applyDialogueToFrames, and
// the P4 gate (runQA) runs per compiled scene per instance; its
// verdict is attached to the report.
//
// Determinism: same script + same bible + same characters, location
// and prop -> byte-identical bundle (the resolver hash), identical
// shot list and animatic hashes. Scenes compile independently per
// shot, so a script edit changes only the affected shots' scene
// hashes; nothing is re-keyframed by hand.
//
// Out layout (fixed, so hashes do not depend on where --out points):
//   <out>/scenes/<sceneId>.json   scene files (hme.scene/1.0)
//   <out>/assets/<file>           house / prop art, copied in
//   <out>/fonts/<file>            bible fonts, copied in
// Scene image/font srcs are the fixed relative paths
// "../assets/<file>" / "../fonts/<file>" from the scenes directory.

import { basename } from "node:path";
import { parseScript } from "./parser.mjs";
import { scriptToShotlist, slugify } from "./shotlist.mjs";
import { shotlistToAnimatic } from "./animatic.mjs";
import { resolveShow, hashOf, canonicalClone } from "../show/resolver.mjs";
import { validateShow } from "../show/validate.mjs";
import { validateScene } from "../scene/validate.mjs";
import { compileMotion } from "../motion/compiler.mjs";
import { attachPropsToScene } from "../motion/prop-nodes.mjs";
import { alignTranscript } from "../dialogue/align.mjs";
import { applyDialogueToFrames, validateBinding } from "../dialogue/dialogue.mjs";
import { runQA } from "../qa/engine.mjs";
import { createLibrary, registerLocation, registerProp, expandLocation, expandProp, toSceneNode, validateLocation, validateProp } from "../world/library.mjs";
import { rigLengthsPx } from "../motion/audit.mjs";

export const STORYBOARD_REPORT_VERSION = "hme.storyboard-report/1.0";
export const FIGURE_H = 400;

const assetSrc = (uri) => `../assets/${basename(uri)}`;
const fontSrc = (src) => `../fonts/${basename(src)}`;

function fail(code, message) {
  const err = new Error(`storyboard: ${code} ${message}`);
  err.code = code;
  throw err;
}

function bonePx(character, boneId) {
  const bone = character.rig.bones.find((b) => b.id === boneId);
  if (!bone) fail("COMPILE_NO_BONE", `character "${character.meta.id}" has no bone "${boneId}"`);
  return Math.round(bone.length * FIGURE_H);
}

function fillToken(bible, characterId) {
  const key = `fur${characterId.charAt(0).toUpperCase()}${characterId.slice(1)}`;
  return bible.palette && bible.palette[key] ? key : "accent";
}

/** Build the base (pre-motion) hme.scene/1.0 for one shot. */
export function buildBaseScene(shot, { bible, charactersById, houseNodes, propRestNode, sceneId, castEntries }) {
  const fps = bible.fps;
  const nodes = [...houseNodes];
  for (const instanceId of shot.cast) {
    const castEntry = castEntries.find((c) => c.instanceId === instanceId);
    const character = charactersById.get(castEntry.characterId);
    const pos = shot.positions[instanceId];
    nodes.push({
      id: castEntry.characterId,
      type: "shape",
      parent: null,
      z: 3,
      box: { x: pos.x, y: pos.y, w: 200, h: FIGURE_H },
      props: { fill: fillToken(bible, castEntry.characterId), kind: "rect", radius: 24 },
      rig: {
        role: "upper",
        shoulder: [pos.x + 100, pos.y + 100],
        L1: bonePx(character, "upperArm"),
        L2: bonePx(character, "forearm"),
        figureHeight: FIGURE_H,
        targetFrom: { x: 0.2, y: 0.3 },
        targetTo: { x: 0.5, y: 0.2 },
        startFrame: 0,
        endFrame: shot.durationFrames - 1,
      },
    });
  }
  if (propRestNode) nodes.push(propRestNode);
  const scene = {
    schema: "hme.scene/1.0",
    meta: {
      id: sceneId,
      width: 1920,
      height: 1080,
      duration: shot.durationFrames,
      fps,
      seed: 1337,
      register: "dark",
      notes: `Compiled by hme.storyboard/1.0 from script shot ${shot.id} (${shot.title}).`,
    },
    fonts: (bible.fonts || []).map((f) => ({ ...f, src: fontSrc(f.src) })),
    palette: { ...bible.palette },
    camera: { center: [960, 540], zoom: 1 },
    nodes,
    timeline: [],
    events: [{ id: `${shot.id}-start`, f: 0, note: `shot ${shot.id}: ${shot.title}` }],
  };
  const check = validateScene(scene);
  if (check.errors.length) {
    fail("COMPILE_BASE_SCENE_INVALID", `base scene for ${shot.id} failed validateScene: ${check.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }
  return scene;
}

const sceneIdOf = (episodeId, shot) => `${episodeId}-s${shot.sceneNumber}`;

/**
 * Compile a script to a full episode.
 * @param {{scriptText, bible, characters: any[], location, prop}} input
 *   characters: character docs; location: hme.location/1.0 doc;
 *   prop: hme.prop/1.0 doc or null.
 * @returns {{script, shotlist, animatic, episode, bundle, bundleHash,
 *   scenes: Map, frames: Map, dialogue, qa, motionReports, report}}
 */
export function compileStoryboard({ scriptText, bible, characters, location, prop = null }) {
  if (!bible || typeof bible !== "object") fail("COMPILE_NO_BIBLE", "a bible document is required");
  if (!Array.isArray(characters) || characters.length === 0) fail("COMPILE_NO_CHARACTERS", "at least one character document is required");
  const script = parseScript(scriptText);
  const charactersById = new Map(characters.map((c) => [c.meta.id, c]));
  for (const c of script.cast) {
    const found = charactersById.get(c.characterId);
    if (!found) fail("COMPILE_UNKNOWN_CHARACTER", `script casts "${c.characterId}@${c.version}" but no such character was supplied`);
    if (found.meta.version !== c.version) {
      fail("COMPILE_CHARACTER_VERSION", `script casts "${c.characterId}@${c.version}" but the supplied character is version "${found.meta.version}"`);
    }
  }

  const fps = bible.fps;
  const shotlist = scriptToShotlist(script, {
    fps,
    bibleId: bible.meta.id,
    characters: charactersById,
    scriptHash: hashOf({ script: scriptText }),
  });
  const episodeSlug = slugify(script.title);
  const episodeId = episodeSlug;

  // World library: register the house and the prop, expand the house
  // once (same nodes in every scene), validate both documents.
  const library = createLibrary();
  let houseNodes = [];
  if (location) {
    const v = validateLocation(location);
    if (v.errors.length) fail("COMPILE_LOCATION_INVALID", v.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; "));
    const r = registerLocation(library, location);
    if (!r.ok) fail("COMPILE_LOCATION_REGISTER", r.error.message);
    const exp = expandLocation(library, `${location.id}@${location.version}`);
    if (!exp.ok) fail("COMPILE_LOCATION_EXPAND", exp.error.message);
    houseNodes = exp.expansion.nodes.map((n) => {
      const node = toSceneNode(n);
      node.props = { src: assetSrc(n.props.src), fit: node.props.fit ?? "cover" };
      return node;
    });
  }
  let propDoc = null;
  if (prop) {
    const v = validateProp(prop);
    if (v.errors.length) fail("COMPILE_PROP_INVALID", v.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; "));
    const r = registerProp(library, prop);
    if (!r.ok) fail("COMPILE_PROP_REGISTER", r.error.message);
    propDoc = prop;
  }

  // Episode + base scenes.
  const episode = {
    schema: "hme.episode/1.0",
    meta: { id: episodeId, title: script.title, bibleId: bible.meta.id, fps },
    characters: script.cast.map((c) => ({ characterId: c.characterId, version: c.version })),
    scenes: [],
    ...(propDoc && script.prop
      ? {
          continuity: {
            carriedProp: {
              uri: propDoc.asset.uri,
              sha256: propDoc.asset.sha256,
              carriedBy: script.prop.carriedBy ?? script.cast[0].instanceId,
            },
          },
        }
      : {}),
  };
  const baseScenes = new Map();
  for (const shot of shotlist.shots) {
    const sceneId = sceneIdOf(episodeId, shot);
    // Rest prop node on the floor when this shot has no grasp; a
    // grasp shot gets its prop node from attachPropsToScene instead.
    let propRestNode = null;
    const hasGrasp = shot.directives.some((d) => d.do === "contact" && d.action === "grasp");
    if (propDoc && !hasGrasp) {
      const exp = expandProp(library, `${propDoc.id}@${propDoc.version}`, { x: 1400 / 1920, y: 950 / 1080, anchor: "ground" });
      if (!exp.ok) fail("COMPILE_PROP_EXPAND", exp.error.message);
      propRestNode = toSceneNode(exp.expansion.node);
      propRestNode.props = { src: assetSrc(exp.expansion.node.props.src), fit: "contain" };
    }
    const scene = buildBaseScene(shot, { bible, charactersById, houseNodes, propRestNode, sceneId, castEntries: script.cast });
    baseScenes.set(sceneId, scene);
    const transition = { type: "cut", durationFrames: 0 };
    episode.scenes.push({
      id: shot.id,
      sceneId,
      file: `scenes/${sceneId}.json`,
      transition,
      cast: script.cast.map((c) => ({
        characterId: c.characterId,
        instanceId: c.instanceId,
        node: c.characterId,
        override: { position: { ...shot.positions[c.instanceId] }, pose: "idle" },
      })),
    });
  }

  // First resolve: the P1 compiler needs a resolved bundle.
  const scenesById0 = new Map(baseScenes);
  const { bundle: bundle0 } = resolveShow({ bible, characters, episode, scenesById: scenesById0 });
  const show0 = validateShow({ bible, characters, episode, scenesById: scenesById0, validateSceneFn: validateScene });
  if (show0.errors.length) {
    fail("COMPILE_SHOW_INVALID", `base show failed validateShow: ${show0.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }

  // Per shot: P1 compile, dialogue last, prop attach, P4 QA.
  const compiledScenes = new Map();
  const framesByScene = new Map();
  const motionReports = {};
  const qaByScene = {};
  const sceneHashes = {};
  const bindings = [];
  const tracks = [];
  const tracksByLine = new Map();

  for (const shot of shotlist.shots) {
    const sceneId = sceneIdOf(episodeId, shot);
    const base = baseScenes.get(sceneId);
    const { scene: motionScene, frames: motionFrames, report: motionReport } = compileMotion({
      bundle: bundle0,
      scene: base,
      directives: shot.directives,
      fps,
    });
    let frames = motionFrames;
    let scene = motionScene;
    const instanceIds = new Set(shot.cast);
    // Dialogue: one viseme track per line (P3 transcript aligner),
    // applied last so the mouth wins over face/react directives.
    for (const line of shot.dialogue) {
      const character = charactersById.get(line.characterId);
      const track = alignTranscript({
        transcript: line.text,
        audioDurationSec: line.frames / fps,
        id: `vt-${line.id}`,
        audioId: `temp-vo-${line.id}`,
        fps,
        mood: "neutral",
      });
      const binding = {
        audioId: track.audioId,
        startFrame: line.startFrame,
        visemeTrackId: track.id,
        instanceId: line.instanceId,
      };
      const valid = validateBinding(binding, track, { fps, durationFrames: shot.durationFrames, instanceIds });
      frames = applyDialogueToFrames(frames, valid, track, character, { context: { fps, durationFrames: shot.durationFrames, instanceIds } });
      bindings.push(valid);
      tracks.push(track);
      tracksByLine.set(line.id, track);
      scene = {
        ...scene,
        events: [
          ...scene.events,
          { id: `dialogue-${line.instanceId}-${line.id}`, f: line.startFrame, note: `${line.characterId}: "${line.text}"` },
        ],
      };
    }
    // Carried prop: P2 post-processor moves the prop node to the
    // solved hand while held (ordinary scene tracks only).
    const grasp = shot.directives.find((d) => d.do === "contact" && d.action === "grasp");
    if (grasp && propDoc) {
      const propForScene = { ...propDoc, asset: { ...propDoc.asset, uri: assetSrc(propDoc.asset.uri) } };
      const attached = attachPropsToScene({
        scene,
        report: motionReport,
        props: [propForScene],
        frames,
        cast: script.cast.map((c) => ({ instanceId: c.instanceId, node: c.characterId })),
      });
      scene = attached.scene;
      motionReport.propNodes = attached.report.propNodes ?? null;
      const check = validateScene(scene);
      if (check.errors.length) {
        fail("COMPILE_PROP_SCENE_INVALID", `scene ${sceneId} with attached prop failed validateScene: ${check.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
      }
    }
    // P4 QA gate, per instance, on the dialogue-applied frames.
    const perInstance = {};
    const failedCodes = new Set();
    for (const instanceId of shot.cast) {
      const castEntry = script.cast.find((c) => c.instanceId === instanceId);
      const character = charactersById.get(castEntry.characterId);
      const qa = runQA(frames[instanceId], character.rig, { figureHeightPx: FIGURE_H });
      perInstance[instanceId] = qa;
      for (const code of qa.failedCodes) failedCodes.add(code);
    }
    const verdict = [...failedCodes].length ? "fail" : "pass";
    qaByScene[sceneId] = { verdict, perInstance, failedCodes: [...failedCodes].sort() };
    motionReports[sceneId] = {
      clipsUsed: motionReport.clipsUsed,
      primitivesUsed: motionReport.primitivesUsed,
      contactEvents: motionReport.contactEvents,
      collisions: motionReport.collisions,
      warnings: motionReport.warnings,
      beatExtensions: motionReport.beatExtensions,
      audit: motionReport.audit,
    };
    compiledScenes.set(sceneId, scene);
    framesByScene.set(sceneId, frames);
    sceneHashes[sceneId] = hashOf(scene);
  }

  // Final resolve over the compiled scenes, then validate the show.
  const { bundle, hash: bundleHash } = resolveShow({ bible, characters, episode, scenesById: compiledScenes });
  const show = validateShow({ bible, characters, episode, scenesById: compiledScenes, validateSceneFn: validateScene });
  if (show.errors.length) {
    fail("COMPILE_SHOW_INVALID", `compiled show failed validateShow: ${show.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }

  const animatic = shotlistToAnimatic(shotlist, { visemeTracks: tracksByLine, fps });
  const report = {
    schema: STORYBOARD_REPORT_VERSION,
    meta: {
      title: script.title,
      episodeId,
      fps,
      durationFrames: shotlist.meta.durationFrames,
      durationSec: Math.round((shotlist.meta.durationFrames / fps) * 100) / 100,
    },
    inputs: {
      scriptHash: shotlist.meta.scriptHash,
      bibleId: bible.meta.id,
      bibleHash: hashOf(bible),
      characters: script.cast.map((c) => `${c.characterId}@${c.version}`),
      location: script.location,
      prop: script.prop ? script.prop.ref : null,
    },
    outputs: {
      shotlist: "shotlist.json",
      animatic: "animatic.json",
      episode: "episode.json",
      bundle: "bundle.json",
      scenes: shotlist.shots.map((s) => `scenes/${sceneIdOf(episodeId, s)}.json`),
      qa: shotlist.shots.map((s) => `qa/${sceneIdOf(episodeId, s)}.json`),
      report: "report.json",
    },
    hashes: {
      bundleHash,
      shotlistHash: hashOf(shotlist),
      animaticHash: hashOf(animatic),
      episodeHash: hashOf(episode),
      sceneHashes,
    },
    qa: qaByScene,
    motion: motionReports,
    dialogue: {
      bindings: bindings.length,
      tracks: tracks.length,
      sidecarSchema: "hme.dialogue-binding/1.0",
    },
  };

  return {
    script,
    shotlist,
    animatic,
    episode,
    bundle,
    bundleHash,
    scenes: compiledScenes,
    frames: framesByScene,
    dialogue: { bindings, tracks, sidecar: { schema: "hme.dialogue-binding/1.0", bindings: canonicalClone(bindings) } },
    qa: qaByScene,
    motionReports,
    report,
    // For styleframe rendering: per-scene face channels.
    faceChannels: buildFaceChannels(compiledScenes, bindings, tracks, charactersById, script),
  };
}

function buildFaceChannels(scenes, bindings, tracks, charactersById, script) {
  // Lazy import to keep this module loadable without the renderer.
  // Built inline here via dynamic import would be async; instead the
  // CLI builds channels. This function returns the inputs the CLI
  // needs, keyed by scene id.
  const byScene = new Map();
  for (const [sceneId, scene] of scenes) {
    const sceneBindings = bindings.filter((b) => {
      // A binding belongs to this scene when the scene carries its
      // marker event: id "dialogue-<instanceId>-<lineId>" where the
      // binding's visemeTrackId is "vt-<lineId>". Matching on
      // startFrame alone would collide across scenes (two scenes can
      // both start a line at frame 12 for the same instance).
      const markerId = `dialogue-${b.instanceId}-${b.visemeTrackId.replace(/^vt-/, "")}`;
      return scene.events.some((e) => e.id === markerId);
    });
    const chars = {};
    for (const c of script.cast) chars[c.instanceId] = charactersById.get(c.characterId);
    byScene.set(sceneId, { scene, bindings: sceneBindings, tracks, characters: chars });
  }
  return byScene;
}

export { assetSrc, fontSrc };
