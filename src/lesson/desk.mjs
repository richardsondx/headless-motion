import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { score } from "./cli.mjs";
import { compileLesson, plan } from "./compiler.mjs";
import { preview } from "./runtime.mjs";

const files = new Map([
  ["/", "desk.html"],
  ["/geometry.mjs", "geometry.mjs"],
  ...["boat", "fish", "kite", "aboard"].map((name) => [
    "/" + name + ".json",
    "../../docs/lessons/" + name + ".json",
  ]),
]);
const server = createServer(async (req, res) => {
  const host = "127.0.0.1:" + server.address().port;
  if (req.headers.host !== host) return res.writeHead(403).end();
  if (req.method === "GET" && files.has(req.url)) {
    const type =
      req.url === "/"
        ? "text/html"
        : req.url.endsWith(".json")
          ? "application/json"
          : "text/javascript";
    res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
    return res.end(readFileSync(new URL(files.get(req.url), import.meta.url)));
  }
  if (
    req.method !== "POST" ||
    req.url !== "/preview" ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== "application/json"
  )
    return res.writeHead(404).end();
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 128 * 1024) throw Error("Recipe exceeds 128 KB");
      chunks.push(chunk);
    }
    const recipe = JSON.parse(Buffer.concat(chunks).toString());
    if (plan(recipe).duration > 24 * 240)
      throw Error("Desk previews are limited to four minutes");
    const { scene, beats } = compileLesson(recipe);
    const html = preview(scene, score(beats));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  } catch (error) {
    res.writeHead(400, { "Content-Type": "text/plain" }).end(error.message);
  }
});
server.listen(0, "127.0.0.1", () =>
  console.log("Drawing desk at http://127.0.0.1:" + server.address().port),
);
