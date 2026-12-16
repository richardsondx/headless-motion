import { sampleTrack, srgbToOklab, oklabToSrgb, COLOR_PATHS } from "../scene/evaluate.mjs";
import { validateScene } from "../scene/validate.mjs";

const hex = /^#[0-9a-f]{6}$/i;
const clamp = x => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b-a)*t;

export function checked(scene) {
  const {errors} = validateScene(scene);
  if (errors.length) throw Error(JSON.stringify(errors.slice(0, 3)));
  return scene;
}

// Keep luminance order, blend the observed swatches, and reserve a little of
// the source contrast so details survive even a low-contrast reference.
function mapper(profile) {
  const labs = profile.palette.map(({hex: value}) => {
    if (!hex.test(value)) throw Error("Invalid swatch");
    return srgbToOklab(value);
  }).sort((a,b) => a[0]-b[0]);
  const lo = labs[0][0], hi = labs.at(-1)[0];
  const accent = labs.reduce((a,b) => Math.hypot(...a.slice(1)) > Math.hypot(...b.slice(1)) ? a : b);
  return value => {
    if (!hex.test(value)) return value;
    const [l,a,b] = srgbToOklab(value);
    const t = clamp((l-.18)/.8);
    const y = mix(lo, hi, t);
    const i = labs.findIndex(c => c[0] >= y);
    const left = labs[Math.max(0,i-1)], right = i < 0 ? labs.at(-1) : labs[i];
    const f = clamp((y-left[0])/Math.max(.001,right[0]-left[0]));
    const chroma = clamp((Math.hypot(a,b)-.05)*8);
    return oklabToSrgb([mix(y,l,.24), ...[1,2].map(k =>
      mix(mix(left[k],right[k],f),accent[k],chroma))]);
  };
}

function retime(scene, curve) {
  if (!Array.isArray(curve) || curve[0] !== 0 || curve.at(-1) !== 1 ||
      curve.some((v,i) => !Number.isFinite(v) || v < curve[i-1])) {
    throw Error("No usable motion curve. Supply a moving clip or omit --motion.");
  }
  if (scene.audio?.length || scene.events?.length || scene.captions?.length ||
      scene.camera || scene.parts?.length || scene.nodes.some(n => !["shape","text"].includes(n.type))) {
    throw Error("Motion transfer requires a silent shape/text scene without camera, parts, captions or events");
  }
  const last = scene.meta.duration-1;
  if (!last || !scene.timeline.length) throw Error("Motion transfer needs an animated scene");
  const clock = Array.from({length:last+1}, (_,f) => {
    const t = f/last*(curve.length-1), i = Math.floor(t);
    return last*mix(curve[i],curve[i+1] ?? 1,t-i);
  });
  for (const track of scene.timeline) {
    if (track.keys.some(k => typeof k.v !== "number")) throw Error("Motion transfer supports numeric tracks only");
    track.keys = clock.map((time,f) => ({f,v:sampleTrack(track,time,false,scene.palette)}));
  }
}

export function applyStyle(profile, input, {motion=false, shot}={}) {
  if (profile.schema !== "hme.style/1" || !profile.palette?.length || !profile.drawing)
    throw Error("Expected hme.style/1");
  const scene = structuredClone(checked(input));
  const paint = mapper(profile);
  function recolor(obj) {
    if (!obj || typeof obj !== "object") return;
    for (const [k,v] of Object.entries(obj)) {
      if (["color","fill","background"].includes(k) && typeof v === "string") obj[k] = paint(v);
      else recolor(v);
    }
  }
  for (const [name,value] of Object.entries(scene.palette ?? {})) {
    if (typeof value === "string") scene.palette[name] = paint(value);
    else recolor(value);
  }
  const {lineHeightFraction,median} = profile.drawing;
  for (const n of scene.nodes) {
    const p = n.props;
    recolor(p);
    if (n.type !== "shape") continue;
    if (p.stroke?.width && lineHeightFraction > 0) {
      const w = p.stroke.width;
      p.stroke.width = Math.min(w*2,Math.max(.5*w,lineHeightFraction*scene.meta.height));
    }
    if (p.kind === "rect" && p.radius && median?.circularity != null)
      p.radius = Math.min(n.box.w/2,n.box.h/2,p.radius*(.45+median.circularity));
  }
  for (const track of scene.timeline) {
    if (COLOR_PATHS.includes(track.prop)) for (const key of track.keys) key.v = paint(key.v);
  }
  if (motion || shot != null)
    retime(scene, shot == null ? profile.motion?.progress : profile.motion?.shots[shot]?.progress);
  return checked(scene);
}

// Painter's order is an area heuristic. Retain a letterbox for non-16:9 inputs.
export function redraw({profile, layers}) {
  const [w,h] = profile.source.raster;
  const [width,height] = w >= h ? [1920,1080] : [1080,1920];
  const s = Math.min(width/w,height/h);
  const box = {x:0,y:0,w:width,h:height};
  const nodes = [{id:"base",type:"shape",parent:null,z:0,box,props:{kind:"rect",fill:profile.palette[0].hex}}];
  for (const [,fill,points,kind,[x,y,a,b]] of layers) {
    const node = {id:"layer-"+nodes.length,type:"shape",parent:null,z:nodes.length};
    if (kind !== "path") {
      nodes.push({...node,box:{x:x*s+(width-w*s)/2,y:y*s+(height-h*s)/2,w:a*s,h:b*s},
        props:{kind,fill}});
      continue;
    }
    const coords = points.map(([x,y]) =>
      Math.round(x*s+(width-w*s)/2)+","+Math.round(y*s+(height-h*s)/2));
    nodes.push({...node,box,
      props:{kind:"path",d:"M"+coords.join(" L")+" Z",fill,stroke:{color:fill,width:Math.ceil(s)}}});
  }
  return checked({schema:"hme.scene/1.0",meta:{id:"study",width,height,fps:24,duration:1,seed:1,register:"dark"},
    fonts:[],palette:{},nodes,timeline:[],events:[]});
}
