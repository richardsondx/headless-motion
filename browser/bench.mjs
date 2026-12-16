import { withPage } from "./headless.mjs";
const timings = await withPage(page => page.evaluate(async () => {
  const {renderVideo} = await import("./hme.js");
  const scene = await (await fetch("./orbit.json")).json();
  const runs = { cached:[], full:[] };
  for (let i=0;i<6;i++) {
    for (const cache of i%2 ? [true,false] : [false,true]) {
      const start = performance.now();
      await renderVideo(scene,{cache});
      if (i) runs[cache ? "cached" : "full"].push(performance.now()-start);
    }
  }
  return runs;
}));
const median = a => [...a].sort((a,b) => a-b)[2];
console.log({milliseconds:timings, speedup:median(timings.full)/median(timings.cached)});
