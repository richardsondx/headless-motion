// factory.mjs — character factory (backlog item 3).
//
// A weak model builds a new character from ONE line of text, the
// spec, with no hand edits to paths and no per-character code.
// The factory parses and validates the spec, picks a DV-6 body
// family, validates every proportion inside that family's bands
// (through bodyPlan, so out-of-band values fail with the named
// BODY_FAMILY error, never a silent clamp), builds a plan with
// the character's own palette, and returns a frozen character
// definition the existing render pipeline draws unchanged:
// rig(plan, posePreset(name).params) -> face(...) ->
// renderCharacter(plan, posed, faceResult, { markings }).
//
// SPEC FORMAT (one line, space-separated key=value pairs):
//
//   name=pip family=milo head=1.85 trunk=1.38 limb=0.25 tail=0.78
//   muzzle=0.90 ear=triangle fur=#2f6fd0 belly=#dff1ff
//   outline=#10233f nose=#e88a7a accent=#ffd23f ground=#cccccc
//   clothing=vest age=young markings=spots
//
// Keys:
//   name      required, lowercase letters/digits/hyphens, unique
//             per character (it seeds the identity hash).
//   family    required, a DV-6 family in FAMILIES (milo, heavy).
//   head      headRatio, inside the family band (body-plan.mjs).
//   trunk     trunkAspect, inside the family band.
//   limb      limbToTrunk, inside the family band.
//   tail      tailToTrunk, inside the family band.
//   muzzle    muzzleLength, inside the family band.
//   ear       ear shape, inside the family band (triangle, round).
//   fur       main body colour, #rrggbb. Maps to palette.orange,
//             the slot renderCharacter fills body parts with.
//   belly     belly colour, #rrggbb. Maps to palette.cream.
//   outline   outline colour, #rrggbb. Maps to palette.outline.
//   nose      nose colour, #rrggbb. Maps to palette.nose.
//   accent    clothing / prop colour, #rrggbb. Maps to
//             palette.backpack, the slot props draw with.
//   ground    ground line colour, #rrggbb (optional, #cccccc).
//   clothing  one of CLOTHING_SHAPES: none, vest, overalls,
//             scarf, cap. Drawn by the factory from the posed
//             trunk/head geometry, never by hand per character.
//   age       age read, one of AGE_READS: child, young, adult,
//             elder. Sets the default size U (child 96, young
//             112, adult 128, elder 120) unless U is passed in.
//   markings  one of MARKING_PRESETS: none, spots, stripes,
//             patches. Part-local DV-4 markings, generated from
//             the preset, never hand-placed per character.
//
// Every invalid spec fails with a named error and builds
// nothing: FACTORY_SPEC (shape, unknown or missing keys),
// FACTORY_PALETTE (a colour that is not #rrggbb),
// FACTORY_CLOTHING, FACTORY_AGE, FACTORY_MARKINGS (unknown
// enum values), and BODY_FAMILY (family, ear, or a proportion
// outside its band, from bodyPlan). Nothing is clamped.
//
// IDENTITY HASH: sha256 of the canonical definition (spec
// fields in fixed order, plan numbers, palette). It depends
// only on the definition, never on pose, scene, or frame, so
// the same character keeps the same hash across every scene,
// and two different specs never share a hash in practice.
// renderFactoryCharacter stamps the hash onto the SVG root as
// data-identity, so a rendered scene carries its identity.

import { createHash } from "node:crypto";
import { bodyPlan, FAMILIES } from "./body-plan.mjs";
import { rig, posePreset } from "./rig.mjs";
import { face, faceAtTurn } from "./face.mjs";
import { renderCharacter } from "./render.mjs";
import { validateMarkings } from "./marking.mjs";
import { checkFaceModel } from "./face-check.mjs";
import { handAt, gripScene } from "./hand.mjs";
import { checkHand, checkGripScene } from "./hand-check.mjs";
import { footAt } from "./foot.mjs";
import { checkFoot, checkFootScene } from "./foot-check.mjs";
import { markingsFor } from "./marking.mjs";
import { checkMarkingCycle } from "./marking-check.mjs";

