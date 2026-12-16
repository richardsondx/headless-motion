import { prepare } from "./normalize.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { withPage } from "./headless.mjs";

test("static app, random access, cache parity, validation and worker export", async () => {
  await withPage(async page => {
    assert.equal(await page.textContent("#status"),"Ready");
    const checks = await page.evaluate(async () => {
      const { createPlayer, renderVideo } = await import("./hme.js");
      const scene = await (await fetch("./orbit.json")).json();
      const cached = new OffscreenCanvas(1,1), full = new OffscreenCanvas(1,1);
      const a = createPlayer(cached,scene), b = createPlayer(full,scene,{cache:false});
      const pixels = c => new Uint32Array(c.getContext("2d").getImageData(0,0,c.width,c.height).data.buffer);
      let last;
      for (const f of [119,0,60,27,119]) {
        a.seek(f);
        b.seek(f);
        const x = pixels(cached), y = pixels(full);
        if (!x.every((p,i) => p === y[i])) throw Error("cache mismatch at " + f);
        if (last && f===119 && !x.every((p,i) => p === last[i])) throw Error("seek mismatch");
        if (last && f===0 && x.every((p,i) => p === last[i])) throw Error("no motion");
        if (f===119) last = x;
      }
      const errors = [];
      for (const fn of [
        () => a.seek(120),
        () => createPlayer(full,{...scene,camera:{}}),
        () => createPlayer(full,{...scene,nodes:[...scene.nodes,scene.nodes[0]]}),
        () => renderVideo(scene,{signal:AbortSignal.abort()}),
      ]) {
        try { await fn(); } catch (e) { errors.push(e.message); }
      }
      const video = document.createElement("video");
      const blob = await renderVideo(scene);
      video.src = URL.createObjectURL(blob);
      await video.play().catch(() => {});
      await new Promise((resolve,reject) => {
        video.onseeked = resolve;
        video.onerror = reject;
        video.currentTime = 4.95;
      });
      return {stats:a.stats,errors,video:[video.videoWidth,video.videoHeight,video.duration]};
    });
    assert.equal(checks.errors.length,4);
    assert.deepEqual(checks.stats,{shapes:89,cached:78,sampled:11});
    assert.deepEqual(checks.video,[1920,1080,5]);
  });
});

test("agent can paste the guide example, correct errors, edit and download", async () => {
  await withPage(async page => {
    // Test the clipboard payload without overwriting the system clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator,"clipboard",{value:{
        writeText: async text => { window.copiedPrompt = text; }
      }});
    });
    await page.click("#copy");
    await page.click("#guide");
    const prompt = await page.inputValue("#prompt");
    assert.equal(await page.evaluate(() => window.copiedPrompt),prompt);
    assert.ok(prompt.includes("https://hme.invalid/#instructions"));
    const example = prompt.slice(prompt.lastIndexOf("\n")+1);
    assert.equal(JSON.parse(example).meta.id,"transit");
    await page.click("#close");
    await page.fill("#instructions","invalid");
    await page.click("#run");
    assert.equal(await page.getAttribute("#status","data-state"),"error");
    const still = JSON.parse(example);
    still.meta.duration = 1;
    still.timeline = [];
    await page.fill("#instructions",JSON.stringify(still));
    await page.click("#run");
    assert.equal(await page.isDisabled("#play"),true);
    assert.equal(await page.isDisabled("input[type=range]"),true);
    assert.equal(await page.innerText("output"),"1 frame");
    assert.match(await page.innerText("#status"),/^Rendered in <?[0-9.]+ (ms|s) · Still image/);
    await page.click("#edit");
    await page.fill("#instructions",example);
    await page.click("#run");
    assert.equal(await page.getAttribute("#status","data-state"),"rendered",await page.innerText("#status"));
    assert.equal(await page.isEnabled("#play"),true);
    assert.match(await page.innerText("#status"),/^Rendered in <?[0-9.]+ (ms|s) · Preview/);
    if (await page.innerText("#play") === "▶ Play") await page.click("#play");
    await page.waitForFunction(() => Number(document.querySelector("input[type=range]").value) > 0);
    await page.click("#play");
    assert.equal(await page.innerText("#play"),"▶ Play");
    assert.equal(await page.inputValue("#format"),"mp4");
    await page.selectOption("#format","webm");
    const [download] = await Promise.all([
      page.waitForEvent("download",{timeout:10000}),
      page.click("#export"),
    ]);
    assert.equal(download.suggestedFilename(),"transit.webm");
    assert.equal(await download.failure(),null);
    assert.match(await page.innerText("#status"),/^Rendered in <?[0-9.]+ (ms|s) · WEBM export/);
    await page.click("#edit");
    assert.equal(await page.inputValue("#instructions"),example);
    await page.click("#example");
    await page.waitForSelector("#preview:not([hidden])",{timeout:3000});
    assert.match(await page.innerText("#info"),/orbit/);
  });
});

