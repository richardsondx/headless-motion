import schema from "../src/scene/scene.schema.json" with { type: "json" };
import { checkSchema } from "../src/scene/schema-walk.mjs";
import { resolveColor, TRANSFORM_DEFAULTS } from "../src/scene/evaluate.mjs";

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const aliases = new Map([
  ...Object.keys(TRANSFORM_DEFAULTS).map(k => [k, "transform." + k]),
  ["rotate", "transform.rotation"], ["transform.rotate", "transform.rotation"],
  ["fill", "props.fill"], ["stroke.color", "props.stroke.color"], ["stroke.width", "props.stroke.width"],
]);

// Only strip commas outside string literals. Reject duplicate fields before
// JSON.parse can silently discard a value, even in strict mode.
function parseText(text, repair, log) {
  if (repair) {
    const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fenced && !fenced[1].includes("```")) {
      log("/", "Removed Markdown fence");
      text = fenced[1];
    }
  }
  const objects = [];
  let result = "", start = 0;
  for (let i=0; i<text.length; i++) {
    if (text[i] === "{") objects.push(new Set());
    if (text[i] === "}") objects.pop();
    if (text[i] === '"') {
      const from = i;
      while (++i < text.length && text[i] !== '"') if (text[i] === "\\") i++;
      let j = i+1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === ":" && objects.length) {
        const name = JSON.parse(text.slice(from,i+1));
        if (objects.at(-1).has(name)) throw Error("Duplicate field " + name + " at offset " + from);
        objects.at(-1).add(name);
      }
    } else if (repair && text[i] === ",") {
      let j = i+1, k = i-1;
      while (j < text.length && /\s/.test(text[j])) j++;
      while (k >= 0 && /\s/.test(text[k])) k--;
      if ((text[j] === "}" || text[j] === "]") && !/[,{\[]/.test(text[k])) {
        result += text.slice(start,i);
        start = i+1;
        log("/", "Removed trailing comma at offset " + i);
      }
    }
  }
  return JSON.parse(result + text.slice(start));
}

function correct(s, log) {
  if (!object(s)) return;
  function set(obj,key,value,path) {
    log(path + "/" + key, (Object.hasOwn(obj,key) ? JSON.stringify(obj[key]) : "missing") +
      " → " + JSON.stringify(value));
    obj[key] = value;
  }
  function color(obj,key,path) {
    if (typeof obj?.[key] === "string" && /^#[0-9a-f]{3}$/i.test(obj[key])) {
      set(obj,key,"#" + [...obj[key].slice(1)].map(c => c+c).join(""),path);
    }
  }
  for (const [key,value] of Object.entries({fonts:[],events:[],palette:{},timeline:[]})) {
    if (!Object.hasOwn(s,key)) set(s,key,value,"");
  }
  if (object(s.meta) && !Object.hasOwn(s.meta,"fps")) set(s.meta,"fps",24,"/meta");
  if (object(s.palette)) for (const key of Object.keys(s.palette)) {
    color(s.palette,key,"/palette");
    color(s.palette[key],"color","/palette/"+key);
  }
  if (Array.isArray(s.nodes)) s.nodes.forEach((n,i) => {
    if (!object(n)) return;
    const path = "/nodes/"+i;
    if (!Object.hasOwn(n,"parent")) set(n,"parent",null,path);
    const p = n.props;
    if (!object(p)) return;
    if (p.kind === "rectangle") set(p,"kind","rect",path+"/props");
    if (p.kind === "circle" && Number.isFinite(n.box?.w) && n.box.w === n.box.h) {
      set(p,"kind","ellipse",path+"/props");
    }
    color(p,"fill",path+"/props");
    color(p.stroke,"color",path+"/props/stroke");
    if (Array.isArray(p.fill?.stops)) p.fill.stops.forEach((stop,j) =>
      color(stop,"color",path+"/props/fill/stops/"+j));
  });
  if (Array.isArray(s.timeline)) s.timeline.forEach((t,i) => {
    if (!object(t)) return;
    const path = "/timeline/"+i;
    if (aliases.has(t.prop)) set(t,"prop",aliases.get(t.prop),path);
    if (!Array.isArray(t.keys)) return;
    if (["props.fill","props.stroke.color"].includes(t.prop)) {
      t.keys.forEach((k,j) => color(k,"v",path+"/keys/"+j));
    }
    const frames = t.keys.map(k => k?.f);
    if (frames.every(Number.isInteger) && new Set(frames).size === frames.length &&
        frames.some((f,j) => j && f < frames[j-1])) {
      t.keys.sort((a,b) => a.f-b.f);
      log(path+"/keys","Sorted frames " + frames.join(", ") + " → " + t.keys.map(k=>k.f).join(", "));
    }
  });
}

export function prepare(input, options) {
  return preparePlayer(input,options).report;
}

