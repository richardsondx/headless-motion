// factory-fixtures.mjs — the three factory characters used by
// the item 3 tests and the proof sheet. Each character is ONLY
// a spec line in the factory format (src/draw/factory.mjs):
// no ratios written by hand outside the spec, no paths, no
// per-character code. The three share no proportion value and
// no palette colour with each other.

export const FACTORY_SPECS = Object.freeze([
  "name=pip family=milo head=1.85 trunk=1.38 limb=0.25 tail=0.78 muzzle=0.90 ear=triangle fur=#2f6fd0 belly=#dff1ff outline=#10233f nose=#e88a7a accent=#ffd23f clothing=vest age=young markings=spots",
  "name=bruno family=heavy head=1.60 trunk=1.41 limb=0.23 tail=0.60 muzzle=1.42 ear=round fur=#7a4a21 belly=#f3dfba outline=#2a1808 nose=#c96f5a accent=#3f7a3a clothing=overalls age=adult markings=patches",
  "name=fern family=milo head=1.52 trunk=1.66 limb=0.32 tail=1.04 muzzle=1.10 ear=triangle fur=#7b4fd0 belly=#e9defc outline=#241243 nose=#f0a0b8 accent=#2ec4b6 clothing=scarf age=elder markings=stripes",
]);
