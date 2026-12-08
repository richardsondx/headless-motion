// smoke-test.mjs — minimal MCP client for the Headless Motion
// MCP server. Starts the server over stdio with the SDK client,
// lists the tools, calls all five, and prints a Markdown record
// of the actual outputs to stdout (run: npm run smoke).
//
// render_character's SVG markup is replaced in this record by its
// byte count; the full SVG is in the tool result and on disk under
// out/. Everything else is recorded as returned.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(HERE, "server.mjs")],
  cwd: HERE,
  stderr: "inherit",
});
const client = new Client({ name: "headless-motion-smoke-test", version: "0.1.0" });
await client.connect(transport);

const lines = [];
const say = (s = "") => lines.push(s);
const parse = (res) => JSON.parse(res.content[0].text);

async function call(name, args, timeout = 60000, summarize = null) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout });
  const ms = Date.now() - t0;
  say(`## tools/call ${name} (${ms} ms)`);
  say();
  say("Arguments:");
  say();
  say("```json");
  say(JSON.stringify(args));
  say("```");
  say();
  if (res.isError) {
    say(`Result: ERROR, ${res.content[0].text}`);
    say();
    return null;
  }
  const data = parse(res);
  say("Result:");
  say();
  say("```json");
  say(JSON.stringify(summarize ? summarize(data) : data, null, 2));
  say("```");
  say();
  return data;
}

say("# Smoke test record");
say();
say(`Server: headless-motion 0.1.0, via @modelcontextprotocol/sdk client over stdio.`);
say(`Run on: ${new Date().toISOString()} (wall clock of the test harness, not the engine).`);
say();

const tools = await client.listTools();
say("## tools/list");
say();
for (const t of tools.tools) say(`- ${t.name}: ${t.title}`);
say();

const chars = await call("list_characters", {});
if (chars) {
  say(`Fixture characters: ${chars.characters.map((c) => c.name).join(", ")}. Poses: ${chars.poses.join(", ")}. Expressions: ${chars.expressions.join(", ")}.`);
  say();
}

const rendered = await call("render_character", { name: "pip", pose: "walk", expression: "happy" }, 60000, (d) => ({
  ...d,
  svg: `<${d.svgBytes} bytes of SVG markup, omitted from this record; full markup is in the tool result and the file below>`,
}));
// Note the file on disk too.
if (rendered) {
  const onDisk = existsSync(rendered.svgFile) ? statSync(rendered.svgFile).size : null;
  say(`SVG file on disk: ${rendered.svgFile} (${onDisk} bytes). Identity hash: ${rendered.identityHash}.`);
  say();
}

const checks = await call("run_checks", { name: "pip" });
if (checks) {
  say(`run_checks verdict for pip: ok=${checks.ok}, character findings=${checks.characterChecks.findings.length}, family findings=${checks.familyCheck.findings.length}.`);
  say();
}

const lib = await call("list_library", {});
if (lib) {
  say(`Library: ${lib.locations.length} locations, ${lib.props.length} props, ${lib.clips.length} clips, ${lib.combinations.length} combinations.`);
  say();
}

const scene = await call("render_scene", { scenePath: "tests/fixtures/box-size.json", frame: 0 }, 420000);
if (scene) {
  const poster = scene.posterFile && existsSync(scene.posterFile) ? statSync(scene.posterFile).size : null;
  say(`Poster PNG on disk: ${scene.posterFile} (${poster} bytes). Status: ${scene.status}.`);
  say();
}

await client.close();
console.log(lines.join("\n"));
