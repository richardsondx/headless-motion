// Item 4 tests (Dec 7, 2026): the show layer names all 10
// expressions. Factory characters carry the full set, the milo
// and nia fixtures list the full set, and the show validator
// accepts scene overrides that use proud and embarrassed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateShow } from "../../src/show/validate.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const TEN = ["neutral", "happy", "sad", "angry", "scared", "surprised", "sleepy", "proud", "embarrassed", "thinking"];
const fresh = () => ({
  bible: load("bible.json"),
  milo: load("character-milo.json"),
  nia: load("character-nia.json"),
  episode: load("episode.json"),
  scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
});
const show = (f) => validateShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById, validateSceneFn: validateScene });

test("factory showCharacter expressions cover all 10", () => {
  for (const def of buildCharacters(FACTORY_SPECS)) {
    assert.deepEqual([...def.showCharacter.expressions], TEN, `${def.spec.name} showCharacter expressions`);
  }
});

test("milo and nia fixtures list all 10 expressions", () => {
  const f = fresh();
  assert.deepEqual(f.milo.expressions, TEN);
  assert.deepEqual(f.nia.expressions, TEN);
});

test("the show validator accepts scene overrides using proud and embarrassed", () => {
  const f = fresh();
  f.episode.scenes[0].cast[0].override.expression = "proud";
  f.episode.scenes[1].cast[0].override.expression = "embarrassed";
  const r = show(f);
  assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
});

test("the show validator still rejects an expression the character does not list", () => {
  const f = fresh();
  f.episode.scenes[0].cast[0].override.expression = "furious";
  const r = show(f);
  assert.ok(r.errors.length > 0, "an unlisted expression must fail validation");
});
