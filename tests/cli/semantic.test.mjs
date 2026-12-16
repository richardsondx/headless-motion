import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {compose} from "../../src/styles/compose.mjs";
import {learnStyle} from "../../src/cli/style.mjs";
import {sampleScene} from "../../src/scene/evaluate.mjs";

const load = p => JSON.parse(readFileSync("docs/style/"+p));
const reef = load("briefs/reef.json");
const study = load("teeth.style.json");

test("a frozen study compiles to native geometry with separate parent and daughter arrangements",()=>{
  const a=compose(reef,study);
  assert.deepEqual(a,compose(reef,study));
  assert.ok(a.nodes.every(n=>n.type==="shape"));
  assert.equal(a.nodes.filter(n=>/^swimmer\d+$/.test(n.id)).length,6);
  for (const [phase,count] of [["initial",13],["final",7]]) {
    const beads=a.nodes.filter(n=>n.id.startsWith("swimmer0-"+phase+"-animal-bead"));
    assert.equal(beads.length,count);
    assert.equal(beads[0].props.fill,study.roles[0].accent);
  }
  const first=sampleScene(a,0),last=sampleScene(a,119);
  assert.equal(first["swimmer3-final"]["transform.opacity"],0);
  assert.equal(last["swimmer3-final"]["transform.opacity"],1);
  assert.equal(last["swimmer0-initial"]["transform.opacity"],0);
  assert.ok(last.swimmer0["transform.scale"] < first.swimmer0["transform.scale"]);
});

test("changing only the evidence changes geometry, count and timing",()=>{
  const other=structuredClone(study);
  other.roles[0].before=2;
  other.roles[0].initial.repeats=9;
  delete other.roles[0].separation;
  const a=compose(reef,other);
  assert.equal(a.nodes.filter(n=>/^swimmer\d+$/.test(n.id)).length,2);
  assert.equal(a.nodes.filter(n=>n.id.startsWith("swimmer0-final-animal-bead")).length,9);
  assert.ok(!a.timeline.some(t=>t.node==="swimmer0-final"));
  assert.throws(()=>compose({...reef,shot:3},other),/out of range/);
  assert.throws(()=>compose(reef),/profile/);
});

test("a different clip with two green clusters becoming four yields its own grammar",t=>{
  const dir=mkdtempSync(join(tmpdir(),"roles-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const media=join(dir,"dots.avi"),frames=[];
  for(let i=0;i<28;i++){
    const b=Buffer.alloc(300*200*3);
    function disc(x,y,r,rgb){
      for(let v=-r;v<=r;v++)for(let u=-r;u<=r;u++)
        if(u*u+v*v<=r*r)b.set(rgb,3*((v+y)*300+x+u));
    }
    const n=i<16?2:4, r=n===2?39:22;
    for(let j=0;j<n;j++){
      const x=70+155*(j%2),y=n===2?100:j<2?50:150;
      disc(x,y,r,[25,235,88]);
      for(let k=0;k<5;k++) {
        const angle=2*Math.PI*k/5;
        disc(x+Math.round(.58*r*Math.cos(angle)),y+Math.round(.58*r*Math.sin(angle)),Math.floor(r/6),[255,180,45]);
      }
    }
    frames.push(b);
  }
  const ff=spawnSync("ffmpeg",["-loglevel","error","-f","rawvideo","-pixel_format","rgb24",
    "-video_size","300x200","-framerate","10","-i","-","-c:v","ffv1",media],{input:Buffer.concat(frames)});
  assert.equal(ff.status,0,ff.stderr?.toString());
  const measured=learnStyle(media,2,.6);
  assert.equal(measured.profile.source.startFrame,6);
  const role=measured.profile.roles[0];
  assert.deepEqual([role.before,role.after,role.initial.repeats,role.final.repeats],[2,4,5,5]);
  assert.equal(role.separation.frame,10);
  assert.equal(role.body,"#19eb58");
  assert.equal(measured.objects[1][0].id,measured.objects[2][0].id);
  assert.equal(compose(reef,measured.profile).nodes.filter(n=>/^swimmer\d+$/.test(n.id)).length,4);
});
