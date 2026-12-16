import { compileScene } from "../renderer/compile.mjs";

// The player uses the same seek function as MP4 export. Only playback
// follows the audio clock. A paused frame has no dependency on time.
export function preview(scene, wav) {
  const { html, errors } = compileScene(scene, ".");
  if (errors.length) throw Error(JSON.stringify(errors));
  return html.replace(
    "</body>",
    () => `
<style>
html,body{width:100%;height:100%;background:#172d36;color:#fff8e5;font:16px system-ui}
body{display:grid;grid-template-rows:1fr auto;justify-items:center;padding:16px;gap:12px}
#screen{position:relative;width:100%;overflow:hidden}
#stage{position:absolute;left:50%;top:50%;transform-origin:center;border-radius:24px}
footer{width:min(100%,1000px);display:grid;gap:12px}
nav,section{display:flex;align-items:center;gap:6px}
nav{overflow:auto;padding-bottom:4px}
button{cursor:pointer;background:#284752;color:inherit;font:600 14px system-ui;padding:10px 14px;
border:none;border-radius:10px;white-space:nowrap;flex:1}
button:hover{background:#38646b}
button[aria-current=true],#play{background:#ffd363;color:#172d36}
#play{flex:none;width:80px}
input{flex:1;min-width:30px;accent-color:#73d6d5}
output{font:14px monospace;min-width:9ch;text-align:right}
p{text-align:center;font-size:clamp(16px,2vw,22px);font-weight:600}
</style>
<div id="screen"></div>
<footer>
<p></p>
<section><button id="play">Play</button><input type="range" min="0" step="1" value="0" aria-label="Frame"><output></output></section>
<nav aria-label="Jump to beat"></nav>
</footer>
<audio preload="auto" src="data:audio/wav;base64,${wav.toString("base64")}"></audio>
<script type="module">
const el=s=>document.querySelector(s);
const screen=el('#screen'), stage=el('#stage'), audio=el('audio'), play=el('#play'), slider=el('input');
screen.append(stage);
new ResizeObserver(()=>{
 const scale=Math.min(screen.clientWidth/1920,screen.clientHeight/1080);
 stage.style.transform='translate(-50%,-50%) scale('+scale+')';
}).observe(screen);
const {events,meta:{fps,duration}}=window.__hmeScene;
slider.max=duration-1;
await window.__hme.ready;
const buttons=events.map(({id,f})=>{
 const button=document.createElement('button');
 button.textContent=id.replace('draw-','Step ').replace(/^./,c=>c.toUpperCase());
 button.onclick=()=>jump(f);
 el('nav').append(button);
 return button;
});
let last=-1;
function draw(f) {
 if(last===f)return;
 last=f;
 window.__hme.seek(f);
 slider.value=f;
 el('output').textContent=f+' / '+(duration-1);
 const index=events.findLastIndex(b=>b.f<=f);
 el('p').textContent=events[index].note;
 buttons.forEach((b,i)=>b.setAttribute('aria-current',i===index));
}
function jump(f){audio.currentTime=f/fps;draw(f)}
slider.oninput=()=>{audio.pause();jump(+slider.value)};
play.onclick=()=>audio.paused?audio.play():audio.pause();
audio.onpause=()=>play.textContent='Play';
audio.onplay=()=>play.textContent='Pause';
function tick(){
 if(!audio.paused || audio.ended)draw(Math.min(duration-1,Math.floor(audio.currentTime*fps)));
 requestAnimationFrame(tick);
}
draw(0);
tick();
</script></body>`,
  );
}
