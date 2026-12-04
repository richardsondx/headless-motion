// Style registry for Headless Motion.
//
// The single source of truth for drawing styles. Names are descriptive,
// never brand names: no channel, show, or product name appears here in an
// id, a name, or a palette key. Which reference a learned style was
// measured from lives only in the research note in the proof folder,
// never in this file.
//
// Each style carries the attributes an agent needs to draw in it and to
// decide whether it fits a subject at all:
//   outline, fill, palette, shapes, proportions, face, shading, texture,
//   background, line quality, motion, fit scores per subject, and what
//   the style is bad at. Numbers marked "measured" come from a frame
//   study; the rest are construction rules, labelled as such.
//
// Render-relevant numbers (outline width/mode, boil, grain, bloom) are
// mirrored in src/drawing.mjs as STYLE_RULES, because drawing.mjs is
// inlined into the render page with its imports stripped and cannot
// import this file. tests/draw/styles.test.mjs asserts the two agree,
// so they cannot drift silently.

export const SUBJECTS = [
  "character",
  "animal",
  "hardware",
  "space",
  "map",
  "history",
  "landscape",
  "diagram",
  "portrait",
];

// Fit bar: below 50 the picker warns and suggests the best style;
// below 30 it refuses to draw silently and requires an explicit
// override from the human.
export const FIT_WARN_BELOW = 50;
export const FIT_REFUSE_BELOW = 30;

