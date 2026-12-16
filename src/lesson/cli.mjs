import { describeObject } from "../construction/words.mjs";
import { invent } from "../construction/invent.mjs";
import { auditContacts } from "./contact-audit.mjs";
import { direct } from "./director.mjs";
import { preview } from "./runtime.mjs";
import { parseArgs } from "node:util";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { alignEnergy, readWav } from "../dialogue/align.mjs";
import { validateScene } from "../scene/validate.mjs";
import { compileLesson, plan } from "./compiler.mjs";

const rate = 24000,
  perFrame = rate / 24;

function line(text, voice, id, recordings) {
  const dir = mkdtempSync(join(tmpdir(), "hme-"));
  try {
    const source = join(dir, "voice.aiff"),
      audioPath = join(dir, "voice.wav");
    if (!recordings)
      execFileSync("say", ["-v", voice, "-r", "155", "-o", source, "-f", "-"], {
        input: text,
      });
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-i",
      recordings ? join(recordings, id + ".wav") : source,
      "-ar",
      String(rate),
      "-ac",
      "1",
      audioPath,
    ]);
    const alignment = alignEnergy({ audioPath, id, audioId: id });
    return {
      alignment,
      frames: Math.ceil(alignment.audioDurationSec * 24),
      samples: readWav(audioPath).samples,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// One PCM bus keeps mix gain independent of the number of dialogue cues.
export function score(beats, voices = []) {
  const n = beats.at(-1).end * perFrame;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(n * 2, 40);
  function add(i, v) {
    if (i >= n) return;
    const offset = 44 + 2 * i;
    wav.writeInt16LE(
      Math.max(
        -32768,
        Math.min(32767, wav.readInt16LE(offset) + Math.round(v * 32767)),
      ),
      offset,
    );
  }
  function chime(frame, hz, gain) {
    for (let j = 0; j < rate; j++) {
      const t = j / rate,
        a = t * hz * Math.PI * 2;
      add(
        frame * perFrame + j,
        gain *
          Math.min(1, t * 100) *
          Math.exp(-6 * t) *
          (Math.sin(a) + 0.24 * Math.sin(a * 2)),
      );
    }
  }
  // Fixed-seed filtered noise for graphite and water. A short falling
  // pitch marks each foot contact, using the same frames as the rig.
  const boarding = beats.find((b) => b.contacts);
  if (boarding) {
    let seed = 7301;
    function texture(start, frames, amount, cutoff) {
      let low = 0;
      for (let i = 0; i < frames * perFrame; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        low += cutoff * (seed / 2147483648 - 1 - low);
        const phase = i / (frames * perFrame);
        const env = Math.min(1, phase * 14, (1 - phase) * 14);
        add(
          start * perFrame + i,
          amount * low * env * (0.69 + 0.31 * Math.sin(i * 0.0013)),
        );
      }
    }
    for (const b of beats) {
      if (b.down) texture(b.down, b.up - b.down, 0.038, 0.24);
      if (b.name === "fly") {
        const n = (beats.at(-1).start - b.start) * perFrame;
        texture(b.start, n / perFrame, 0.055, 0.045);
        let phase = 0;
        for (let j = 0; j < n; j++) {
          const ramp = Math.min(1, j / (rate * 1.7)),
            env = ramp * Math.min(1, (n - j) / (rate * 0.5));
          phase += (2 * Math.PI * (38 + 51 * ramp)) / rate;
          add(
            b.start * perFrame + j,
            0.065 *
              env *
              (0.6 + 0.4 * Math.cos(phase / 12)) *
              (Math.sin(phase) + 0.42 * Math.sin(2 * phase)),
          );
        }
      }
      if (b.name === "sail")
        for (let f = b.start; f + 40 < b.end; f += 36)
          texture(f, 40, 0.17, 0.032);
    }
    for (const { land } of Object.values(boarding.contacts)) {
      for (let j = 0; j < rate * 0.26; j++) {
        const t = j / rate;
        add(
          land * perFrame + j,
          0.21 *
            Math.exp(-28 * t) *
            Math.sin(2 * Math.PI * (178 * t - 215 * t * t)),
        );
      }
    }
  }
  const notes = [523, 659, 784, 880, 1047];
  beats.forEach((b, i) => {
    const voice = voices[i];
    if (voice)
      voice.samples.forEach((v, j) => add((b.start + 4) * perFrame + j, v));
    chime(b.start, notes[i % 5], 0.08);
    if (b.name === "arrival" && beats[i - 1].name === "ride")
      for (const delay of [4, 14]) {
        chime(b.start + delay, 1568, 0.11);
        chime(b.start + delay, 3136, 0.045);
      }
    if (b.up) chime(b.up, notes[(i + 1) % 5], 0.07);
    if (b.name === "paint" || i === beats.length - 2)
      notes.forEach((hz, k) => chime(b.start + 8 + k * 5, hz, 0.065));
  });
  const rescue = beats.find((b) => b.name === "rescue");
  if (rescue) {
    [1047, 880, 784, 659, 523].forEach((hz, i) => chime(8 + i * 6, hz, 0.055));
    [523, 659, 784, 880, 1047, 1318, 1568, 2093].forEach((hz, i) =>
      chime(rescue.start + 12 + i * 8, hz, 0.075),
    );
  }
  [784, 659, 523].forEach((hz, k) =>
    chime(beats.at(-1).end - 34 + 7 * k, hz, 0.1),
  );
  return wav;
}

export async function runLesson(args, render) {
  const headless = !!render;
  try {
    const {
      positionals,
      values: { dir, voice, recordings, render: profile },
    } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        ...(headless ? { render: { type: "string" } } : {}),
        dir: { type: "string" },
        voice: { type: "string" },
        recordings: { type: "string" },
      },
    });
    if (
      !dir ||
      positionals.length !== 1 ||
      (voice && recordings) ||
      (profile !== undefined &&
        !["draft", "previs", "final", "final-max"].includes(profile))
    ) {
      console.error(
        headless
          ? "Usage: hme direct <name|brief.json> --dir <directory> [--render draft]"
          : "Usage: hme lesson <lesson.json> --dir <directory> [--voice <name> | --recordings <directory>]",
      );
      return 2;
    }
    const byName =
      headless &&
      !existsSync(positionals[0]) &&
      /^[a-z][a-z -]{1,50}$/i.test(positionals[0]);
    const input = byName
      ? invent(await describeObject(positionals[0]))
      : JSON.parse(
          readFileSync(positionals[0] === "-" ? 0 : positionals[0], "utf8"),
        );
    if (headless && input.reference && !input.steps)
      input.svg = readFileSync(
        resolve(dirname(positionals[0]), input.reference),
        "utf8",
      );
    const recipe =
      headless && !input.steps
        ? input.concept
          ? invent(input)
          : direct(input)
        : input;
    if (headless && recipe.boarding?.auto !== true)
      throw Error(
        "For an expanded recipe set boarding.auto to true and provide boarding.say",
      );
    const voices =
      voice || recordings
        ? plan(recipe).beats.map((b) => line(b.text, voice, b.name, recordings))
        : [];
    const { scene, beats, choreography } = compileLesson(recipe, voices);
    const { errors } = validateScene(scene);
    if (errors.length) throw Error(JSON.stringify(errors.slice(0, 3)));
    const audit = choreography
      ? auditContacts({ scene, beats, choreography }, recipe)
      : null;
    mkdirSync(dir, { recursive: true });
    if (audit)
      writeFileSync(join(dir, "contacts.json"), JSON.stringify(audit, null, 2));
    if (recipe.invention)
      writeFileSync(
        join(dir, "invention.json"),
        JSON.stringify(recipe.invention, null, 2),
      );
    if (recipe.credit)
      writeFileSync(join(dir, "CREDITS.txt"), recipe.credit + "\n");
    const wav = score(beats, voices);
    if (choreography)
      writeFileSync(
        join(dir, "plan.json"),
        JSON.stringify(choreography, null, 2),
      );
    if (headless)
      writeFileSync(join(dir, "recipe.json"), JSON.stringify(recipe, null, 2));
    else writeFileSync(join(dir, "preview.html"), preview(scene, wav));
    writeFileSync(join(dir, "score.wav"), wav);
    writeFileSync(join(dir, "beats.json"), JSON.stringify(beats, null, 2));
    writeFileSync(join(dir, "scene.json"), JSON.stringify(scene, null, 2));
    console.log(
      JSON.stringify({
        dir,
        frames: scene.meta.duration,
        choreography,
        beats: beats.length,
        voice: voice ?? null,
        recordings: recordings ?? null,
      }),
    );
    if (profile)
      return render([
        join(dir, "scene.json"),
        "--profile",
        profile,
        "--render-out",
        join(dir, "movie"),
        "--out",
        join(dir, "render.json"),
      ]);
    return 0;
  } catch (e) {
    console.error(
      JSON.stringify({ error: e.message, code: e.code, stats: e.stats }),
    );
    return 1;
  }
}
