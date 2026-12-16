// Accept shorthand in agent input without mutating the author's scene.
export function normalizeTracks(scene) {
  if (!Array.isArray(scene?.timeline)) return scene;
  const shorthand = new Set();
  const canonical = new Set();
  for (const track of scene.timeline) {
    if (track?.prop === "opacity") shorthand.add(track.node);
    if (track?.prop === "transform.opacity") canonical.add(track.node);
  }
  if (!shorthand.size) return scene;
  for (const id of shorthand) {
    if (canonical.has(id)) throw new Error(id + ": use only one opacity track (transform.opacity)");
  }
  return {
    ...scene,
    timeline: scene.timeline.map(t => t?.prop === "opacity" ? {...t, prop:"transform.opacity"} : t),
  };
}
