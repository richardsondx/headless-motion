# Automatic scene repair

Paste scene JSON and press Render. Auto repair starts enabled for each page load. Clear the checkbox for strict mode. Edit instructions returns to your original input. Expand the report to review the changes and use Copy repaired JSON to save a clean copy. The original file stays unchanged.

The browser can unwrap one Markdown fence, remove trailing commas, expand three-digit hex colors in paint fields, convert rectangle to rect and convert a square circle to ellipse. It sorts unique integer keyframes and expands transform names such as rotate and opacity. It supplies missing empty events, timeline, palette and fonts, a null parent and the default 24 fps. It does not invent missing animation or choose among conflicting tracks, duplicate keyframes or unequal circle dimensions.

On failure, Copy repair prompt copies the original scene plus diagnostics to your clipboard. Nothing is sent automatically. Check the contents before sharing them with another model.

## JavaScript

On the built site, use an ES module to validate JSON text or a scene object before allocating a canvas.

```js
import { prepare, createPlayer, renderVideo } from "./hme.js";
const source = document.querySelector("#instructions").value;
const result = prepare(source);
console.log(result.repairs, result.warnings, result.errors);
if (result.valid) {
  const player = createPlayer(document.createElement("canvas"), result.scene);
  player.seek(0);
  console.log(player.report);
}
const strict = prepare(source, {autoRepair:false});
```

Invalid results have a null scene. The browser checks the schema and supported rendering features. For full HME validation, use the CLI on the corrected JSON. Both createPlayer and renderVideo accept the same autoRepair option. The render_browser MCP tool also accepts autoRepair and returns repairs and warnings with a successful export. Use scenePath for text with Markdown or trailing commas.
