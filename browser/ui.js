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
  player = createPlayer($("canvas"),input);
  scene = input;
  slider.max = player.duration-1;
  seek(0);
  const {id,width,height} = input.meta;
  $("#info").textContent = [id,width+" × "+height,player.fps+" fps",player.stats.cached+" of "+player.stats.shapes+" shapes cached"].join("  ·  ");
  status.textContent = "Ready";
}
slider.oninput = () => { pause(); if (player) seek(+slider.value); };
$("#play").onclick = () => {
  if (!player || raf) return pause();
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
  try { if (e.target.files.length) load(JSON.parse(await e.target.files[0].text())); }
  catch (err) { status.textContent = err.message; }
  e.target.value = "";
};
$("#export").onclick = async () => {
  if (job) return job.abort();
  if (!player) return;
  job = new AbortController();
  $("#export").textContent = "Cancel";
  $("#open").disabled = true;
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
    $("#open").disabled = false;
    $("#export").textContent = "Export WebM ↓";
  }
};
try { load(await (await fetch("./orbit.json")).json()); }
catch (e) { status.textContent = e.message; }
