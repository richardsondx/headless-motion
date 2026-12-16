import { normalizeTracks } from "./normalize.mjs";
import schema from "../src/scene/scene.schema.json";
import { checkSchema } from "../src/scene/schema-walk.mjs";
import { sampleScene, resolveColor, TRANSFORM_DEFAULTS } from "../src/scene/evaluate.mjs";

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function only(obj, fields, id) {
  for (const key of Object.keys(obj)) {
    requireValue(fields.includes(key), id + ": unsupported " + key);
  }
}

function plan(scene) {
  const [error] = checkSchema(schema, scene);
  if (error) throw new Error(error.path + " " + error.message);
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
    if (n.visible) dynamic.add(n.id);
  }
  for (const t of scene.timeline) {
    const n = nodes.get(t.node);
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

function compile(n, palette) {
  const { w, h, x, y } = n.box;
  const p = n.props;
  const path = p.kind === "path" ? new Path2D(p.d) : new Path2D();
  if (p.kind === "rect") path.roundRect(0,0,w,h,p.radius ?? 0);
  if (p.kind === "ellipse") path.ellipse(w/2,h/2,w/2,h/2,0,0,2*Math.PI);
  const color = v => {
    const hex = resolveColor(v, palette);
    requireValue(hex, n.id + ": unknown color " + v);
    return hex;
  };
  let gradient;
  if (typeof p.fill === "object") {
    requireValue(p.fill.type === "linear", n.id + ": only linear gradients supported");
    const a = p.fill.angle * Math.PI / 180;
    const dx = Math.sin(a), dy = -Math.cos(a);
    const r = (Math.abs(w*dx) + Math.abs(h*dy))/2;
    const stops = p.fill.stops.map(s => [s.at, color(s.color) + Math.round(255 * (s.alpha ?? 1)).toString(16).padStart(2,"0")]);
    gradient = ctx => {
      const g = ctx.createLinearGradient(w/2-r*dx,h/2-r*dy,w/2+r*dx,h/2+r*dy);
      for (const stop of stops) g.addColorStop(...stop);
      return g;
    };
  } else if (p.fill && p.fill !== "none") color(p.fill);
  if (p.stroke) color(p.stroke.color);
  return (ctx, s) => {
    if (!s.visible || s["transform.opacity"] <= 0) return;
    const ax = s["transform.anchorX"] ?? w/2, ay = s["transform.anchorY"] ?? h/2;
    ctx.save();
    ctx.translate(x + s["transform.x"] + ax, y + s["transform.y"] + ay);
    ctx.scale(s["transform.scaleX"],s["transform.scaleY"]);
    ctx.rotate(s["transform.rotation"] * Math.PI/180);
    ctx.translate(-ax,-ay);
    ctx.globalAlpha = Math.min(1,s["transform.opacity"]);
    const fill = gradient ? gradient(ctx) : s["props.fill"];
    if (fill && fill !== "none") {
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    if (s["props.stroke.width"] > 0) {
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.lineWidth = s["props.stroke.width"];
      ctx.strokeStyle = s["props.stroke.color"];
      ctx.stroke(path);
    }
    ctx.restore();
  };
}

export function createPlayer(canvas, input, { cache = true } = {}) {
  const scene = structuredClone(normalizeTracks(input));
  const live = plan(scene);
  const { width, height, duration, fps = 24 } = scene.meta;
  const moving = new Set(live.map(n => n.id));
  const ordered = [...scene.nodes].sort((a,b) => a.z-b.z);
  const draws = ordered.map(n => compile(n,scene.palette));
  const first = sampleScene(scene,0);
  const index = ordered.findIndex(n => moving.has(n.id));
  const count = cache ? (index < 0 ? ordered.length : index) : 0;
  const active = cache ? { ...scene, nodes: live } : scene;
  // Only merge a contiguous background so foreground occlusion is preserved.
  const bg = count && new OffscreenCanvas(width,height);
  if (bg) {
    const c = bg.getContext("2d");
    for (let i=0;i<count;i++) draws[i](c, first[ordered[i].id]);
  }
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const stats = { shapes: ordered.length, cached: count, sampled: active.nodes.length };
  function seek(frame) {
    requireValue(Number.isInteger(frame) && frame >= 0 && frame < duration, "Frame out of range");
    const state = active.nodes.length ? sampleScene(active,frame) : first;
    ctx.clearRect(0,0,width,height);
    if (bg) ctx.drawImage(bg,0,0);
    for (let i=count;i<ordered.length;i++) {
      const id = ordered[i].id;
      draws[i](ctx,state[id] ?? first[id]);
    }
  }
  return { seek, stats, duration, fps };
}

export function renderVideo(scene, { onProgress, signal, cache = true } = {}) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL("./encode.js",import.meta.url), { type:"module" });
    function finish(fn,value) {
      worker.terminate();
      signal?.removeEventListener("abort",abort);
      fn(value);
    }
    const abort = () => finish(reject,signal.reason);
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort",abort,{ once:true });
    worker.onerror = e => finish(reject,new Error(e.message));
    worker.onmessage = ({data}) => {
      if (data.error) finish(reject,new Error(data.error));
      else if (data.blob) finish(resolve,data.blob);
      else onProgress?.(data.progress);
    };
    try { worker.postMessage({scene,cache}); } catch (e) { finish(reject,e); }
  });
}
