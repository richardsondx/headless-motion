import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
export async function buildSite(dir = resolve(root, "out/browser")) {
  await mkdir(dir, { recursive: true });
  await build({
    absWorkingDir: root, entryPoints: ["browser/hme.js", "browser/encode.js"],
    bundle: true, format: "esm", minify: true, outdir: dir, legalComments: "external",
  });
  for (const file of ["browser/index.html", "browser/ui.js", "docs/style/orbit.json"]) {
    await copyFile(resolve(root, file), resolve(dir, file.split("/").at(-1)));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildSite();