export const STYLES = {
  "flat-preschool": {
    id: "flat-preschool",
    name: "Flat Preschool",
    tagline: "Bold ink outlines, flat bright fills, simple shapes.",
    origin: "learned",
    outline: { mode: "fixed", width: 5.5, color: "#0F172A" },
    boil: { wobbleScale: 1.8, stepFrames: 3 },
    grain: 0.08,
    bloom: 0,
    fill: "flat",
    palette: {
      sky: "#AEE2FF",
      ground: "#66BB6A",
      ink: "#0F172A",
      skin: "#F4C89A",
      accent1: "#E8A33D",
      accent2: "#C62828",
      accent3: "#3A6EA5",
      accent4: "#1B5E20",
      accent5: "#7B1FA2",
      white: "#FFFFFF",
    },
    shapes: "Circles, rounded rectangles, and simple ovals. No fine detail. Every part reads at phone size.",
    proportions: "Big head, about 45% of figure height. Head width about equal to torso width. Short limbs, big feet.",
    face: "Two dot eyes, one short straight mouth line. No nose, no eyebrows, no shading on the face. Expression changes by moving the mouth line and the eyes only.",
    shading: "None. Flat fills only. Depth comes from overlap and colour contrast, never from shadow.",
    texture: "Light paper grain, 0.08. Hand-drawn line boil: outlines wobble in 3-frame steps.",
    background: "Flat sky band, flat ground band, a few simple shapes (sun circle, cloud ovals). No horizon haze, no atmospheric perspective.",
    lineQuality: "Thick, round, confident. One fixed dark outline on every shape, 5.5 px.",
    motion: "Springy and bouncy. Overshoot on landings, squash and stretch on impacts. On-2s holds are fine.",
    fit: { character: 92, animal: 95, hardware: 25, space: 20, map: 40, history: 45, landscape: 55, diagram: 50, portrait: 60 },
    best: ["character", "animal"],
    worst: [
      { subject: "hardware", reason: "A rocket needs panel lines, tiles, and hardware detail; this style erases all of it into flat blobs." },
      { subject: "space", reason: "No glow, no gradient, no darkness: a black hole becomes a black circle." },
    ],
    badAt: "Hardware detail, realistic light, gradients, maps, anything that needs fine lines.",
  },

  "gentle-preschool": {
    id: "gentle-preschool",
    name: "Gentle Preschool",
    tagline: "Soft tinted outlines, warm rounded shapes, paper feel.",
    origin: "learned",
    outline: { mode: "tinted", width: 4.0, color: null },
    boil: { wobbleScale: 0.45, stepFrames: 4 },
    grain: 0.22,
    bloom: 0,
    fill: "flat",
    palette: {
      sky: "#BFE3F0",
      ground: "#8BC98A",
      ink: "#3A2E2A",
      skin: "#F6D3A8",
      accent1: "#F2A93B",
      accent2: "#E2603C",
      accent3: "#5B8DBF",
      accent4: "#4E7A51",
      accent5: "#8E6FB8",
      white: "#FFF8EE",
    },
    shapes: "Soft rounded shapes, floppy ears and tails, big rounded paws. Curves are gentle, never sharp.",
    proportions: "Head about 40% of figure height. Long ears or tails are part of the silhouette. Limbs are short and thick.",
    face: "Big oval eyes with a highlight dot, a small rounded nose, a soft curved mouth. Face sits low on the head, close to the muzzle.",
    shading: "None, except the tinted outline itself, which is each fill darkened by 36%. That tint is the only shading.",
    texture: "Visible paper grain, 0.22, the strongest of the flat styles. A warm, printed-book feel.",
    background: "Soft flat sky, gentle hills as wide low ellipses, a few clouds. Everything sits on a warm ground band.",
    lineQuality: "Medium weight, 4.0 px, tinted to each fill instead of black. Outlines feel like part of the shape, not ink on top.",
    motion: "Soft and springy. Slow ease-outs, gentle bounces, characters lean into movement.",
    fit: { character: 95, animal: 95, hardware: 25, space: 20, map: 45, history: 50, landscape: 60, diagram: 55, portrait: 70 },
    best: ["character", "animal"],
    worst: [
      { subject: "hardware", reason: "Tinted outlines and soft shapes turn a machine into a toy." },
      { subject: "space", reason: "Warm paper grain and soft light cannot hold a black void or a glowing ring." },
    ],
    badAt: "Machines, space, hard edges, technical diagrams, anything that must look precise.",
  },

  "cosmic-explainer": {
    id: "cosmic-explainer",
    name: "Cosmic Explainer",
    tagline: "No outlines, flat colour and soft gradients, diagrams that explain.",
    origin: "learned",
    outline: { mode: "none", width: 0, color: null },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.05,
    bloom: 7,
    fill: "flat+gradient",
    palette: {
      sky: "#D4FCE4",
      sky2: "#F4ECE4",
      ground: "#C9E8C0",
      ink: "#220951",
      skin: "#F5C3F4",
      accent1: "#F7C54E",
      accent2: "#C75054",
      accent3: "#5A6BF2",
      accent4: "#2CD0F2",
      accent5: "#5E27A1",
      white: "#FFFFFF",
    },
    shapes: "Clean geometric shapes with soft gradients. Figures are built from a few large flat parts. Diagrams use bars, arrows, and labelled callouts.",
    proportions: "Measured on the reference study: head width 0.73 times head height; head width 0.98 times torso width; legs 0.44 times body height. Head and torso are nearly the same width, which is the style's signature proportion.",
    face: "Minimal face: two dot eyes and a small mouth on a large plain head. The face is a small detail on a big shape, never the focus.",
    shading: "Soft radial gradients on large shapes, plus a 7 px bloom halo on bright parts. No cel shadow, no hard shadow edge.",
    texture: "Almost none: flat-fill ratio 0.88 measured, grain about 10 on the study scale, outline density 0.0055. Surfaces read as clean vector.",
    background: "Pale gradient background, mint to cream, that dominates the palette. The background is light so saturated figure accents pop. Measured top background tones: #D4FCE4, #ECF4E4, #E4F4E4, #F4ECE4.",
    lineQuality: "No outlines at all. Edges come from colour contrast between adjacent flat shapes.",
    motion: "Smooth and deliberate. Slow linear pans, hard cuts between shots, hold-then-push camera moves. No bounce, no wobble.",
    fit: { character: 85, animal: 85, hardware: 70, space: 90, map: 80, history: 85, landscape: 70, diagram: 95, portrait: 60 },
    best: ["diagram", "space", "history"],
    worst: [
      { subject: "portrait", reason: "Faces are minimal by design; a portrait needs a face, and this style gives it two dots." },
      { subject: "hardware", reason: "Works for a simplified rocket diagram, but not for a rocket that must look like hardware." },
    ],
    badAt: "Portraits, fine facial expression, photoreal detail. Colour alone does not name a part across shots: the same part can change colour between scenes, so name parts by shape and position, not by colour.",
  },

  "map-journal": {
    id: "map-journal",
    name: "Map Journal",
    tagline: "Paper maps, dashed routes, and a narrator's eye.",
    origin: "learned",
    outline: { mode: "fixed", width: 2.5, color: "#1B1926" },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.3,
    bloom: 3,
    fill: "flat",
    palette: {
      sky: "#EFE7D3",
      ground: "#C9BFA3",
      ink: "#1B1926",
      skin: "#E8C39A",
      accent1: "#C75054",
      accent2: "#3A6EA5",
      accent3: "#5E7A4E",
      accent4: "#8A6D3B",
      accent5: "#2F4B7C",
      white: "#F7F2E6",
    },
    shapes: "Maps first: coastlines, borders, graticule lines, dashed routes, location pins. Figures are small and simple; the map carries the scene.",
    proportions: "Figures are small against the map, about one tenth of frame height. Landmarks are oversized so they read on the map.",
    face: "Faces are rarely shown. When they are, they are a plain circle with two dots. The map, not the face, tells the story.",
    shading: "Soft bloom, 3 px, on highlighted route points only. Otherwise flat paper colour.",
    texture: "Strong paper grain, 0.3, the heaviest in the registry. The frame should feel like a printed page.",
    background: "Paper background, warm off-white. A faint graticule grid sits behind the map. The horizon is a drawn line, not a gradient.",
    lineQuality: "Thin fixed outline, 2.5 px. Routes are dashed lines with arrowheads. Borders are crisp.",
    motion: "Slow map pans and zooms into a pinned location. Cuts on a new map, never a dissolve.",
    fit: { character: 40, animal: 35, hardware: 45, space: 30, map: 98, history: 80, landscape: 75, diagram: 85, portrait: 50 },
    best: ["map", "diagram", "history"],
    worst: [
      { subject: "character", reason: "Figures are tiny map furniture here; a character-led scene has nothing to hold onto." },
      { subject: "space", reason: "Paper and graticule cannot hold a void or a glowing object." },
    ],
    badAt: "Characters, animals, space, anything where a face or a body is the subject.",
  },

  "bold-history": {
    id: "bold-history",
    name: "Bold History",
    tagline: "Crisp thick borders, flat saturated colour, poster energy.",
    origin: "learned",
    outline: { mode: "fixed", width: 5.0, color: "#0F172A" },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.14,
    bloom: 3,
    fill: "flat",
    palette: {
      sky: "#BFE0F5",
      ground: "#7FB069",
      ink: "#0F172A",
      skin: "#F4C89A",
      accent1: "#E63946",
      accent2: "#F4A259",
      accent3: "#2A6F97",
      accent4: "#BCB8B1",
      accent5: "#6D597A",
      white: "#FFFFFF",
    },
    shapes: "Big simple shapes with hard edges: round country-style figures, blocky borders, thick flags. Shapes are posters, not illustrations.",
    proportions: "Figures are round and short, about as wide as they are tall. Heads are large and round.",
    face: "Two dot eyes and a straight mouth on a round face. Flags and borders do the talking; the face stays neutral.",
    shading: "None except a 3 px bloom on highlights. Flat saturated fills carry the whole image.",
    texture: "Light grain, 0.14. Surfaces stay clean and poster-like.",
    background: "Flat sky, flat ground, a bold border or flag band. The background is a stage, not a place.",
    lineQuality: "Thick fixed outline, 5.0 px, crisp and poster-like. Borders are as important as the shapes they hold.",
    motion: "Snappy. Hard cuts, quick pops, no ease-in drift. Things arrive, they do not glide in.",
    fit: { character: 70, animal: 65, hardware: 40, space: 35, map: 85, history: 95, landscape: 50, diagram: 70, portrait: 55 },
    best: ["history", "map"],
    worst: [
      { subject: "space", reason: "Flat poster colour has no glow and no darkness to hold a space scene." },
      { subject: "hardware", reason: "A machine drawn as a round poster figure stops reading as a machine." },
    ],
    badAt: "Realism, subtle light, space, detailed machines, soft emotion.",
  },

  "technical-realism": {
    id: "technical-realism",
    name: "Technical Realism",
    tagline: "Real hardware, counted parts, real light and real physics.",
    origin: "own",
    outline: { mode: "none", width: 0, color: null },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.12,
    bloom: 2,
    fill: "detailed",
    palette: {
      sky: "#0B1026",
      sky2: "#1B2A4A",
      ground: "#3A3F4A",
      ink: "#0A0A0A",
      skin: "#C9A186",
      accent1: "#FF7A1A",
      accent2: "#FFD166",
      accent3: "#B8C4D6",
      accent4: "#5A6B7F",
      accent5: "#E8EDF2",
      white: "#FFFFFF",
    },
    shapes: "Hardware built from counted parts: engine bells, tile grids, fins, weld lines, rings, flaps. Every part is a real part with a real count. No invented detail.",
    proportions: "True proportions from the real object. A rocket is tall and thin; a tower is taller. Never squash a machine to fit a cute proportion.",
    face: "No faces. If a person appears, they are small, in a suit or uniform, and the hardware stays the subject.",
    shading: "Real light: a hot white-orange flame core, shock diamonds in the exhaust, plasma gradient white to orange on reentry, rim light on the sun side, deep shadow on the far side.",
    texture: "Fine detail texture: heat-shield tile grids, brushed metal, weld seams, dust and smoke. Grain 0.12, just enough to kill the vector look.",
    background: "Dark space or a real place: a launch pad, a coastline, Earth with continents, cloud swirls, and a day-night terminator. The background is a real environment, not a colour band.",
    lineQuality: "No outlines. Edges come from light, shadow, and material change.",
    motion: "Physics motion: thrust, arcs, flips, tumbles, gimbal, flap actuation. Things move the way mass moves, with weight and delay.",
    fit: { character: 20, animal: 15, hardware: 98, space: 85, map: 30, history: 40, landscape: 70, diagram: 60, portrait: 30 },
    best: ["hardware", "space", "landscape"],
    worst: [
      { subject: "character", reason: "A character drawn with counted hardware parts stops reading as a person; it reads as a machine wearing a face." },
      { subject: "animal", reason: "Animals need soft organic shapes; this style gives them panel lines and tile grids." },
    ],
    badAt: "Characters, animals, faces, cute or soft subjects, anything that needs a simple readable silhouette.",
  },

  "physics-glow": {
    id: "physics-glow",
    name: "Physics Glow",
    tagline: "Black shadow, a bright ring, and light bent by gravity.",
    origin: "own",
    outline: { mode: "none", width: 0, color: null },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.05,
    bloom: 9,
    fill: "glow",
    palette: {
      sky: "#05060F",
      sky2: "#0D1030",
      ground: "#05060F",
      ink: "#000000",
      skin: "#FFB37A",
      accent1: "#FF6A00",
      accent2: "#FFC46B",
      accent3: "#FF3D00",
      accent4: "#7A1E00",
      accent5: "#8A7BFF",
      white: "#FFF6E8",
    },
    shapes: "One black shadow disc, one thin bright photon ring hugging it, one tilted glowing disk. Everything else is starfield. The composition is a single object in a void.",
    proportions: "The shadow takes about a third of the frame. The ring is thin, a few percent of the shadow radius. The disk is wider than it is tall, tilted near edge-on.",
    face: "No faces, no figures. The subject is a physical object, not a character.",
    shading: "Temperature ramp by radius: white-hot at the inner edge, orange in the middle, deep red outside. One side is brighter than the other, Doppler beaming, the side turning toward the viewer.",
    texture: "Almost none on the object; the starfield carries a faint blue-purple nebula wash. Subtle flicker, like turbulence.",
    background: "Black void with stars. No ground, no horizon, no sky band. The far side of the disk is lensed into a thin bright arc above the shadow.",
    lineQuality: "No outlines. The ring is a glow, not a line. Edges are light falloff.",
    motion: "Very slow: the disk turns, clumps orbit at Keplerian speeds, the camera pushes in from 1.00x to 1.07x over 20 seconds. Nothing hurries.",
    fit: { character: 10, animal: 10, hardware: 30, space: 98, map: 10, history: 15, landscape: 40, diagram: 55, portrait: 10 },
    best: ["space"],
    worst: [
      { subject: "character", reason: "There is no face, no body, and no ground in this style; a character would be a glowing smear in a void." },
      { subject: "map", reason: "A map needs paper, borders, and labels. This style has a black void." },
    ],
    badAt: "Everything except glowing physics objects in space. One subject, done properly.",
  },

  "golden-hour-realism": {
    id: "golden-hour-realism",
    name: "Golden Hour Realism",
    tagline: "Low sun, warm light on one side, cool shadow on the other.",
    origin: "own",
    outline: { mode: "none", width: 0, color: null },
    boil: { wobbleScale: 0, stepFrames: 0 },
    grain: 0.28,
    bloom: 5,
    fill: "detailed",
    palette: {
      sky: "#2B2A6B",
      sky2: "#E8823A",
      ground: "#3D5A45",
      ink: "#1A1426",
      skin: "#E8B98A",
      accent1: "#FFC46B",
      accent2: "#FF7A2A",
      accent3: "#7A5A8A",
      accent4: "#2E4A6B",
      accent5: "#F5E6C8",
      white: "#FFF3D6",
    },
    shapes: "Real forms with directional light: a ship, a wall, a landscape. Sails and cloth billow toward the viewer and shade from a surface normal against the sun, so light falls across the curve, not as a flat gradient.",
    proportions: "True proportions from the real subject. The subject sits slightly off centre, rule of thirds, with sky and foreground in balance.",
    face: "Faces are small and in shadow or rim light. The light, not the face, is the subject.",
    shading: "Directional: gold on the sun side fading to grey-violet shadow, fold shadows that curve with the billow, a bright corner where the sun catches the cloth, warm rim light on the sun edge.",
    texture: "Filmic grade: warm highlights, cool shadows, vignette, grain 0.28, a whisper of blur. Weathered surfaces carry per-plank colour variation and grain streaks.",
    background: "A gradient sky, deep indigo at the top through violet and burning orange to gold at the horizon. The sun is a disc with a soft glow and a haze veil, not a flat circle. Clouds are lit from below in pink and amber, darker on top.",
    lineQuality: "No outlines. Edges come from light against shadow and from haze.",
    motion: "Slow and calm: a slow drift, a gentle swell, light changing over minutes. Nothing snappy.",
    fit: { character: 35, animal: 50, hardware: 35, space: 15, map: 40, history: 55, landscape: 98, diagram: 30, portrait: 75 },
    best: ["landscape", "portrait"],
    worst: [
      { subject: "space", reason: "Golden light needs an atmosphere and a horizon; space has neither." },
      { subject: "diagram", reason: "A diagram needs flat clarity; this style wraps everything in haze, vignette, and grain." },
    ],
    badAt: "Diagrams, maps, space, fast action, anything that needs crisp flat legibility.",
  },
};

// Legacy brand-named ids from the first drop-in patch. They still work,
// so old scenes keep rendering, but they are aliases now, not styles.
// New scenes must use the descriptive ids above. No new alias may be added.
export const LEGACY_ALIASES = {
  peppa: "flat-preschool",
  bluey: "gentle-preschool",
  kurzgesagt: "cosmic-explainer",
  johnny_harris: "map-journal",
  history_short: "bold-history",
};

export const STYLE_IDS = Object.keys(STYLES);

/** Normalise any id the engine accepts to its descriptive style id. */
export function normalizeStyleId(id) {
  if (!id) return null;
  if (STYLES[id]) return id;
  if (LEGACY_ALIASES[id]) return LEGACY_ALIASES[id];
  return null;
}

export function getStyle(id) {
  const nid = normalizeStyleId(id);
  return nid ? STYLES[nid] : null;
}