test("agent opacity shorthand fades a shape without changing the original JSON", async () => {
  await withPage(async page => {
    const result = await page.evaluate(async () => {
      const { createPlayer } = await import("./hme.js");
      const scene = await (await fetch("./orbit.json")).json();
      scene.nodes = [scene.nodes[0]];
      scene.timeline = [{node:scene.nodes[0].id,prop:"opacity",keys:[{f:0,v:0},{f:10,v:1}]}];
      const canvas = new OffscreenCanvas(1,1);
      const player = createPlayer(canvas,scene);
      const alpha = [0,10].map(frame => {
        player.seek(frame);
        return canvas.getContext("2d").getImageData(0,0,1,1).data[3];
      });
      return [scene.timeline[0].prop,...alpha];
    });
    assert.deepEqual(result,["opacity",0,255]);
  });
});


function imperfect() {
  return {
    schema:"hme.scene/1.0",
    meta:{id:"repair-test",width:1920,height:1080,duration:72,seed:1,register:"dark",notes:'keep ,] and ",} intact'},
    nodes:[{id:"star",type:"shape",z:0,box:{x:120,y:240,w:90,h:90},props:{kind:"circle",fill:"#fB2"}}],
    timeline:[{node:"star",prop:"rotate",keys:[{f:71,v:90},{f:0,v:0}]}],
  };
}

test("repairs are reversible, deterministic and safe for strings", () => {
  const original = imperfect();
  const raw = JSON.stringify(original);
  const wrapped = "```json\n"+raw.slice(0,-1)+",}\n```";
  const result = prepare(wrapped);
  assert.equal(result.valid,true,result.errors.join());
  assert.equal(result.scene.meta.notes,original.meta.notes);
  assert.equal(result.scene.nodes[0].props.fill,"#ffBB22");
  assert.equal(result.scene.timeline[0].prop,"transform.rotation");
  assert.deepEqual(result.scene.timeline[0].keys.map(k=>k.f),[0,71]);
  assert.equal(result.scene.nodes[0].props.kind,"ellipse");
  assert.equal(prepare(wrapped,{autoRepair:false}).valid,false);
  assert.equal(prepare(result.scene,{autoRepair:false}).valid,true);
  assert.equal(prepare(result.scene).repairs.length,0);
  assert.deepEqual(prepare(original).scene,result.scene);
  assert.equal(JSON.stringify(original),raw);
  assert.deepEqual(prepare(wrapped),result);
});

test("ambiguous input fails without producing a playable scene", () => {
  const bad = imperfect();
  bad.nodes[0].box.w = 99;
  assert.match(prepare(bad).errors[0],/equal width/);
  bad.nodes[0].box.w = 90;
  bad.timeline.push({...bad.timeline[0],prop:"transform.rotation"});
  assert.match(prepare(bad).errors[0],/conflicting tracks/);
  bad.timeline.pop();
  bad.timeline[0].keys[0].f = 0;
  assert.match(prepare(bad).errors[0],/duplicate frames/);
  assert.match(prepare('{"meta":1,"meta":2}').errors[0],/Duplicate field/);
  assert.equal(prepare(bad).scene,null);
});

test("strict mode, original paste, repaired export and manual correction prompt", async () => {
  await withPage(async page => {
    await page.evaluate(() => Object.defineProperty(navigator,"clipboard",{value:{
      writeText:async text=>{window.copied=text;}
    }}));
    const raw = JSON.stringify(imperfect());
    assert.ok(await page.isChecked("#autoRepair"));
    await page.fill("#instructions",raw);
    await page.uncheck("#autoRepair");
    await page.click("#run");
    assert.match(await page.innerText("#status"),/Strict mode/);
    await page.click("#copyResult");
    assert.ok((await page.evaluate(()=>window.copied)).includes(raw));
    await page.check("#autoRepair");
    await page.click("#run");
    await page.click("#copyResult");
    const fixed = await page.evaluate(()=>window.copied);
    assert.deepEqual(JSON.parse(fixed),prepare(raw).scene);
    await page.click("#edit");
    assert.equal(await page.inputValue("#instructions"),raw);
    await page.fill("#instructions",fixed);
    await page.uncheck("#autoRepair");
    await page.click("#run");
    assert.ok(await page.isVisible("#preview"));
    assert.ok(await page.isHidden("#review"));
  });
});

test("MP4 and MOV use H.264 containers or provide an explicit fallback", async () => {
  await withPage(async page => {
    const results = await page.evaluate(async () => {
      const {renderVideo} = await import("./hme.js");
      const scene = await (await fetch("./orbit.json")).json();
      scene.meta.duration = 3;
      scene.timeline = [];
      const results = [];
      for (const format of ["mp4","mov"]) {
        try {
          const blob = await renderVideo(scene,{format});
          results.push([blob.type,await blob.slice(4,12).text()]);
        } catch (error) {
          if (!error.message.includes("H.264 encoding unavailable")) throw error;
          results.push(null);
        }
      }
      return results;
    });
    if (results[0] === null) assert.deepEqual(results,[null,null]);
    else {
      assert.equal(results[0][0],"video/mp4");
      assert.match(results[0][1],/^ftyp(?!qt)/);
      assert.deepEqual(results[1],["video/quicktime","ftypqt  "]);
    }
  });
});
