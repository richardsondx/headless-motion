import { createPlayer, renderVideo } from "./hme.js";
const $ = selector => document.querySelector(selector);
const slider = $("input[type=range]");
const status = $("#status");
let scene, player, raf, job;
function seek(f) {
  player.seek(f);
  slider.value = f;
  $("output").textContent = String(f).padStart(4,"0") + " / " + (player.duration-1);
}
function pause() {
  cancelAnimationFrame(raf);
  raf = null;
  $("#play").textContent = "▶ Play";
}
function load(input) {
  pause();
  player = createPlayer($("#picture"),input);
  scene = input;
  slider.max = player.duration-1;
  seek(0);
  const {id,width,height} = input.meta;
  $("#info").textContent = [id,width+" × "+height,player.fps+" fps",player.stats.cached+" of "+player.stats.shapes+" shapes cached"].join("  ·  ");
  $("#editor").hidden = true;
  $("#preview").hidden = false;
  status.dataset.state = "rendered";
  status.textContent = "Ready";
  const still = player.duration === 1;
  $("#play").disabled = slider.disabled = still;
  if (still) {
    $("#play").textContent = "Still";
    $("output").textContent = "1 frame";
    status.textContent = "Still image · Add more frames and motion tracks to enable playback.";
    $("#edit").focus({preventScroll:true});
    return;
  }
  $("#play").focus({preventScroll:true});
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) $("#play").click();
}
slider.oninput = () => { pause(); if (player) seek(+slider.value); };
$("#play").onclick = () => {
  if (!player || player.duration === 1) return;
  if (raf != null) return pause();
  const start = performance.now(), first = +slider.value;
  $("#play").textContent = "Ⅱ Pause";
  function tick(now) {
    const f = (first + Math.floor(Math.max(0,now-start)*player.fps/1000)) % player.duration;
    if (f !== +slider.value) seek(f);
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);
};
$("#open").onclick = () => $("#file").click();
$("#file").onchange = async e => {
  try { if (e.target.files.length) submit(await e.target.files[0].text()); }
  catch (err) { report(err); }
  e.target.value = "";
};
$("#export").onclick = async () => {
  if (job) return job.abort();
  if (!player) return;
  job = new AbortController();
  $("#export").textContent = "Cancel";
  $("#edit").disabled = true;
  status.textContent = "Starting encoder…";
  const start = performance.now();
  try {
    const blob = await renderVideo(scene,{signal:job.signal,onProgress:p => {
      status.textContent = "Encoding "+Math.round(p*100)+"%";
    }});
    const link = document.createElement("a");
    link.download = scene.meta.id+".webm";
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
    status.textContent = "Encoded in "+((performance.now()-start)/1000).toFixed(2)+" s";
  } catch (e) { status.textContent = job.signal.aborted ? "Cancelled" : e.message; }
  finally {
    job = null;
    $("#edit").disabled = false;
    $("#export").textContent = "Export WebM ↓";
  }
};
const input = $("#instructions");
function report(error) {
  status.dataset.state = "error";
  status.textContent = error.message;
}
function submit(text) {
  input.value = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,"$1");
  try {
    load(JSON.parse(input.value));
  } catch (error) {
    report(error instanceof SyntaxError
      ? new Error("Paste HME scene JSON. Use Copy agent prompt to give your AI the format. " + error.message)
      : error);
  }
}
$("form").onsubmit = e => { e.preventDefault(); submit(input.value); };
input.onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") $("form").requestSubmit();
};
$("#edit").onclick = () => {
  pause();
  $("#preview").hidden = true;
  $("#editor").hidden = false;
  status.dataset.state = "idle";
  status.textContent = "Ready";
  input.focus();
};
$("#example").onclick = async () => {
  try {
    const response = await fetch("./orbit.json");
    if (!response.ok) throw new Error("Example unavailable");
    submit(await response.text());
  } catch (error) { report(error); }
};

