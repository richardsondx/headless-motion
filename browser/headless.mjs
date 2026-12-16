import { chromium } from "playwright-core";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "./build.mjs";

// Serve the exact static build inside Playwright. No listening port or CDN.
export async function withPage(run) {
  const dir = await mkdtemp(join(tmpdir(), "hme-web-"));
  let browser;
  try {
    await buildSite(dir);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.context().route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://hme.invalid" ||
          !["/index.html","/ui.js","/hme.js","/encode.js","/orbit.json"].includes(url.pathname)) {
        return route.abort();
      }
      return route.fulfill({path:join(dir,url.pathname)});
    });
    await page.goto("https://hme.invalid/index.html");
    return await run(page);
  } finally {
    await browser?.close();
    await rm(dir,{recursive:true,force:true});
  }
}

export async function exportScene(scene, file) {
  return withPage(async page => {
    const download = page.waitForEvent("download", {timeout:0});
    const result = await page.evaluate(async scene => {
      const { renderVideo } = await import("./hme.js");
      const start = performance.now();
      const blob = await renderVideo(scene);
      const elapsedMs = performance.now()-start;
      const link = document.createElement("a");
      link.download = "video.webm";
      link.href = URL.createObjectURL(blob);
      link.click();
      return {elapsedMs,bytes:blob.size,frames:scene.meta.duration};
    },scene).catch(error => {
      download.catch(() => {});
      throw error;
    });
    await (await download).saveAs(file);
    return {videoFile:file,...result};
  });
}
