// In-page runtime. This file is NOT imported by Node. compile.mjs reads this
// file as text and inlines it into page.html after the evaluator bundle and
// the inlined GSAP script, in one <script type="module">. It must not use
// imports, Date, Math.random, timers, CSS animation, or network.
// It exposes window.__hme = { ready, frameCount, seek(f), waiters, state }.
// Differences from the HyperFrames composition contract (see compile.mjs):
// HyperFrames uses data-* attributes and window.__timelines with its CLI
// render. Here the evaluator drives every frame through apply(), and the
// seek loop is owned by render.mjs, so the adapter can prove determinism.
window.__hme = (() => {
  const fps = window.__hmeScene.meta.fps;
  const duration = window.__hmeScene.meta.duration;
  const scene = window.__hmeScene;
  const palette = scene.palette;
  const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
  tl.to({}, { duration: duration / fps });
  gsap.ticker.lagSmoothing(0);
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;

  const stage = document.getElementById("stage");
  const els = {};
  for (const el of stage.querySelectorAll("[data-node]")) els[el.dataset.node] = el;

  // Gap 2 face channel: per-frame character faces.
  //
  // The channel (window.__hmeFaceChannel, hme.face-channel/1.0,
  // embedded by compileScene) is the only source of mouths. The
  // face for one character node is one SVG child of that node's div,
  // so it rides the node's own left/top, CSS scale and rig rotation
  // with no extra transform math, and the camera zoom (stage
  // transform) scales it like every other node. The SVG is built
  // once here and only its innerHTML changes per frame, and only
  // when the fragment string changes, so a static mouth costs no
  // DOM churn. Everything is a pure function of (scene, channel,
  // frame): no Date, no Math.random, no timers, so two renders of
  // the same scene + channel are byte-identical.
  //
  // Node -> instanceId: the loader report (window.__hmeCharacters,
  // applied[].node/instanceId) when a bundle was used, else the
  // channel instanceId itself ("milo-1" -> node "milo", by stripping
  // a trailing -<n>). A channel instance with no scene node draws
  // nothing; a node with no channel instance is untouched, so scenes
  // without a channel render exactly as before (no face DOM at all).
  //
  // Head geometry: the centre is the rig's head-bone pivot
  // (character rigSnapshot head pivot, fractions of the figure box;
  // 0.5, 0.1 in both P0 fixtures, the documented default when no
  // snapshot is present), in node-local coordinates. The width is
  // the toolkit measurement (M4/M6: head 217 px wide at a 443 px
  // figure height, 217/443 = 0.49), times the figure height
  // (node.rig.figureHeight, else the box height). The rig's arm
  // bones (L1/L2) never enter the head: changing an arm bone must
  // not move the face.
  //
  // Expression: the cast expression is not embedded in the page
  // (the loader report carries only its key list), so the in-page
  // face uses "neutral", the same default as drawFaceAtFrame in
  // src/renderer/face-channel.mjs. While speaking the channel mouth
  // overrides it; outside speaking windows the expression mouth
  // shows. The palette is the Milo toolkit face palette
  // (outline #000b39, nose #fc978e, M77-M84), not the scene palette
  // (whose "ink" is a light text colour on a dark ground).
  //
  // The face() / faceSVG code below is an in-page copy of
  // src/draw/face.mjs (+ bezierEllipsePath from src/draw/part.mjs),
  // renamed hmeFace* because runtime.mjs is inlined as text and
  // cannot import. The numbers are the same: same mark geometry,
  // same 0.2 + 0.8 * mouthOpen scale (0 is a slit, never a
  // zero-height collapse), same #7a2e2e open/oval mouth fill. The
  // Node reference path (drawFaceAtFrame) stays the source of truth
  // for the mouth selection; this copy only renders it.
  const faceChannel = window.__hmeFaceChannel || null;
  const HME_FACE_PALETTE = { outline: "#000b39", nose: "#fc978e" };
  const HME_FACE_MOUTH_SHAPES = ["smile", "open", "oval"];
  const HME_FACE_COUNT = { front: 11, "three-quarter": 11, profile: 7 };
  const HME_FACE_EXPRESSIONS = {
    neutral: { eyes: "dots", mouth: "smile", brows: false },
    happy: { eyes: "closed", mouth: "open", brows: false },
    surprised: { eyes: "wide", mouth: "o", brows: true },
    sleepy: { eyes: "closed", mouth: "o", brows: false },
  };
  function hmeFaceR1(n) {
    return Math.round(n * 10) / 10;
  }
  function hmeBezierEllipsePath(cx, cy, rx, ry) {
    const k = 0.5522847498;
    const kx = hmeFaceR1(rx * k);
    const ky = hmeFaceR1(ry * k);
    const x0 = hmeFaceR1(cx - rx);
    const x1 = hmeFaceR1(cx + rx);
    const y0 = hmeFaceR1(cy - ry);
    const y1 = hmeFaceR1(cy + ry);
    return (
      `M ${hmeFaceR1(cx)},${y0}` +
      ` C ${hmeFaceR1(cx + kx)},${y0} ${x1},${hmeFaceR1(cy - ky)} ${x1},${hmeFaceR1(cy)}` +
      ` C ${x1},${hmeFaceR1(cy + ky)} ${hmeFaceR1(cx + kx)},${y1} ${hmeFaceR1(cx)},${y1}` +
      ` C ${hmeFaceR1(cx - kx)},${y1} ${x0},${hmeFaceR1(cy + ky)} ${x0},${hmeFaceR1(cy)}` +
      ` C ${x0},${hmeFaceR1(cy - ky)} ${hmeFaceR1(cx - kx)},${y0} ${hmeFaceR1(cx)},${y0} Z`
    );
  }
  function hmeFaceMarkGeometry(H) {
    return {
      eyeDX: 0.19 * H,
      eyeY: -0.065 * H,
      eyeR: 0.028 * H,
      eyeWideR: 0.041 * H,
      noseY: 0.032 * H,
      noseW: 0.055 * H,
      noseH: 0.028 * H,
      markY: 0.062 * H,
      markW: 0.074 * H,
      markH: 0.018 * H,
      smileY: 0.1 * H,
      smileW: 0.21 * H,
      smileDepth: 0.055 * H,
      smileStroke: 0.023 * H,
      whiskerStartX: 0.46 * H,
      whiskerTipX: 0.68 * H,
      whiskerYs: [-0.1 * H, 0, 0.083 * H],
      whiskerTipYs: [-0.13 * H, 0.028 * H, 0.13 * H],
    };
  }
  function hmeFace(head, view, expression, mouthOverride) {
    if (!head || typeof head.cx !== "number" || typeof head.cy !== "number" || typeof head.w !== "number") {
      throw new Error("FACE: head needs numeric cx, cy, and w");
    }
    if (!(view in HME_FACE_COUNT)) {
      throw new Error(`FACE: unknown view "${view}"; known views: front, three-quarter, profile`);
    }
    const expr = HME_FACE_EXPRESSIONS[expression];
    if (!expr) {
      throw new Error(`FACE: unknown expression "${expression}"; known: ${Object.keys(HME_FACE_EXPRESSIONS).join(", ")}`);
    }
    let overrideShape = null;
    let overrideOpen = null;
    if (mouthOverride !== null && mouthOverride !== undefined) {
      if (typeof mouthOverride !== "object" || Array.isArray(mouthOverride)) {
        throw new Error(`FACE: mouthOverride must be {mouthShape, mouthOpen}, got ${JSON.stringify(mouthOverride)}`);
      }
      if (!HME_FACE_MOUTH_SHAPES.includes(mouthOverride.mouthShape)) {
        throw new Error(`FACE: unknown mouthShape ${JSON.stringify(mouthOverride.mouthShape)}; known: ${HME_FACE_MOUTH_SHAPES.join(", ")}`);
      }
      if (typeof mouthOverride.mouthOpen !== "number" || !Number.isFinite(mouthOverride.mouthOpen) || mouthOverride.mouthOpen < 0 || mouthOverride.mouthOpen > 1) {
        throw new Error(`FACE: mouthOpen must be a finite number in 0..1, got ${JSON.stringify(mouthOverride.mouthOpen)}`);
      }
      overrideShape = mouthOverride.mouthShape;
      overrideOpen = mouthOverride.mouthOpen;
    }
    const mouthType = overrideShape ?? (expr.mouth === "o" ? "oval" : expr.mouth);
    const openFactor = overrideOpen === null ? 1 : 0.2 + 0.8 * overrideOpen;
    const H = head.w;
    const g = hmeFaceMarkGeometry(H);
    const cx = head.cx;
    const cy = head.cy;
    const faceCx = cx + ((head.turn || 0) * 0.2 * H);
    const marks = [];
    const push = (kind, shape) => marks.push({ kind, ...shape });
    const eyeShape = (x, r) => {
      if (expr.eyes === "closed") {
        return { type: "arc", x: hmeFaceR1(x), y: hmeFaceR1(cy + g.eyeY), rx: hmeFaceR1(r * 1.5), ry: hmeFaceR1(r), stroke: true };
      }
      return { type: "dot", x: hmeFaceR1(x), y: hmeFaceR1(cy + g.eyeY), rx: hmeFaceR1(r), ry: hmeFaceR1(r * 1.4) };
    };
    const eyeR = expr.eyes === "wide" ? g.eyeWideR : g.eyeR;
    if (view === "profile") {
      push("eye", eyeShape(faceCx + g.eyeDX, eyeR));
    } else {
      const farR = view === "three-quarter" ? hmeFaceR1(eyeR * 0.67) : eyeR;
      push("eye", eyeShape(faceCx - g.eyeDX, farR));
      push("eye", eyeShape(faceCx + g.eyeDX, eyeR));
    }
    push("nose", { type: "ellipse", x: hmeFaceR1(faceCx), y: hmeFaceR1(cy + g.noseY), rx: hmeFaceR1(g.noseW / 2), ry: hmeFaceR1(g.noseH / 2), fill: "nose" });
    push("mark", { type: "rect", x: hmeFaceR1(faceCx - g.markW / 2), y: hmeFaceR1(cy + g.markY - g.markH / 2), w: hmeFaceR1(g.markW), h: hmeFaceR1(g.markH) });
    if (mouthType === "open") {
      push("mouth", { type: "open", x: hmeFaceR1(faceCx), y: hmeFaceR1(cy + g.smileY), w: hmeFaceR1(g.smileW * 0.8), h: hmeFaceR1(g.smileDepth * 2.5 * openFactor) });
    } else if (mouthType === "oval") {
      push("mouth", { type: "oval", x: hmeFaceR1(faceCx), y: hmeFaceR1(cy + g.smileY + g.smileDepth), rx: hmeFaceR1(g.noseW * 0.67), ry: hmeFaceR1(g.smileDepth * 0.9 * openFactor) });
    } else {
      push("mouth", {
        type: "smile",
        x1: hmeFaceR1(faceCx - g.smileW / 2),
        y1: hmeFaceR1(cy + g.smileY),
        x2: hmeFaceR1(faceCx + g.smileW / 2),
        y2: hmeFaceR1(cy + g.smileY),
        cx: hmeFaceR1(faceCx),
        cy: hmeFaceR1(cy + g.smileY + g.smileDepth * 1.6 * openFactor),
        stroke: hmeFaceR1(g.smileStroke),
      });
    }
    if (expr.brows) {
      push("brow", { type: "arc", x: hmeFaceR1(faceCx - g.eyeDX), y: hmeFaceR1(cy + g.eyeY - 0.1 * H), rx: hmeFaceR1(g.eyeDX * 0.35), ry: hmeFaceR1(0.02 * H), stroke: true });
      push("brow", { type: "arc", x: hmeFaceR1(faceCx + g.eyeDX), y: hmeFaceR1(cy + g.eyeY - 0.1 * H), rx: hmeFaceR1(g.eyeDX * 0.35), ry: hmeFaceR1(0.02 * H), stroke: true });
    }
    const sides = view === "profile" ? [1] : [-1, 1];
    for (const side of sides) {
      for (let i = 0; i < 3; i++) {
        push("whisker", {
          type: "line",
          x1: hmeFaceR1(cx + side * g.whiskerStartX),
          y1: hmeFaceR1(cy + g.whiskerYs[i]),
          x2: hmeFaceR1(cx + side * g.whiskerTipX),
          y2: hmeFaceR1(cy + g.whiskerTipYs[i]),
        });
      }
    }
    const setCount = marks.filter((m) => m.kind !== "brow").length;
    const expected = HME_FACE_COUNT[view];
    if (setCount !== expected) {
      throw new Error(`FACE_COUNT: built ${setCount} face marks for view "${view}", expected ${expected}`);
    }
    return { marks, count: setCount, brows: marks.filter((m) => m.kind === "brow").length, view, expression, headW: H, mouthShape: mouthType, mouthOpen: overrideOpen };
  }
  function hmeFaceSvg(marks, palette) {
    const ink = palette.outline;
    const nose = palette.nose;
    const out = [];
    for (const m of marks) {
      if (m.kind === "eye" && m.type === "dot") {
        out.push(`<path d="${hmeBezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="${ink}"/>`);
      } else if (m.kind === "eye" && m.type === "arc") {
        out.push(`<path d="M ${hmeFaceR1(m.x - m.rx)},${m.y} Q ${m.x},${hmeFaceR1(m.y - m.ry * 2)} ${hmeFaceR1(m.x + m.rx)},${m.y}" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>`);
      } else if (m.kind === "brow") {
        out.push(`<path d="M ${hmeFaceR1(m.x - m.rx)},${m.y} Q ${m.x},${hmeFaceR1(m.y - m.ry * 2)} ${hmeFaceR1(m.x + m.rx)},${m.y}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`);
      } else if (m.kind === "nose") {
        out.push(`<path d="${hmeBezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="${nose}" stroke="${ink}" stroke-width="3"/>`);
      } else if (m.kind === "mark") {
        out.push(`<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" rx="2" fill="${ink}"/>`);
      } else if (m.kind === "mouth" && m.type === "smile") {
        out.push(`<path d="M ${m.x1},${m.y1} Q ${m.cx},${m.cy} ${m.x2},${m.y2}" fill="none" stroke="${ink}" stroke-width="${m.stroke}" stroke-linecap="round"/>`);
      } else if (m.kind === "mouth" && m.type === "open") {
        out.push(`<path d="M ${hmeFaceR1(m.x - m.w / 2)},${m.y} Q ${m.x},${hmeFaceR1(m.y - 2)} ${hmeFaceR1(m.x + m.w / 2)},${m.y} Q ${hmeFaceR1(m.x + m.w * 0.45)},${hmeFaceR1(m.y + m.h)} ${m.x},${hmeFaceR1(m.y + m.h)} Q ${hmeFaceR1(m.x - m.w * 0.45)},${hmeFaceR1(m.y + m.h)} ${hmeFaceR1(m.x - m.w / 2)},${m.y} Z" fill="#7a2e2e" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>`);
      } else if (m.kind === "mouth" && m.type === "oval") {
        out.push(`<ellipse cx="${m.x}" cy="${m.y}" rx="${m.rx}" ry="${m.ry}" fill="#7a2e2e" stroke="${ink}" stroke-width="4"/>`);
      } else if (m.kind === "whisker") {
        out.push(`<line x1="${m.x1}" y1="${m.y1}" x2="${m.x2}" y2="${m.y2}" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`);
      }
    }
    return out.join("\n");
  }
  // Mouth for one (instanceId, frame): the channel entry when the
  // instance is speaking with a well-formed mouth, else null for the
  // expression mouth. Mirrors mouthForFrame in
  // src/renderer/face-channel.mjs, including its malformed-entry
  // fallback: a bad shape or open draws the expression mouth, never
  // NaN pixels. A malformed channel object itself (wrong schema) is
  // a compile error, not a runtime fallback, so it is not rechecked
  // here per frame.
  function hmeFaceMouthForFrame(channel, instanceId, frame) {
    if (!channel || !channel.instances) return null;
    const inst = channel.instances[instanceId];
    if (!inst || !Array.isArray(inst.frames) || frame < 0 || frame >= inst.frames.length) return null;
    const e = inst.frames[frame];
    if (!e || !e.speaking) return null;
    if (typeof e.mouthShape !== "string" || HME_FACE_MOUTH_SHAPES.indexOf(e.mouthShape) === -1) return null;
    if (typeof e.mouthOpen !== "number" || !Number.isFinite(e.mouthOpen) || e.mouthOpen < 0 || e.mouthOpen > 1) return null;
    return { mouthShape: e.mouthShape, mouthOpen: e.mouthOpen };
  }
  // One face SVG per bound node, created once. faceByNode[nodeId] =
  // {instanceId, head, svg, lastHtml}.
  const faceByNode = {};
  if (faceChannel && faceChannel.instances) {
    const applied = (window.__hmeCharacters && window.__hmeCharacters.applied) || [];
    const nodeToInstance = {};
    for (const a of applied) {
      if (a && a.node && a.instanceId) nodeToInstance[a.node] = a.instanceId;
    }
    for (const instanceId of Object.keys(faceChannel.instances)) {
      if (Object.values(nodeToInstance).indexOf(instanceId) !== -1) continue;
      let nodeId = null;
      if (els[instanceId]) nodeId = instanceId;
      else {
        const base = instanceId.replace(/-\d+$/, "");
        if (els[base]) nodeId = base;
      }
      if (nodeId && !nodeToInstance[nodeId]) nodeToInstance[nodeId] = instanceId;
    }
    for (const node of scene.nodes) {
      const instanceId = nodeToInstance[node.id];
      if (!instanceId || !faceChannel.instances[instanceId]) continue;
      const box = node.box || { x: 0, y: 0, w: 0, h: 0 };
      const figureHeight = (node.rig && node.rig.figureHeight) || box.h || 0;
      let pivot = { x: 0.5, y: 0.1 };
      const rep = applied.find((a) => a && a.node === node.id);
      const snapBones = rep && rep.rigSnapshot && rep.rigSnapshot.bones;
      const headBone = Array.isArray(snapBones) ? snapBones.find((b) => b && b.id === "head") : null;
      if (headBone && headBone.pivot && typeof headBone.pivot.x === "number" && typeof headBone.pivot.y === "number") pivot = headBone.pivot;
      const head = { cx: pivot.x * (box.w || 0), cy: pivot.y * (box.h || 0), w: 0.49 * figureHeight, turn: 0 };
      const host = document.createElement("div");
      host.setAttribute("data-hme-face", node.id);
      host.style.position = "absolute";
      host.style.left = "0px";
      host.style.top = "0px";
      host.style.width = box.w + "px";
      host.style.height = box.h + "px";
      host.style.pointerEvents = "none";
      host.style.overflow = "visible";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", String(box.w));
      svg.setAttribute("height", String(box.h));
      svg.setAttribute("viewBox", "0 0 " + box.w + " " + box.h);
      svg.setAttribute("style", "overflow:visible;display:block");
      host.appendChild(svg);
      els[node.id].appendChild(host);
      faceByNode[node.id] = { instanceId, head, svg, lastHtml: null };
    }
  }

  function resolveColor(v) {
    if (typeof v !== "string") return v;
    if (v.startsWith("#")) return v;
    const e = palette[v];
    return e ? (typeof e === "string" ? e : e.color) : v;
  }

  function hexToRgba(hex, alpha) {
    const m = /^#([0-9a-fA-F]{6})$/.exec(hex || "");
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    return "rgba(" + ((v >> 16) & 255) + ", " + ((v >> 8) & 255) + ", " + (v & 255) + ", " + alpha + ")";
  }

  // CSS filter for a shape node's glow and/or soft, from sampled state.
  // "" when the node has neither, so flat nodes keep today's output.
  // Mirrors shapeFilterCss in compile.mjs (glow drop-shadow first, then
  // soft blur), so the per-frame value equals the compiled static value
  // when nothing is animated. Gradient stops are static in v1 and are
  // never touched here; only glow radius/intensity and soft radius move.
  function shapeFilterCss(s, node) {
    const p = node.props;
    const parts = [];
    if (p.glow) {
      const radius = s["props.glow.radius"] ?? p.glow.radius;
      const intensity = s["props.glow.intensity"] ?? p.glow.intensity;
      const color = resolveColor(s["props.glow.color"] !== undefined ? s["props.glow.color"] : p.glow.color);
      parts.push("drop-shadow(0 0 " + radius + "px " + hexToRgba(color, intensity) + ")");
    }
    if (p.soft) {
      const radius = s["props.soft.radius"] ?? p.soft.radius;
      parts.push("blur(" + radius + "px)");
    }
    return parts.join(" ");
  }

  // CSS filter for an image node's filter, from sampled state.
  // "" when the node has no filter and no track sets one, so
  // unfiltered images keep today's output. Mirrors imageFilterCss
  // in compile.mjs (grayscale first, then blur), so the per-frame
  // value equals the compiled static value when nothing moves.
  // The <img> is created once at compile time and only its src
  // attribute is swapped per frame, so setting style.filter here
  // survives every seek.
  function imageFilterCss(s, node) {
    const p = node.props;
    const gray = s["props.filter.grayscale"] ?? (p.filter && p.filter.grayscale);
    const blur = s["props.filter.blur"] ?? (p.filter && p.filter.blur);
    const parts = [];
    if (gray !== undefined) parts.push("grayscale(" + gray + ")");
    if (blur !== undefined) parts.push("blur(" + blur + "px)");
    return parts.join(" ");
  }

  // Per-frame glow/soft for an SVG shape node: update the compiled
  // filter's primitives (feGaussianBlur stdDeviation = soft radius,
  // feDropShadow stdDeviation = glow radius, flood-opacity = intensity).
  // No-op when the node has neither glow nor soft (no filter exists).
  function applySvgFilter(s, node, svg) {
    const p = node.props;
    if (!p.glow && !p.soft) return;
    const filterEl = svg.querySelector("filter");
    if (!filterEl) return;
    if (p.soft) {
      const blur = filterEl.querySelector("feGaussianBlur");
      if (blur) blur.setAttribute("stdDeviation", String(s["props.soft.radius"] ?? p.soft.radius));
    }
    if (p.glow) {
      const drop = filterEl.querySelector("feDropShadow");
      if (drop) {
        drop.setAttribute("stdDeviation", String(s["props.glow.radius"] ?? p.glow.radius));
        drop.setAttribute("flood-opacity", String(s["props.glow.intensity"] ?? p.glow.intensity));
        if (s["props.glow.color"] !== undefined) drop.setAttribute("flood-color", resolveColor(s["props.glow.color"]));
      }
    }
  }

  // Same points-to-d compiler as compile.mjs, for the per-frame d
  // update below. Numbers go through fmtNum (4 decimals), so frame 0
  // matches the compiled static d exactly when the scale is 1.
  function fmtNum(n) {
    return String(Number(Number(n).toFixed(4)));
  }

  function pointsToD(points, closed) {
    if (!Array.isArray(points) || points.length === 0) return "";
    const pt = (p) => fmtNum(p[0]) + " " + fmtNum(p[1]);
    const parts = ["M " + pt(points[0].anchor)];
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const anchor = pt(cur.anchor);
      if (cur.command === "cubic") {
        parts.push("C " + pt(prev.out || prev.anchor) + " " + pt(cur.in || cur.anchor) + " " + anchor);
      } else if (cur.command === "smooth") {
        parts.push("S " + pt(cur.in || cur.anchor) + " " + anchor);
      } else {
        parts.push("L " + anchor);
      }
    }
    if (closed) parts.push("Z");
    return parts.join(" ");
  }

  function rotateAbout(px, py, angleDeg, x, y) {
    const r = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    const dx = x - px;
    const dy = y - py;
    return { x: px + cos * dx - sin * dy, y: py + sin * dx + cos * dy };
  }

  function apply(state, frame) {
    // Scene camera: scale the whole stage about the camera center.
    // screen = zoom * (p - center) + center, written as translate +
    // scale + translate, mirroring the map camera's affine transform
    // on its layer group. Untouched when the scene has no camera, so
    // no-camera renders are unchanged. Text and stroke widths scale
    // with the stage; that is the intended camera behaviour.
    const cam = state.camera;
    // U2 world parallax: when any node sits on a depth plane other
    // than 1, the stage transform below is skipped and every node
    // moves per node, through parallaxOffset. At zoom 1 the stage
    // transform is the identity, so a centre pan alone would move
    // nothing; the per-node map is what makes the pan visible, at a
    // different rate per plane. Scenes with no depth plane keep the
    // stage transform exactly as before.
    const useWorldParallax = !!cam && scene.nodes.some((n) => n.depth !== undefined && n.depth !== 1);
    if (cam && !useWorldParallax) {
      const z = cam.zoom ?? 1;
      const cx = cam.center ? cam.center[0] : scene.meta.width / 2;
      const cy = cam.center ? cam.center[1] : scene.meta.height / 2;
      if (z !== 1 || cx !== scene.meta.width / 2 || cy !== scene.meta.height / 2) {
        // Origin 0 0: the default 50% 50% origin would shift the
        // explicit translates, so the fixed point would move.
        stage.style.transformOrigin = "0px 0px";
        stage.style.transform =
          "translate(" + fmtNum(cx) + "px, " + fmtNum(cy) + "px) scale(" + fmtNum(z) + ") translate(" + fmtNum(-cx) + "px, " + fmtNum(-cy) + "px)";
      } else {
        stage.style.transformOrigin = "";
        stage.style.transform = "";
      }
    }
    for (const node of scene.nodes) {
      const el = els[node.id];
      if (!el) continue;
      const s = state[node.id];
      if (!s) continue;
      const vis = s.visible;
      el.style.display = vis ? "" : "none";
      if (!vis) continue;
      let x = (node.box.x || 0) + (s["transform.x"] || 0);
      let y = (node.box.y || 0) + (s["transform.y"] || 0);
      // U1 physics: spring drives uniform scale, bounce drives vertical
      // offset and squash/stretch scale. Both scales multiply the
      // sampled transform scale. No physics block means all three stay
      // at their neutral values, so the transform below is unchanged.
      let physScale = 1;
      let physScaleX = 1;
      let physScaleY = 1;
      const phys = node.physics;
      if (phys) {
        if (phys.spring) {
          physScale = spring({
            frame,
            fps,
            from: phys.spring.from ?? 0,
            to: phys.spring.to ?? 1,
            mass: phys.spring.mass ?? 1,
            stiffness: phys.spring.stiffness ?? 190,
            damping: phys.spring.damping ?? 14,
            initialVelocity: phys.spring.initialVelocity ?? 0,
          });
        }
        if (phys.bounce) {
          const b = gravityBounce({
            frame,
            fps,
            startFrame: phys.bounce.startFrame ?? 0,
            gravity: phys.bounce.gravity ?? 1500,
            initialVy: phys.bounce.initialVy ?? -500,
            floorY: phys.bounce.floorY ?? 0,
            restitution: phys.bounce.restitution ?? 0.55,
            squashAmount: phys.bounce.squashAmount ?? 0.28,
            repeatEveryFrames: phys.bounce.repeatEveryFrames ?? 0,
          });
          y += b.offsetY;
          physScaleX = b.scaleX;
          physScaleY = b.scaleY;
        }
      }
      // U2 world rig: the arm angles come from solveTwoBone in the
      // bundled world module, never from the patch sine walk. The
      // secondary lag swings a secondary node only, never the arm, so
      // the hand still lands exactly on the IK target.
      let rigRot = null;
      if (node.rig) {
        const rigState = solveRigFrame(node.rig, frame, fps);
        const box = node.box;
        const baseX = node.transform ? node.transform.x ?? 0 : 0;
        const baseY = node.transform ? node.transform.y ?? 0 : 0;
        const restCentre = { x: box.x + baseX + box.w / 2, y: box.y + baseY + box.h / 2 };
        if (node.rig.role === "hand") {
          x = rigState.target.x - box.w / 2;
          y = rigState.target.y - box.h / 2;
          rigRot = 0;
        } else if (node.rig.role === "secondary") {
          const pivot = { x: box.x + box.w / 2, y: box.y };
          const c1 = rotateAbout(pivot.x, pivot.y, rigState.secondary, restCentre.x, restCentre.y);
          x = c1.x - box.w / 2;
          y = c1.y - box.h / 2;
          rigRot = rigState.secondary;
        } else {
          const isUpper = node.rig.role === "upper";
          const pivot = isUpper
            ? { x: node.rig.shoulder[0], y: node.rig.shoulder[1] }
            : { x: rigState.elbow.x, y: rigState.elbow.y };
          const angle = isUpper ? rigState.shoulderDeg : rigState.shoulderDeg + rigState.elbowDeg;
          const c1 = rotateAbout(pivot.x, pivot.y, angle, restCentre.x, restCentre.y);
          x = c1.x - box.w / 2;
          y = c1.y - box.h / 2;
          rigRot = angle;
        }
        window.__hmeRig = window.__hmeRig || {};
        window.__hmeRig[node.id] = rigState;
      }
      // U2 world parallax, after the rig: the rig writes scene
      // coordinates, so the parallax offset applies here, to the
      // final left and top, for rig nodes and plain nodes alike.
      // Depth defaults to 1, the actor plane. Zoom is 1 in the proof,
      // where this offset is exact: a node at depth d moves by
      // -pan * d, so distant planes lag and foreground planes run
      // ahead, all in the same direction.
      if (cam && useWorldParallax) {
        const off = parallaxOffset(
          { center: [cam.center[0], cam.center[1]], zoom: cam.zoom },
          node.depth ?? 1,
          scene.meta.width,
          scene.meta.height,
          x,
          y,
        );
        x += off.x;
        y += off.y;
      }
      el.style.left = x + "px";
      el.style.top = y + "px";
      el.style.opacity = String(s["transform.opacity"] ?? 1);
      // Non-uniform scale: scaleX and scaleY are effective values
      // from the evaluator (they fall back to the uniform scale).
      // A path node with points carries its scale in the points
      // themselves (see the shape branch below), so it never gets a
      // CSS scale as well: that would scale twice. Any other node
      // scales in CSS, about the anchor when one is set, else the
      // centre, which is the CSS default origin. When the scale is
      // uniform and no anchor is set, this string is byte-identical
      // to the old one.
      const sx = (s["transform.scaleX"] ?? s["transform.scale"] ?? 1) * physScale * physScaleX;
      const sy = (s["transform.scaleY"] ?? s["transform.scale"] ?? 1) * physScale * physScaleY;
      let rot = s["transform.rotation"] ?? 0;
      if (rigRot !== null) rot = rigRot;
      const hasPoints =
        node.type === "shape" &&
        node.props.kind !== "rect" &&
        node.props.kind !== "ellipse" &&
        Array.isArray(s["props.points"]) &&
        s["props.points"].length > 0 &&
        Array.isArray(s["props.points"][0].anchor);
      const pointsScaled = hasPoints && (sx !== 1 || sy !== 1);
      if (pointsScaled) {
        // Vertex scale and CSS rotation must share the same pivot on every seek.
        const ax = s["transform.anchorX"] ?? (node.box.w || 0) / 2;
        const ay = s["transform.anchorY"] ?? (node.box.h || 0) / 2;
        el.style.transformOrigin = ax + "px " + ay + "px";
        el.style.transform = "rotate(" + rot + "deg)";
      } else if (sx !== sy || s["transform.anchorX"] !== undefined || s["transform.anchorY"] !== undefined || physScale !== 1 || physScaleX !== 1 || physScaleY !== 1) {
        const ax = s["transform.anchorX"] ?? (node.box.w || 0) / 2;
        const ay = s["transform.anchorY"] ?? (node.box.h || 0) / 2;
        el.style.transformOrigin = ax + "px " + ay + "px";
        el.style.transform = "scale(" + sx + ", " + sy + ") rotate(" + rot + "deg)";
      } else {
        // Uniform child scales include inherited scale on the resolved axes.
        el.style.transform = "scale(" + sx + ") rotate(" + rot + "deg)";
      }
      if (node.type === "text") {
        if (s["props.color"] !== undefined) el.style.color = resolveColor(s["props.color"]);
        if (s["props.text"] !== undefined && !node.props.kinetic) el.textContent = s["props.text"];
        // Text stroke and shadow (GAP-08): the sampled value wins,
        // the static prop is the fallback. Untouched when the node
        // has neither, so plain text renders exactly as before.
        // Mirrors textStrokeCss/textShadowCss in compile.mjs.
        const strokeColor = s["props.stroke.color"] !== undefined ? s["props.stroke.color"] : node.props.stroke && node.props.stroke.color;
        const strokeWidth = s["props.stroke.width"] !== undefined ? s["props.stroke.width"] : node.props.stroke && node.props.stroke.width;
        if (strokeColor !== undefined && strokeWidth !== undefined) {
          el.style.webkitTextStroke = strokeWidth + "px " + resolveColor(strokeColor);
          el.style.paintOrder = "stroke fill";
        }
        const shadowColor = s["props.shadow.color"] !== undefined ? s["props.shadow.color"] : node.props.shadow && node.props.shadow.color;
        if (shadowColor !== undefined) {
          const ox = s["props.shadow.offsetX"] ?? (node.props.shadow && node.props.shadow.offsetX) ?? 0;
          const oy = s["props.shadow.offsetY"] ?? (node.props.shadow && node.props.shadow.offsetY) ?? 2;
          const blur = s["props.shadow.blur"] ?? (node.props.shadow && node.props.shadow.blur) ?? 4;
          el.style.textShadow = ox + "px " + oy + "px " + blur + "px " + resolveColor(shadowColor);
        }
      } else if (node.type === "shape") {
        const kind = node.props.kind;
        if (kind === "rect" || kind === "ellipse") {
          // Per-frame box size: the sampled box.w and box.h land on
          // the div, so a box.w track grows the rect on screen. The
          // sampled value falls back to the static box, so a rect
          // with no box track keeps exactly its compiled size.
          // Points shapes never reach this branch: their size lives
          // in the SVG path and viewBox, not the div.
          el.style.width = (s["box.w"] ?? node.box.w ?? 0) + "px";
          el.style.height = (s["box.h"] ?? node.box.h ?? 0) + "px";
          // A gradient fill is a background image in the compiled HTML.
          // The sampled fill is an object for gradient nodes, so
          // s["props.fill"] is undefined there; the node-fill guard below
          // is a second lock: never paint a flat backgroundColor over a
          // compiled gradient. Flat nodes behave exactly as before.
          if (s["props.fill"] !== undefined && typeof node.props.fill !== "object") el.style.backgroundColor = resolveColor(s["props.fill"]);
          const filter = shapeFilterCss(s, node);
          if (filter) el.style.filter = filter;
          if (s["props.stroke.color"] !== undefined) {
            el.style.borderColor = resolveColor(s["props.stroke.color"]);
            el.style.borderWidth = (s["props.stroke.width"] ?? 0) + "px";
            el.style.borderStyle = "solid";
          }
        } else {
          const svg = el.querySelector("svg");
          if (svg) {
            const path = svg.querySelector("path,line,polyline,polygon");
            if (path) {
              // Per-frame d: the sampled points list (morphed by the
              // evaluator, deformed, then scaled about the anchor
              // here) compiles to d on every frame. This is what
              // makes a morph visible: frame 0 alone is static.
              if (hasPoints) {
                let pts = s["props.points"];
                if (sx !== 1 || sy !== 1) {
                  const ax = s["transform.anchorX"] ?? (node.box.w || 0) / 2;
                  const ay = s["transform.anchorY"] ?? (node.box.h || 0) / 2;
                  pts = scalePoints(pts, sx, sy, ax, ay);
                }
                path.setAttribute("d", pointsToD(pts, s["props.closed"] ?? node.props.closed));
              }
              // Same gradient guard as divs: a gradient fill is
              // fill="url(#grad-...)" in the compiled HTML and the sampled
              // fill is an object, so a flat fill is never painted over it.
              if (s["props.fill"] !== undefined && typeof node.props.fill !== "object") path.setAttribute("fill", resolveColor(s["props.fill"]));
              if (s["props.stroke.color"] !== undefined) {
                path.setAttribute("stroke", resolveColor(s["props.stroke.color"]));
                path.setAttribute("stroke-width", String(s["props.stroke.width"] ?? 1));
              }
            }
            if (path && s["props.reveal"] !== undefined) {
              const fraction = Math.max(0, Math.min(1, s["props.reveal"]));
              path.setAttribute("pathLength", "1");
              path.setAttribute("stroke-dasharray", fraction + " 1");
              // A zero-length dash with a round cap still paints a dot.
              path.setAttribute("stroke-opacity", fraction === 0 ? "0" : "1");
            }
            applySvgFilter(s, node, svg);
            // U1 drawing: line boil steps the turbulence seed per frame,
            // one seed per boilStepFrames frames, cycling 1 to 6.
            const boilStyle = node.props.style ?? scene.style;
            if (boilStyle) {
              const boilRule = STYLE_RULES[boilStyle];
              if (boilRule && boilRule.boilStepFrames > 0) {
                const turb = svg.querySelector('filter[id^="hm-boil-"] feTurbulence');
                if (turb) turb.setAttribute("seed", String((Math.floor(frame / boilRule.boilStepFrames) % 6) + 1));
              }
            }
          }
        }
      } else if (node.type === "image") {
        const img = el.querySelector("img");
        if (img) {
          // Per-frame src swap: the sampled value is the scene-relative
          // path from the timeline key, but the compiled <img> holds a
          // data URI, so resolve the sampled path through the map
          // compile.mjs embeds (window.__hmeSrcMap). The swap happens
          // ONLY when the sampled value is in the map. Otherwise the
          // compiled data URI stays: an unmapped value is the static
          // props.src of a node with no src track, and writing the raw
          // scene-relative path over the data URI renders black. The
          // src is set only when it differs, so a frame that keeps the
          // same pose does not reload the image.
          if (s["props.src"] !== undefined) {
            const map = window.__hmeSrcMap || {};
            if (Object.prototype.hasOwnProperty.call(map, s["props.src"])) {
              const next = map[s["props.src"]];
              if (next !== (img.getAttribute("src") || "")) img.setAttribute("src", next);
            }
          }
          // A track can add a filter to a node that has none in its
          // props, so the sampled keys count too, not just p.filter.
          if (node.props.filter || s["props.filter.grayscale"] !== undefined || s["props.filter.blur"] !== undefined) {
            img.style.filter = imageFilterCss(s, node);
          }
        }
      } else if (node.type === "stack") {
        // Stack node: every slice is painted pixel by pixel with the
        // nearest neighbour inverse map, never with a rotated drawImage.
        // Chromium blends colours on a rotated drawImage even with
        // smoothing off, which put 113 to 154 colours on mid-angle
        // frames. A per-pixel inverse map only ever copies a real
        // sheet pixel, so a frame can only hold sheet palette colours
        // at any angle. Ground slice first, each next slice lifted by
        // spacing times scale and painted over the last, so the top
        // slice wins where slices overlap. The map matches
        // stackNearestSrc in the evaluator bundle: the forward map
        // rotates the slice, then scales in screen space, so squash is
        // screen height. The inverse unscales first, then rotates by
        // plus angle, then floors to the source pixel.
        const canvas = el.querySelector("canvas");
        const sheet = el.querySelector("img[data-stack-sheet]");
        if (canvas && sheet && sheet.complete && sheet.naturalWidth > 0) {
          const ctx = canvas.getContext("2d");
          const w = canvas.width;
          const h = canvas.height;
          const count = s["props.sliceCount"] ?? node.props.sliceCount;
          const sw = s["props.sliceW"] ?? node.props.sliceW;
          const sh = s["props.sliceH"] ?? node.props.sliceH;
          const squash = s["props.squash"] ?? node.props.squash ?? 0.75;
          const spacing = s["props.spacing"] ?? node.props.spacing ?? 1;
          const scale = s["props.scale"] ?? node.props.scale ?? 8;
          const angle = s["props.angle"] ?? node.props.angle ?? 0;
          // Sheet pixels, read once per sheet: a 1 to 1 drawImage with
          // no rotate and no scale copies the sheet exactly, so the
          // cached pixels are the true palette. The cache lives on the
          // img element and is rebuilt when the sheet size differs.
          const sheetW = count * sw;
          let pix = sheet.__hmeStackPixels;
          if (!pix || pix.width !== sheetW || pix.height !== sh) {
            const off = document.createElement("canvas");
            off.width = sheetW;
            off.height = sh;
            const octx = off.getContext("2d");
            octx.imageSmoothingEnabled = false;
            octx.drawImage(sheet, 0, 0);
            pix = octx.getImageData(0, 0, sheetW, sh);
            sheet.__hmeStackPixels = pix;
          }
          const src = pix.data;
          const img = ctx.createImageData(w, h);
          const dst = img.data;
          const ang = (angle * Math.PI) / 180;
          let cs = Math.cos(ang);
          let sn = Math.sin(ang);
          // Cardinal snap, same as stackNearestSrc: sin(180 deg) is
          // 1e-16, not 0, and that dust floors the centre column to the
          // wrong source pixel. Snap dust to 0 so cardinal angles map
          // exactly, like the unrotated frame does.
          if (Math.abs(cs) < 1e-12) cs = 0;
          if (Math.abs(sn) < 1e-12) sn = 0;
          const invScale = 1 / scale;
          const invScaleY = 1 / (scale * squash);
          const halfW = sw / 2;
          const halfH = sh / 2;
          // Screen half extents of one rotated slice: rotate the centred
          // slice corners, then scale x by scale and y by scale times
          // squash, so the box matches the forward map.
          const ex = scale * (Math.abs(cs) * halfW + Math.abs(sn) * halfH);
          const ey = scale * squash * (Math.abs(sn) * halfW + Math.abs(cs) * halfH);
          const cx = w / 2;
          const cyBase = h / 2 + ((count - 1) * spacing * scale) / 2;
          const x0 = Math.max(0, Math.ceil(cx - ex));
          const x1 = Math.min(w - 1, Math.floor(cx + ex));
          const stepX = cs * invScale;
          const stepY = sn * invScale;
          for (let i = 0; i < count; i++) {
            const cy = cyBase - i * spacing * scale;
            const y0 = Math.max(0, Math.ceil(cy - ey));
            const y1 = Math.min(h - 1, Math.floor(cy + ey));
            const srcBase = i * sw;
            for (let y = y0; y <= y1; y++) {
              const uy = (y - cy) * invScaleY;
              // Rotated coords at the left edge of the row, then step by
              // cs and sn times invScale per pixel, so no multiply per pixel.
              let rx = cs * (x0 - cx) * invScale - sn * uy;
              let ry = sn * (x0 - cx) * invScale + cs * uy;
              let dstIdx = (y * w + x0) * 4;
              for (let x = x0; x <= x1; x++) {
                const su = Math.floor(rx + halfW);
                if (su >= 0 && su < sw) {
                  const sv = Math.floor(ry + halfH);
                  if (sv >= 0 && sv < sh) {
                    const sIdx = (sv * sheetW + srcBase + su) * 4;
                    if (src[sIdx + 3] !== 0) {
                      dst[dstIdx] = src[sIdx];
                      dst[dstIdx + 1] = src[sIdx + 1];
                      dst[dstIdx + 2] = src[sIdx + 2];
                      dst[dstIdx + 3] = src[sIdx + 3];
                    }
                  }
                }
                rx += stepX;
                ry += stepY;
                dstIdx += 4;
              }
            }
          }
          ctx.putImageData(img, 0, 0);
        }
      }
      // Gap 2 face: the channel mouth for this node at this frame.
      // Non-speaking frames (mouth null) draw the expression mouth
      // through hmeFace, never undefined and never a zero-height
      // collapse (open 0 is a 0.2-scale slit inside hmeFace). The
      // fragment is written only when it changes, so a held mouth
      // costs no DOM write. A hidden node is skipped above (display
      // none hides the face with it) and redrawn when visible again.
      const faceInfo = faceByNode[node.id];
      if (faceInfo) {
        const mouth = hmeFaceMouthForFrame(faceChannel, faceInfo.instanceId, frame);
        const drawn = hmeFace(faceInfo.head, "front", "neutral", mouth ? { mouthShape: mouth.mouthShape, mouthOpen: mouth.mouthOpen } : null);
        const html = hmeFaceSvg(drawn.marks, HME_FACE_PALETTE);
        if (html !== faceInfo.lastHtml) {
          faceInfo.svg.innerHTML = html;
          faceInfo.lastHtml = html;
        }
      }
      // map and chart nodes are owned by their module runtimes, which read
      // the same sampled state and register waiters below.
    }
  }

  const waiters = [];
  if (window.__hmeTestHangWaiter) waiters.push(() => new Promise(() => {}));
  let lastState = null;

  async function seek(f) {
    tl.pause();
    tl.time(f / fps, false);
    if (Math.abs(tl.time() * fps - f) >= 1e-6) {
      const err = new Error("SEEK_MISMATCH frame " + f);
      err.code = "SEEK_MISMATCH";
      throw err;
    }
    const state = sampleScene(scene, f);
    lastState = state;
    apply(state, f);
    for (const w of waiters) {
      // No timers in page code (prompt 02): the timeout is counted in
      // requestAnimationFrame ticks, about 5 s at 60 fps.
      let ticks = 0;
      const timeout = (async () => {
        while (ticks < 300) {
          await new Promise((r) => requestAnimationFrame(r));
          ticks++;
        }
        const e = new Error("MODULE_WAIT_TIMEOUT frame " + f);
        e.code = "MODULE_WAIT_TIMEOUT";
        throw e;
      })();
      await Promise.race([w(f, state), timeout]);
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return state;
  }

  const ready = (async () => {
    await document.fonts.ready;
    for (const font of scene.fonts) {
      // document.fonts.check only reports fonts already loaded. A font
      // nothing has used yet (map labels are built by the map runtime,
      // after ready) would report false, so load each declared font first.
      try {
        await document.fonts.load(font.weight + " 16px '" + font.family + "'");
      } catch (e) {
        const err = new Error("FONT_MISSING " + font.family + " " + font.weight);
        err.code = "FONT_MISSING";
        throw err;
      }
      const ok = document.fonts.check(font.weight + " 16px '" + font.family + "'");
      if (!ok) {
        const err = new Error("FONT_MISSING " + font.family + " " + font.weight);
        err.code = "FONT_MISSING";
        throw err;
      }
    }
    // Stack sheets: decode each hidden sheet img before the first
    // seek, or the first frames would draw an empty canvas.
    for (const img of document.querySelectorAll("img[data-stack-sheet]")) {
      try {
        await img.decode();
      } catch (e) {
        const err = new Error("STACK_SHEET_DECODE " + (img.getAttribute("src") || "").slice(0, 40));
        err.code = "STACK_SHEET_DECODE";
        throw err;
      }
    }
  })();

  return {
    ready,
    frameCount: duration,
    seek,
    waiters,
    get state() {
      return lastState;
    },
  };
})();