export const CLOTHING_SHAPES = Object.freeze(["none", "vest", "overalls", "scarf", "cap"]);
export const AGE_READS = Object.freeze({
  child: Object.freeze({ U: 96 }),
  young: Object.freeze({ U: 112 }),
  adult: Object.freeze({ U: 128 }),
  elder: Object.freeze({ U: 120 }),
});
export const MARKING_PRESETS = Object.freeze({
  none: Object.freeze([]),
  spots: Object.freeze([
    { part: "trunk", kind: "spot", at: 0.35, across: -0.4, len: 0.22 },
    { part: "trunk", kind: "spot", at: 0.55, across: 0.45, len: 0.18 },
    { part: "head", kind: "spot", at: 0.2, across: 0.5, len: 0.16 },
  ]),
  stripes: Object.freeze([
    { part: "trunk", kind: "stripe", at: 0.3, across: -0.55, len: 0.3, angleDeg: 0 },
    { part: "trunk", kind: "stripe", at: 0.52, across: 0.55, len: 0.3, angleDeg: 0 },
    { part: "tail", kind: "stripe", at: 0.4, across: 0, len: 0.8, angleDeg: 0 },
    { part: "tail", kind: "stripe", at: 0.65, across: 0, len: 0.8, angleDeg: 0 },
  ]),
  patches: Object.freeze([
    { part: "trunk", kind: "patch", at: 0.45, across: 0.3, len: 0.4 },
    { part: "head", kind: "patch", at: 0.25, across: -0.45, len: 0.2 },
  ]),
});

const SPEC_KEYS = Object.freeze([
  "name", "family", "head", "trunk", "limb", "tail", "muzzle", "ear",
  "fur", "belly", "outline", "nose", "accent", "ground", "clothing", "age", "markings",
]);
const REQUIRED_KEYS = Object.freeze(["name", "family", "head", "trunk", "limb", "tail", "muzzle", "ear", "fur", "belly", "outline", "nose", "accent", "clothing", "age", "markings"]);
const HEX = /^#[0-9a-fA-F]{6}$/;
const r1 = (n) => Math.round(n * 10) / 10;

function fail(name, msg) {
  throw new Error(`${name}: ${msg}`);
}

function parseNumber(key, raw) {
  const v = Number(raw);
  if (raw === "" || !Number.isFinite(v)) fail("FACTORY_SPEC", `"${key}" must be a number, got "${raw}"`);
  return v;
}

function parseColour(key, raw) {
  if (!HEX.test(raw ?? "")) fail("FACTORY_PALETTE", `"${key}" must be a #rrggbb colour, got "${raw}"`);
  return raw.toLowerCase();
}

// Parse and validate one spec line. Returns the frozen spec
// record (numbers as numbers, colours lowercased). Throws a
// named error on any problem; never repairs a bad value.
export function parseSpec(line) {
  if (typeof line !== "string" || line.trim() === "" || line.includes("\n")) {
    fail("FACTORY_SPEC", "a spec is one non-empty line of key=value pairs");
  }
  const fields = {};
  for (const token of line.trim().split(/\s+/)) {
    const eq = token.indexOf("=");
    if (eq <= 0) fail("FACTORY_SPEC", `token "${token}" is not key=value`);
    const key = token.slice(0, eq);
    const value = token.slice(eq + 1);
    if (!SPEC_KEYS.includes(key)) fail("FACTORY_SPEC", `unknown key "${key}"; known keys: ${SPEC_KEYS.join(", ")}`);
    if (fields[key] !== undefined) fail("FACTORY_SPEC", `key "${key}" appears twice`);
    fields[key] = value;
  }
  for (const key of REQUIRED_KEYS) {
    if (fields[key] === undefined) fail("FACTORY_SPEC", `missing required key "${key}"`);
  }
  if (!/^[a-z][a-z0-9-]*$/.test(fields.name)) {
    fail("FACTORY_SPEC", `name "${fields.name}" must be lowercase letters, digits, or hyphens, starting with a letter`);
  }
  if (!FAMILIES[fields.family]) {
    fail("BODY_FAMILY", `unknown family "${fields.family}"; known families: ${Object.keys(FAMILIES).join(", ")}`);
  }
  if (!CLOTHING_SHAPES.includes(fields.clothing)) {
    fail("FACTORY_CLOTHING", `clothing "${fields.clothing}" is not one of ${CLOTHING_SHAPES.join(", ")}`);
  }
  if (!AGE_READS[fields.age]) {
    fail("FACTORY_AGE", `age "${fields.age}" is not one of ${Object.keys(AGE_READS).join(", ")}`);
  }
  if (!MARKING_PRESETS[fields.markings]) {
    fail("FACTORY_MARKINGS", `markings "${fields.markings}" is not one of ${Object.keys(MARKING_PRESETS).join(", ")}`);
  }
  return Object.freeze({
    name: fields.name,
    family: fields.family,
    headRatio: parseNumber("head", fields.head),
    trunkAspect: parseNumber("trunk", fields.trunk),
    limbToTrunk: parseNumber("limb", fields.limb),
    tailToTrunk: parseNumber("tail", fields.tail),
    muzzleLength: parseNumber("muzzle", fields.muzzle),
    earShape: fields.ear,
    fur: parseColour("fur", fields.fur),
    belly: parseColour("belly", fields.belly),
    outline: parseColour("outline", fields.outline),
    nose: parseColour("nose", fields.nose),
    accent: parseColour("accent", fields.accent),
    ground: fields.ground === undefined ? "#cccccc" : parseColour("ground", fields.ground),
    clothing: fields.clothing,
    age: fields.age,
    markings: fields.markings,
  });
}

