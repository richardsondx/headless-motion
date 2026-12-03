// hme show (P0): validate and resolve a show from files.
//   node src/show/show.mjs validate <bible.json> <episode.json> --character <file>... --scene <sceneId>=<file>...
//   node src/show/show.mjs resolve   <bible.json> <episode.json> --character <file>... --scene <sceneId>=<file>... [--out bundle.json]
// validate runs the existing scene validator on each scene, then the
// show-layer rules (TOPOLOGY_OVERRIDE etc). resolve prints the bundle
// SHA-256 and, with --out, writes the resolved bundle. Exit 0 ok, 1
// validation/resolution failure, 2 usage error. The renderer is not
// invoked here: the bundle is its input.
import { readFileSync, writeFileSync } from "node:fs";
import { validateShow, loadJson } from "./validate.mjs";
import { resolveShow } from "./resolver.mjs";
import { validateScene } from "../scene/validate.mjs";

const USAGE = [
  "hme show: validate and resolve a show (bible + characters + episode + scenes).",
  "",
  "Usage:",
  "  node src/show/show.mjs validate <bible.json> <episode.json> --character <file>... --scene <sceneId>=<file>...",
  "  node src/show/show.mjs resolve   <bible.json> <episode.json> --character <file>... --scene <sceneId>=<file>... [--out bundle.json]",
  "",
  "Exit codes: 0 ok, 1 validation or resolution failure, 2 usage error.",
].join("\n") + "\n";

function parseArgs(argv) {
  const [cmd, bibleFile, episodeFile, ...rest] = argv;
  const characters = [];
  const scenesById = new Map();
  let out = null;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--character") characters.push(loadJson(rest[++i]));
    else if (a === "--scene") {
      const [sceneId, file] = rest[++i].split("=", 2);
      scenesById.set(sceneId, loadJson(file));
    } else if (a === "--out") out = rest[++i];
    else throw new Error(`unknown argument "${a}"`);
  }
  return { cmd, bible: loadJson(bibleFile), episode: loadJson(episodeFile), characters, scenesById, out };
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    console.error(USAGE);
    return 2;
  }
  if (!["validate", "resolve"].includes(args.cmd) || !args.bible || !args.episode) {
    console.error(USAGE);
    return 2;
  }
  const { errors, warnings } = validateShow({ ...args, validateSceneFn: validateScene });
  for (const w of warnings) console.error(`WARN ${w.code} ${w.path} ${w.message}`);
  if (errors.length) {
    for (const e of errors) console.log(`${e.code} ${e.path} ${e.message}`);
    return 1;
  }
  if (args.cmd === "validate") {
    console.log(`OK show ${args.episode.meta.id} bible ${args.bible.meta.id} ${args.episode.scenes.length} scenes ${args.characters.length} characters`);
    return 0;
  }
  let resolved;
  try {
    resolved = resolveShow(args);
  } catch (err) {
    console.log(`RESOLVE_FAILED / ${err.message}`);
    return 1;
  }
  if (args.out) writeFileSync(args.out, `${JSON.stringify(resolved.bundle, null, 2)}\n`, "utf8");
  console.log(`OK bundle ${resolved.hash} episode ${args.episode.meta.id} ${resolved.bundle.scenes.length} scenes`);
  return 0;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
export { main };