export function preparePlayer(input, {autoRepair = true} = {}) {
  let live;
  const repairs = [], warnings = [], errors = [];
  const log = (path,message) => repairs.push({path,message});
  let scene = null;
  try {
    scene = typeof input === "string" ? parseText(input,autoRepair,log) : structuredClone(input);
    if (autoRepair) correct(scene,log);
    for (const error of checkSchema(schema,scene)) {
      const match = error.path.match(/^\/nodes\/(\d+)\/props\/kind$/);
      const node = match && scene.nodes[match[1]];
      if (node?.props?.kind === "circle" && node.box?.w !== node.box?.h) {
        errors.push(error.path+": circle needs equal width and height. Choose ellipse or specify a diameter.");
      } else {
        errors.push(error.path+" "+error.message);
      }
    }
    if (!errors.length) {
      live = plan(scene);
      if (scene.meta.duration > 1 && !scene.timeline.length && !scene.nodes.some(n=>n.visible))
        warnings.push("No motion tracks. Every frame will look the same.");
    }
  } catch (e) {
    errors.push(e.message);
  }
  return { live, report: { valid: !errors.length, repairs, warnings, errors, scene: errors.length ? null : scene } };
}

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function only(obj, fields, id) {
  for (const key of Object.keys(obj)) {
    requireValue(fields.includes(key), id + ": unsupported " + key);
  }
}

function plan(scene) {
  only(scene, ["schema","meta","palette","fonts","nodes","timeline","events"], "Browser scene");
  const { width, height, duration } = scene.meta;
  requireValue(width * height <= 16777216 && width <= 8192 && height <= 8192 && duration <= 36000,
    "Canvas or duration exceeds browser limits");
  const nodes = new Map();
  const dynamic = new Set();
  for (const n of scene.nodes) {
    requireValue(!(n.id in {}) && !nodes.has(n.id), "Invalid or duplicate ID " + n.id);
    nodes.set(n.id, n);
    only(n, ["id","type","box","parent","props","z","visible","transform"], n.id);
    const p = n.props;
    requireValue(n.type === "shape" && ["rect","ellipse","path"].includes(p.kind), n.id + ": expected rect, ellipse or path");
    only(p, ["kind","d","radius","fill","stroke"], n.id);
    if (p.stroke) only(p.stroke, ["color","width"], n.id);
    if (p.kind === "path") requireValue(p.d, n.id + ": expected SVG d");
    if (typeof p.fill === "object") {
      requireValue(p.fill.type === "linear", n.id + ": only linear gradients supported");
      for (const stop of p.fill.stops) requireValue(resolveColor(stop.color,scene.palette),n.id+": unknown gradient color "+stop.color);
    } else if (p.fill && p.fill !== "none") {
      requireValue(resolveColor(p.fill,scene.palette),n.id+": unknown fill "+p.fill);
    }
    if (p.stroke) requireValue(resolveColor(p.stroke.color,scene.palette),n.id+": unknown stroke "+p.stroke.color);
    if (n.visible) dynamic.add(n.id);
  }
  const tracks = new Set();
  for (const t of scene.timeline) {
    const n = nodes.get(t.node);
    requireValue(n, "Missing node " + t.node);
    const id = JSON.stringify([t.node,t.prop]);
    requireValue(!tracks.has(id), t.node+": conflicting tracks for "+t.prop+". Keep one track.");
    tracks.add(id);
    requireValue(new Set(t.keys.map(k=>k.f)).size === t.keys.length,t.node+": duplicate frames for "+t.prop);
    requireValue(t.keys.every(k=>k.f < duration), t.node+": key outside frames 0–"+(duration-1));
    requireValue(t.keys[0].ease === undefined, t.node+": first key cannot specify easing");
    const transform = Object.keys(TRANSFORM_DEFAULTS).some(k => t.prop === "transform." + k);
    requireValue(n && (transform || (t.prop === "props.fill" && typeof n.props.fill === "string") ||
      (n.props.stroke && ["props.stroke.width","props.stroke.color"].includes(t.prop))),
      t.node + ": unsupported track " + t.prop);
    requireValue(t.keys.every((k,i) => (!i || k.f > t.keys[i-1].f) &&
      (transform || t.prop.endsWith(".width") ? Number.isFinite(k.v) : resolveColor(k.v,scene.palette))),
      t.node + ": check key values and order");
    dynamic.add(t.node);
  }
  // Keep whole parent trees together. A moving child needs its static
  // ancestors for world coordinates, even when the parent draws nothing.
  const roots = new Map();
  for (const n of scene.nodes) {
    let root = n;
    for (let depth = 0; root.parent != null; depth++) {
      root = nodes.get(root.parent);
      requireValue(root && depth < nodes.size, n.id + ": missing or cyclic parent");
    }
    roots.set(n.id, root.id);
  }
  const live = new Set([...dynamic].map(id => roots.get(id)));
  return scene.nodes.filter(n => live.has(roots.get(n.id)));
}
