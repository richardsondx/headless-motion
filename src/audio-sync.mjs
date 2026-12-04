// Drop-in module for richardsondx/headless-motion/src/audio-sync.mjs
// Keeps Chromium render 100% silent & deterministic while muxing frame-accurate audio via FFmpeg.

export function compileFfmpegAudioMux({ videoPath, outputPath, cues, fps = 30 }) {
  if (!cues || cues.length === 0) {
    return `ffmpeg -y -i ${videoPath} -c:v copy ${outputPath}`;
  }
  const inputs = cues.map((c) => `-i "${c.file}"`).join(' ');
  const filters = cues.map((c, idx) => {
    const delayMs = Math.round((c.frame / fps) * 1000);
    return `[${idx + 1}:a]adelay=${delayMs}|${delayMs},volume=${(c.volume ?? 0.8).toFixed(2)}[a${idx}]`;
  });
  const mixList = cues.map((_, idx) => `[a${idx}]`).join('');
  return `ffmpeg -y -i "${videoPath}" ${inputs} -filter_complex "${filters.join('; ')}; ${mixList}amix=inputs=${cues.length}:duration=longest:dropout_transition=0[aout]" -map 0:v -map "[aout]" -c:v copy -c:a aac -b:a 192k -shortest "${outputPath}"`;
}

export function compileWebVttCaptions(captions, fps = 30) {
  const fmt = (f) => {
    const s = f / fps;
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(s % 60)).padStart(2, '0');
    const ms = String(Math.round((s % 1) * 1000)).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  };
  return 'WEBVTT\n\n' + captions.map((c) => `${fmt(c.startFrame)} --> ${fmt(c.endFrame)}\n${c.text}\n`).join('\n');
}

/**
 * Deterministic audio-reactive visual pulse without reading WebAudio AnalyserNode in headless Chrome.
 * Computes an exact attack/decay envelope from cue timestamps for frame f.
 */
export function sampleAudioEnvelopeAtFrame(cues, frame, fps = 30, decaySec = 0.28) {
  let energy = 0;
  for (const cue of cues) {
    const dt = (frame - cue.frame) / fps;
    if (dt >= 0 && dt <= decaySec * 3) {
      energy = Math.max(energy, Math.exp(-dt / decaySec) * (cue.volume ?? 1));
    }
  }
  return Math.min(1, energy);
}