// Canonical text the identity hash covers: every spec field in
// fixed order, the plan numbers, and the palette. Pose, scene,
// and frame are never inputs.
export function canonicalDefinition(def) {
  const s = def.spec;
  const p = def.plan;
  return JSON.stringify({
    name: s.name, family: s.family, age: s.age, clothing: s.clothing, markings: s.markings,
    earShape: s.earShape,
    proportions: [p.headRatio, p.trunkAspect, p.limbToTrunk, p.tailToTrunk, p.muzzleLength],
    sizes: [p.U, p.headW, p.headH, p.trunkW, p.trunkH, p.limbW, p.footW, p.tailLen],
    palette: def.palette,
    markingsSpec: def.markingsSpec,
  });
}

export function identityHash(def) {
  return createHash("sha256").update(canonicalDefinition(def)).digest("hex");
}

// Build one character from one spec line. U defaults to the
// age read's size; an explicit U overrides the size only, never
// a proportion. Out-of-band proportions throw BODY_FAMILY from
// bodyPlan. Returns the frozen character definition:
// { spec, plan, palette, markingsSpec, identityHash,
//   showCharacter } where plan is a bodyPlan plan whose palette
// slot carries this character's colours, ready for rig() and
// renderCharacter().
export function buildCharacter(line, U = null) {
  const spec = parseSpec(line);
  const size = U ?? AGE_READS[spec.age].U;
  const base = bodyPlan(size, {
    family: spec.family,
    headRatio: spec.headRatio,
    trunkAspect: spec.trunkAspect,
    limbToTrunk: spec.limbToTrunk,
    tailToTrunk: spec.tailToTrunk,
    muzzleLength: spec.muzzleLength,
    earShape: spec.earShape,
  });
  const palette = Object.freeze({
    orange: spec.fur,
    cream: spec.belly,
    outline: spec.outline,
    nose: spec.nose,
    ground: spec.ground,
    backpack: spec.accent,
  });
  const plan = Object.freeze({ ...base, palette });
  const markingsSpec = validateMarkings(MARKING_PRESETS[spec.markings].map((m) => ({ ...m })));
  const def = {
    spec,
    plan,
    palette,
    markingsSpec,
    showCharacter: Object.freeze({
      schema: "hme.character/1.0",
      meta: Object.freeze({ id: spec.name, name: spec.name, version: "1.0.0" }),
      colours: Object.freeze({ fur: spec.fur, belly: spec.belly }),
      costumes: Object.freeze([Object.freeze({ id: spec.clothing, palette: Object.freeze({ shirt: spec.accent }) })]),
      expressions: Object.freeze(["neutral", "happy", "sad", "angry", "scared", "surprised", "sleepy", "proud", "embarrassed", "thinking"]),
    }),
  };
  def.identityHash = identityHash(def);
  return Object.freeze(def);
}

// Build many characters from spec lines. Names must be unique:
// two characters with one name would collide in a scene cast.
export function buildCharacters(lines) {
  const defs = lines.map((line) => buildCharacter(line));
  const seen = new Set();
  for (const def of defs) {
    if (seen.has(def.spec.name)) fail("FACTORY_SPEC", `duplicate character name "${def.spec.name}"`);
    seen.add(def.spec.name);
  }
  return defs;
}

