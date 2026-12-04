// P5 parser tests. Run: node --test tests/storyboard/parser.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseScript, classifyDirection } from "../../src/storyboard/parser.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const scriptA = readFileSync(new URL("script-test-a.txt", FX), "utf8");

const minimal = (body) =>
  `TITLE: T\nLOCATION: house@1.0.0\nCAST: milo-1 = milo@1.0.0 at 700, 500\n\nSCENE 1: S\n${body}\n`;

test("Test A script parses: header, cast, 3 scenes, dialogue and directions", () => {
  const doc = parseScript(scriptA);
  assert.equal(doc.schema, "hme.script/1.0");
  assert.equal(doc.title, "The Red Ball");
  assert.equal(doc.location, "house@1.0.0");
  assert.deepEqual(doc.prop, { ref: "toy-ball@1.0.0", carriedBy: "milo-1" });
  assert.equal(doc.cast.length, 2);
  assert.equal(doc.scenes.length, 3);
  assert.equal(doc.scenes[0].camera, "wide");
  assert.equal(doc.scenes[2].camera, "medium");
  const kinds = doc.scenes.flatMap((s) => s.blocks.map((b) => b.kind));
  assert.ok(kinds.includes("dialogue"));
  assert.ok(kinds.includes("direction"));
  assert.ok(kinds.includes("sfx"));
  const actions = doc.scenes.flatMap((s) => s.blocks.filter((b) => b.kind === "direction").map((b) => b.action));
  assert.ok(actions.includes("run"));
  assert.ok(actions.includes("grasp"));
  assert.ok(actions.includes("sit"));
  assert.ok(actions.includes("laugh"));
  assert.ok(actions.includes("surprise"));
  // Dialogue suffix: first line carries [pause 24].
  const firstLine = doc.scenes[0].blocks.find((b) => b.kind === "dialogue");
  assert.equal(firstLine.text, "Hello Nia, look at this ball!");
  assert.equal(firstLine.pauseAfterFrames, 24);
});

test("unknown speaker is SCRIPT_UNKNOWN_CHARACTER with the line number", () => {
  assert.throws(() => parseScript(minimal("DRAGON: Roar!")), (e) => {
    assert.equal(e.code, "SCRIPT_UNKNOWN_CHARACTER");
    assert.equal(e.line, 6);
    assert.match(e.message, /DRAGON/);
    return true;
  });
});

test("unknown stage direction is SCRIPT_UNKNOWN_STAGE_DIRECTION with the line number", () => {
  assert.throws(() => parseScript(minimal("[Milo does a backflip]")), (e) => {
    assert.equal(e.code, "SCRIPT_UNKNOWN_STAGE_DIRECTION");
    assert.equal(e.line, 6);
    return true;
  });
});

test("a line the parser cannot classify is SCRIPT_UNEXPECTED_LINE, never dropped", () => {
  assert.throws(() => parseScript(minimal("just some words with no colon or brackets")), (e) => {
    assert.equal(e.code, "SCRIPT_UNEXPECTED_LINE");
    assert.equal(e.line, 6);
    return true;
  });
});

test("AT for an uncast instance is SCRIPT_UNKNOWN_INSTANCE", () => {
  assert.throws(() => parseScript(minimal("AT: ghost-1 100, 100\nMILO: Hi.")), (e) => {
    assert.equal(e.code, "SCRIPT_UNKNOWN_INSTANCE");
    assert.equal(e.line, 6);
    return true;
  });
});

test("missing TITLE / LOCATION / scenes are named errors, not empty output", () => {
  assert.throws(() => parseScript("LOCATION: house@1.0.0\nCAST: milo-1 = milo@1.0.0 at 700, 500\n\nSCENE 1: S\nMILO: Hi.\n"), (e) => e.code === "SCRIPT_MISSING_TITLE");
  assert.throws(() => parseScript("TITLE: T\nCAST: milo-1 = milo@1.0.0 at 700, 500\n\nSCENE 1: S\nMILO: Hi.\n"), (e) => e.code === "SCRIPT_MISSING_LOCATION");
  assert.throws(() => parseScript("TITLE: T\nLOCATION: house@1.0.0\nCAST: milo-1 = milo@1.0.0 at 700, 500\n"), (e) => e.code === "SCRIPT_NO_SCENES");
  assert.throws(() => parseScript(""), (e) => e.code === "SCRIPT_EMPTY");
});

test("direction classifier maps the known verbs and rejects the rest", () => {
  assert.equal(classifyDirection("runs across the room", 1).action, "run");
  assert.equal(classifyDirection("picks up the toy", 1).action, "grasp");
  assert.equal(classifyDirection("looks at Nia", 1).action, "look_at");
  assert.equal(classifyDirection("reacts with surprise", 1).action, "surprise");
  assert.throws(() => classifyDirection("juggles three balls", 1), (e) => e.code === "SCRIPT_UNKNOWN_STAGE_DIRECTION");
});
