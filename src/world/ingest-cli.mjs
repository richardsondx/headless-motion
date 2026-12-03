// Ingest CLI: `node src/world/ingest-cli.mjs <manifest.json> --out-dir <dir>`
// Reads an hme.ingest/1.0 manifest, writes rig.json, scene.json,
// manifest.json and assets/ into --out-dir, and prints a JSON summary.
// Exit 0 on success, 1 on a named ingest failure (INGEST_* code +
// JSON-pointer path on stderr), 2 on usage errors.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { IngestError, ingest } from "./ingest.mjs";

function main(argv) {
  const positional = [];
  let outDir = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out-dir") outDir = argv[++i];
    else if (argv[i].startsWith("--out-dir=")) outDir = argv[i].slice("--out-dir=".length);
    else if (argv[i].startsWith("--")) {
      console.error(`unknown flag ${argv[i]}`);
      return 2;
    } else positional.push(argv[i]);
  }
  if (positional.length !== 1 || !outDir) {
    console.error("usage: node src/world/ingest-cli.mjs <manifest.json> --out-dir <dir>");
    return 2;
  }
  const manifestFile = resolve(positional[0]);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  } catch (err) {
    console.error(`INGEST_MANIFEST_INVALID / ${err.message}`);
    return 1;
  }
  try {
    const { report } = ingest(manifest, { outDir: resolve(outDir), manifestDir: resolve(manifestFile, "..") });
    console.log(JSON.stringify({
      ok: true,
      character: report.character,
      outputHash: report.outputHash,
      manifestHash: report.manifestHash,
      rig: report.rig,
      scene: report.scene,
      assets: report.assets.map((a) => a.slot),
    }));
    return 0;
  } catch (err) {
    if (err instanceof IngestError) {
      console.error(`${err.code} ${err.path} ${err.ingestMessage}`);
      return 1;
    }
    console.error(`INGEST_OUTPUT_INVALID / ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
