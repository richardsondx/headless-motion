import { BufferTarget, CanvasSource, Output, WebMOutputFormat } from "mediabunny";
import { createPlayer } from "./hme.js";

self.onmessage = async ({data:{scene,cache,autoRepair}}) => {
  try {
    if (!self.VideoEncoder) throw new Error("WebCodecs requires a compatible browser on HTTPS or localhost");
    const canvas = new OffscreenCanvas(1,1);
    const player = createPlayer(canvas,scene,{cache,autoRepair});
    const output = new Output({format:new WebMOutputFormat(),target:new BufferTarget()});
    const source = new CanvasSource(canvas,{codec:"vp9",bitrate:8_000_000,latencyMode:"realtime"});
    output.addVideoTrack(source,{frameRate:player.fps});
    await output.start();
    for (let f=0;f<player.duration;f++) {
      player.seek(f);
      await source.add(f/player.fps,1/player.fps);
      if (f%4 === 0) postMessage({progress:(f+1)/player.duration});
    }
    await output.finalize();
    postMessage({blob:new Blob([output.target.buffer],{type:"video/webm"})});
  } catch (e) { postMessage({error:String(e)}); }
};
