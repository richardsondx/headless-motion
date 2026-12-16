const enumeration = (...items) => ({ type: "string", enum: items });
const record = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const schema = record({
  action: enumeration("fly", "drive", "float", "stationary"),
  body: enumeration("round", "streamlined", "boxy"),
  cabin: enumeration("front", "middle", "rear", "none"),
  support: enumeration("runners", "wheels", "feet", "none"),
  extensions: {
    type: "array",
    maxItems: 3,
    items: record({
      name: { type: "string" },
      direction: enumeration("rear", "front", "up", "down"),
      shape: enumeration("taper", "fin", "bar"),
      length: enumeration("short", "long"),
    }),
  },
  spinning: {
    type: "array",
    maxItems: 3,
    items: record({
      name: { type: "string" },
      mount: enumeration("roof", "nose", "rear tip", "underside"),
      view: enumeration("edge", "face"),
      size: enumeration("small", "large"),
    }),
  },
});
export async function describeObject(name) {
  if (!/^[a-z][a-z -]{1,50}$/i.test(name))
    throw Error("Expected a short object name");
  const model = "qwen2.5:7b-instruct";
  async function ask(prompt, format) {
    const response = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        model,
        stream: false,
        format,
        options: { temperature: 0, seed: 7, num_ctx: 2048, num_predict: 480 },
        prompt,
      }),
    }).catch((e) => {
      throw new Error("Cannot reach Ollama on 127.0.0.1:11434 for " + model, {
        cause: e,
      });
    });
    if (!response.ok)
      throw Error(
        "Local Ollama model " + model + " unavailable: " + response.status,
      );
    return (await response.json()).response;
  }
  const description = await ask(
    `Describe the distinguishing parts of a typical ${name} for a child to draw in profile. Include the exact locations of the major moving parts and the fixed structural elements that carry them. Use up to 85 words.`,
  );
  const response = await ask(
    `Source description: ${description}\nDescribe the familiar real-world structure of a ${name} in side view facing right. Select the most iconic version. Use only large essential features. The cabin is where the operator looks out. Under support use runners for long skids. Extensions are nonmoving projections from the body, not supports or rotating parts. Spinning assemblies are visible rotating devices with blades only. For each include the size and whether we see a thin edge or the broad circular face of its swept disc in this side view. Omit invisible parts. Use empty arrays if absent. Answer in the JSON schema only.`,
    schema,
  );
  const concept = JSON.parse(response);
  const action = JSON.parse(
    await ask(
      `Which primary movement is the ${name} known for? Aircraft fly, land vehicles drive, boats float. Choose a single action.`,
      record({ action: schema.properties.action }),
    ),
  ).action;
  return { name, model, description, concept: { ...concept, action } };
}
