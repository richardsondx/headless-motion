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
    await page.click("#edit");
    await page.fill("#instructions",example);
    await page.click("#run");
    assert.equal(await page.getAttribute("#status","data-state"),"rendered",await page.innerText("#status"));
    assert.equal(await page.isEnabled("#play"),true);
    if (await page.innerText("#play") === "▶ Play") await page.click("#play");
    await page.waitForFunction(() => Number(document.querySelector("input[type=range]").value) > 0);
    await page.click("#play");
    assert.equal(await page.innerText("#play"),"▶ Play");
    const [download] = await Promise.all([
      page.waitForEvent("download",{timeout:10000}),
      page.click("#export"),
    ]);
    assert.equal(download.suggestedFilename(),"transit.webm");
    assert.equal(await download.failure(),null);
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