const dialog = $("dialog");
const address = new URL("./",location.href).href;
$("#prompt").value = `Act as my animation director. Use Headless Motion at ${address}#instructions in a browser that can reach that URL. If I haven't supplied a creative brief, ask what to animate. You are the creative model. Translate my brief into a complete hme.scene/1.0 JSON object.

Open the page. If a preview is showing, click Edit instructions. Paste the entire object into #instructions (Scene instructions), then click #run (Render). Do not paste JavaScript or prose. Read #status and correct any errors. Inspect the start, middle and end by moving the Frame slider. Revise via Edit instructions. When satisfied, click Export WebM and save the download. Return the video and scene JSON. If browser access is unavailable, return just the complete JSON for me to paste.

Use 1920×1080. Use integer frames starting at 0. Duration counts frames. Use unique IDs, numeric z order, pixel boxes, parent null or an existing node ID, rect, ellipse or path with SVG d. Use hex colors, fill "none" or palette keys, optional stroke {"color":"#ffffff","width":3}. Use these exact timeline prop names: transform.x and transform.y (offsets from the box), transform.rotation (degrees), transform.scale, transform.opacity (0 to 1), props.fill (solid color) or props.stroke.color. Keys must be ordered. Use only shapes. No text nodes, images, audio, cameras or scripts. The output is silent. The example at ${address}orbit.json shows parent motion.

Minimal working scene (adapt to my brief):
{"schema":"hme.scene/1.0","meta":{"id":"transit","width":1920,"height":1080,"duration":96,"fps":24,"seed":1,"register":"dark"},"palette":{},"fonts":[],"nodes":[{"id":"sky","type":"shape","parent":null,"z":0,"box":{"x":0,"y":0,"w":1920,"h":1080},"props":{"kind":"rect","fill":"#080e24"}},{"id":"moon","type":"shape","parent":null,"z":1,"box":{"x":80,"y":460,"w":160,"h":160},"props":{"kind":"ellipse","fill":"#a4dfff"}}],"timeline":[{"node":"moon","prop":"transform.x","keys":[{"f":0,"v":0},{"f":95,"v":1600}]}],"events":[]}`;
$("#guide").onclick = () => dialog.showModal();
$("#close").onclick = () => dialog.close();
async function copy(label) {
  try {
    await navigator.clipboard.writeText($("#prompt").value);
    label.textContent = "Copied ✓";
    setTimeout(() => label.textContent = "Copy agent prompt",2200);
  } catch {
    if (!dialog.open) dialog.showModal();
    $("#prompt").select();
    $("#again").textContent = "Press Ctrl/Cmd + C";
  }
}
$("#copy").onclick = () => copy($("#copy span"));
$("#again").onclick = () => copy($("#again"));
if (location.hash === "#instructions") input.focus();

// A seeded illustration of the motion curves, drawn once per viewport size.
function ribbon() {
  const canvas = $("#art");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const r = Math.min(2,devicePixelRatio);
  canvas.width = w*r;
  canvas.height = h*r;
  const ctx = canvas.getContext("2d");
  ctx.scale(r,r);
  ctx.globalCompositeOperation = "lighter";
  let seed = 123;
  const rand = () => (seed = seed*16807 % 2147483647)/2147483647;
  const y = (x,t) => h*(.53+.18*Math.sin(x*6.5-2.9+t*.86)+
    .14*Math.sin(x*8.2+1+t*2.6)+.11*t);
  for (let i=0;i<1300;i++) {
    const x=rand(), t=rand()*2-1;
    ctx.fillStyle = "rgba(115,168,255,"+rand()*.56+")";
    ctx.fillRect(x*w,y(x,t)+(rand()-.5)*h*.65,rand()*1.5,1);
  }
  for (let i=0;i<560;i++) {
    const t = rand()*2-1;
    const offset = (rand()-.5)*h*.045;
    const glow = i<85;
    ctx.beginPath();
    for (let j=0;j<=240;j++) {
      const x=j/240;
      ctx.lineTo(x*w,y(x,t)+offset);
    }
    ctx.lineWidth = glow ? h*.07*rand()+4 : .28+rand()*.8;
    ctx.strokeStyle = glow ? "rgba(12,69,250,.045)" :
      (i%9===0 ? "rgba(130,213,255,.6)" : "rgba(23,95,255,.26)");
    ctx.stroke();
  }
}
ribbon();
new ResizeObserver(ribbon).observe($("#art"));
