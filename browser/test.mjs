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
