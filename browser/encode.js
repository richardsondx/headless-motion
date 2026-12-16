import { BufferTarget, CanvasSource, Output, WebMOutputFormat, Mp4OutputFormat, MovOutputFormat, canEncodeVideo } from "mediabunny";
import { createPlayer } from "./hme.js";

const containers = new Map([
  ["mp4", [Mp4OutputFormat, "avc", "video/mp4"]],
  ["mov", [MovOutputFormat, "avc", "video/quicktime"]],
  ["webm", [WebMOutputFormat, "vp9", "video/webm"]],
]);

self.onmessage = async ({data:{scene,cache,autoRepair,format}}) => {
  try {
    if (!self.VideoEncoder) throw new Error("WebCodecs requires a compatible browser on HTTPS or localhost");
    const canvas = new OffscreenCanvas(1,1);
    const player = createPlayer(canvas,scene,{cache,autoRepair});
    if (!containers.has(format)) throw new Error("Choose mp4, mov or webm");
    const [Container,codec,mime] = containers.get(format);
    const bitrate = codec === "avc" ? 12_000_000 : 8_000_000;
    if (!await canEncodeVideo(codec,{width:canvas.width,height:canvas.height,bitrate})) {
      throw new Error(codec === "avc" ? "H.264 encoding unavailable. Choose WebM or use Chrome with hardware acceleration."
        : "VP9 encoding unavailable. Try MP4 instead.");
    }
    const output = new Output({format:new Container(),target:new BufferTarget()});
    const source = new CanvasSource(canvas,{codec,bitrate,latencyMode:"realtime"});
    output.addVideoTrack(source,{frameRate:player.fps});
    await output.start();
    for (let f=0;f<player.duration;f++) {
      player.seek(f);
      await source.add(f/player.fps,1/player.fps);
      if (f%4 === 0) postMessage({progress:(f+1)/player.duration});
    }
    await output.finalize();
    postMessage({blob:new Blob([output.target.buffer],{type:mime})});
  } catch (e) { postMessage({error:String(e)}); }
};
