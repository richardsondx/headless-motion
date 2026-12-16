import { prepare, preparePlayer } from "./normalize.mjs";
import { sampleScene, resolveColor } from "../src/scene/evaluate.mjs";
export { prepare };

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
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

export function createPlayer(canvas, input, { cache = true, autoRepair = true } = {}) {
  const { report, live } = preparePlayer(input,{autoRepair});
  if (!report.valid) throw Object.assign(new Error(report.errors.join("\n")), { report });
  const { scene } = report;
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
  return { seek, stats, duration, fps, report };
}

export function renderVideo(scene, { onProgress, signal, format = "webm", cache = true, autoRepair = true } = {}) {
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
    try { worker.postMessage({scene,cache,autoRepair,format}); } catch (e) { finish(reject,e); }
  });
}