// Clothing, drawn generically from the posed trunk/head
// geometry in the character's accent colour. One code path for
// every character; the shape name is the only input.
function clothingSVG(def, posed) {
  const pal = def.palette;
  const { cx, cy } = posed.trunk;
  const w = def.plan.trunkW;
  const h = def.plan.trunkH;
  const attrs = `fill="${pal.backpack}" stroke="${pal.outline}" stroke-width="3" stroke-linejoin="round"`;
  switch (def.spec.clothing) {
    case "none":
      return "";
    case "vest":
      return `<path data-clothing="vest" d="M ${r1(cx - w * 0.32)} ${r1(cy - h * 0.32)} L ${r1(cx + w * 0.32)} ${r1(cy - h * 0.32)} L ${r1(cx + w * 0.26)} ${r1(cy + h * 0.3)} L ${r1(cx - w * 0.26)} ${r1(cy + h * 0.3)} Z" ${attrs}/>`;
    case "overalls":
      return `<rect data-clothing="overalls" x="${r1(cx - w * 0.3)}" y="${r1(cy + h * 0.02)}" width="${r1(w * 0.6)}" height="${r1(h * 0.42)}" rx="6" ${attrs}/>`;
    case "scarf":
      return `<rect data-clothing="scarf" x="${r1(cx - w * 0.34)}" y="${r1(cy - h * 0.52)}" width="${r1(w * 0.68)}" height="${r1(h * 0.13)}" rx="6" ${attrs}/>`;
    case "cap":
      return `<path data-clothing="cap" d="M ${r1(posed.head.cx - posed.head.w * 0.42)} ${r1(posed.head.cy - posed.head.h * 0.28)} A ${r1(posed.head.w * 0.42)} ${r1(posed.head.h * 0.34)} 0 0 1 ${r1(posed.head.cx + posed.head.w * 0.42)} ${r1(posed.head.cy - posed.head.h * 0.28)} Z" ${attrs}/>`;
    default:
      return fail("FACTORY_CLOTHING", `unknown clothing "${def.spec.clothing}"`);
  }
}

// Render one factory character in one named pose (stand, walk,
// sit, or any rig preset) through the existing pipeline, with
// its markings and clothing, and its identity hash stamped on
// the SVG root. Scene placement (translation, background) is
// the caller's scene work and never changes the hash.
export function renderFactoryCharacter(def, poseName = "stand", opts = {}) {
  const posed = rig(def.plan, posePreset(poseName).params);
  const faceResult = face(posed.head, posed.view, opts.expression ?? "neutral");
  const out = renderCharacter(def.plan, posed, faceResult, {
    markings: def.markingsSpec.length ? def.markingsSpec : undefined,
    viewBox: opts.viewBox,
  });
  let svg = out.svg;
  const clothing = clothingSVG(def, posed);
  if (clothing) svg = svg.replace("</svg>", `${clothing}\n</svg>`);
  svg = svg.replace("<svg ", `<svg data-character="${def.spec.name}" data-identity="${def.identityHash}" `);
  return { svg, layers: out.layers, bbox: out.bbox, identityHash: def.identityHash, pose: poseName };
}

// The drawing checks for one factory character, reusing the
// DV-1 face, DV-2 hand, DV-3 foot, and DV-4 marking checkers at
// this character's own plan, the same composition the DV-6
// family checker grades per family. Findings keep the
// underlying checkers' fault names.
export function checkFactoryCharacter(def) {
  const plan = def.plan;
  const findings = [];
  const head = { cx: 0, cy: 0, w: plan.headW, muzzleScale: plan.muzzleScale };
  const dv1 = checkFaceModel(head, (h, t, e, o) => faceAtTurn(h, t, e, o));
  findings.push(...dv1.findings);

  const rodEnds = (angleDeg, len = 300) => {
    const rad = (angleDeg * Math.PI) / 180;
    const p1 = { x: 100, y: 300 };
    return [p1, { x: Math.round(p1.x + Math.cos(rad) * len), y: Math.round(p1.y + Math.sin(rad) * len) }];
  };
  findings.push(...checkHand(handAt(plan, { x: 200, y: 200 })).findings);
  for (const angle of [-35, -13.3, 25]) {
    const [p1, p2] = rodEnds(angle);
    findings.push(...checkGripScene(gripScene(plan, p1, p2)).findings);
  }

  const stand = rig(plan, posePreset("stand").params);
  for (const [leg, side] of [[stand.legs.left, -1], [stand.legs.right, 1]]) {
    const foot = footAt(plan, leg.ankle, { side, view: "front", footBottomY: leg.footBottomY, planted: leg.planted });
    findings.push(...checkFoot(foot, { groundY: leg.footBottomY }).findings);
  }
  const sitPosed = rig(plan, posePreset("sit").params);
  const sitScene = {
    left: footAt(plan, sitPosed.legs.left.ankle, { side: -1, view: "front", footBottomY: sitPosed.legs.left.footBottomY, planted: sitPosed.legs.left.planted }),
    right: footAt(plan, sitPosed.legs.right.ankle, { side: 1, view: "front", footBottomY: sitPosed.legs.right.footBottomY, planted: sitPosed.legs.right.planted }),
    sit: true,
  };
  findings.push(...checkFootScene(sitScene).findings);

  for (const base of [{}, posePreset("sit").params]) {
    const res = checkMarkingCycle(plan, def.markingsSpec, markingsFor, base);
    findings.push(...res.findings);
  }
  return { ok: findings.length === 0, findings, name: def.spec.name, identityHash: def.identityHash };
}
