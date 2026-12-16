import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyStyle, redraw } from "../../src/styles/transfer.mjs";
import { learnStyle } from "../../src/cli/style.mjs";
import { studyCard } from "../../src/styles/report.mjs";

const scene = JSON.parse(readFileSync("docs/style/orbit.json"));
const profile = {
  schema:"hme.style/1",palette:[{hex:"#103080"},{hex:"#ff9955"}],
  drawing:{median:{circularity:.79},lineHeightFraction:.009},
  motion:{progress:[0,0,.4,1],shots:[{progress:[0,.8,1]}]},
};

test("transfer preserves authored geometry and endpoints, with one clock for all tracks", () => {
  const next = applyStyle(profile,scene,{motion:true});
  assert.notDeepEqual(next.palette,scene.palette);
  assert.deepEqual(next.nodes.map(n=>n.box),scene.nodes.map(n=>n.box));
  assert.notEqual(next.nodes.find(n=>n.id==="body").props.radius,30);
  for (const [i,t] of next.timeline.entries()) {
    const keys = scene.timeline[i].keys;
    assert.equal(t.keys.length,120);
    assert.equal(t.keys[28].v,keys[0].v);
    assert.equal(t.keys.at(-1).v,keys.at(-1).v);
    assert.ok(keys.length < 120);
  }
  assert.deepEqual(applyStyle(profile,scene).timeline,scene.timeline);
  assert.notDeepEqual(applyStyle(profile,scene,{shot:0}).timeline,next.timeline);
});

test("rejects unsupported or missing timing evidence", () => {
  for (const progress of [null,[0,.9,.4,1],[1,1],[0,NaN,1]]) {
    assert.throws(()=>applyStyle({...profile,motion:{progress}},scene,{motion:true}),/curve/);
  }
  assert.throws(()=>applyStyle(profile,scene,{shot:2}),/curve/);
  assert.throws(()=>applyStyle(profile,{...scene,captions:[{startFrame:0,endFrame:30,text:"Hi"}]},{motion:true}),/silent/);
  assert.throws(()=>learnStyle("unused",61),/seconds/);
});

test("still input yields editable shapes without temporal claims", t => {
  const dir = mkdtempSync(join(tmpdir(),"hme-study-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const img = join(dir,"test.ppm");
  const pixels = Buffer.alloc(96*64*3);
  for(let y=16;y<48;y++) pixels.fill(255,3*(96*y+24),3*(96*y+72));
  writeFileSync(img,Buffer.concat([Buffer.from("P6\n96 64\n255\n"),pixels]));
  const a = learnStyle(img);
  assert.equal(a.profile.motion,null);
  assert.equal(a.profile.palette.length,2);
  assert.equal(a.profile.drawing.median.aspect,1.5);
  const vector = redraw(a);
  assert.ok(vector.nodes.length >= 3);
  assert.equal(vector.nodes.at(-1).props.kind,"rect");
  assert.ok(vector.nodes.every(n=>n.type==="shape"));
  assert.match(studyCard(a,vector),/Single frame/);
});

test("tracks motion on either side of an edit and excludes the cut from travel", t => {
  const dir = mkdtempSync(join(tmpdir(),"hme-cuts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const video = join(dir,"motion.avi");
  const frames = [];
  for(let i=0;i<32;i++) {
    const bg = i<16 ? 0 : 255;
    const pixels = Buffer.alloc(160*90*3,bg);
    const x = 20+Math.max(0,i%16-5)*4;
    for(let y=25;y<65;y++) pixels.fill(255-bg,3*(y*160+x),3*(y*160+x+40));
    frames.push(pixels);
  }
  const ff = spawnSync("ffmpeg",["-loglevel","error","-f","rawvideo","-pixel_format","rgb24",
    "-video_size","160x90","-framerate","16","-i","-","-c:v","ffv1",video],{input:Buffer.concat(frames)});
  assert.equal(ff.status,0,ff.stderr?.toString());
  const a = learnStyle(video);
  assert.deepEqual(a,learnStyle(video));
  assert.deepEqual(a.profile.motion.shots.map(s=>s.frames),[16,16]);
  assert.deepEqual(a.frames[16],{cut:true});
  assert.ok(a.profile.motion.holdFraction > .2);
  assert.equal(a.profile.motion.progress[4],0);
  assert.equal(a.profile.motion.progress.at(-1),1);
  assert.equal(learnStyle(video,.5).frames.length,8);
});
