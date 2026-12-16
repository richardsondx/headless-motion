// Pip, an otter on the shore. Local child boxes double as animation pivots.
export function stage({
  shape,
  track,
  duration,
  mouth,
  act,
  recap,
  action,
  strokes,
}) {
  const ink = "#342b43",
    fur = "#bc6844",
    cream = "#ffe4b8";
  function oval(id, x, y, a, b, color, width = 0, parent = null) {
    return shape(
      id,
      `M0 ${b} a${a} ${b} 0 1 0 ${2 * a} 0 a${a} ${b} 0 1 0 ${-2 * a} 0`,
      color,
      width,
      parent,
      [x - a, y - b, 2 * a, 2 * b],
    );
  }
  shape("sky", "M0 0H1920V1080H0Z", "#fff6df");
  oval("sun", 1706, 164, 88, 88, "#ffcb48");
  for (let i = 0; i < 12; i++) {
    const t = (i * Math.PI) / 6,
      x = Math.cos(t),
      y = Math.sin(t);
    shape(
      "ray-" + i,
      `M${1706 + 112 * x} ${164 + 112 * y} l${18 * x} ${18 * y}`,
      "none",
      12,
      null,
      undefined,
      "#ffcb48",
    );
  }
  for (const [i, x, y] of [
    [0, 36, 162],
    [1, 1480, 322],
  ]) {
    shape(
      "cloud-" + i,
      "M0 76 Q4 26 70 42 C100 -38 201 -11 206 42 Q277 26 284 76 Z",
      "#ffffff",
      0,
      null,
      [x, y, 290, 90],
    );
    track("cloud-" + i, "x", [
      [0, 0],
      [duration, 132],
    ]);
  }
  shape(
    "cape",
    "M0 780V526 Q248 406 512 613 T882 744 L882 820 H0Z M1510 760 Q1760 632 1920 470 V800Z",
    "#a3d9b6",
  );
  shape(
    "sea",
    "M0 733 Q320 698 670 735 T1380 732 T2020 728 V1080H0Z",
    "#73d6d5",
  );
  shape(
    "bay",
    "M0 880 Q264 830 570 873 T1160 870 T1720 866 T2100 848 V1080H0Z",
    "#36b8c2",
  );
  for (let i = 0; i < 16; i++) {
    const x = 610 + ((i * 317) % 1270),
      y = 780 + ((i * 83) % 290);
    shape(
      "foam-" + i,
      `M${x} ${y} q24 14 50 0`,
      "none",
      9,
      null,
      undefined,
      "#b3f4e4",
    );
    track(
      "foam-" + i,
      "x",
      Array.from({ length: Math.floor(duration / 24) + 1 }, (_, j) => [
        j * 24,
        24 * Math.sin(i + j * 1.5),
      ]),
    );
  }
  shape("shore", "M0 830 Q514 770 845 1080 H0Z", "#ffdb93");
  oval("shadow", 351, 968, 274, 39, "#eaa465");
  shape(
    "tail",
    "M268 957 Q34 995 50 806 Q59 768 91 807 Q135 879 253 861 Z",
    fur,
    12,
  );
  for (const x of [243, 466]) oval("foot-" + x, x, 935, 93, 46, fur, 12);
  shape(
    "body",
    "M185 821 Q210 557 372 561 Q516 555 545 823 C576 967 151 973 185 821Z",
    "#146488",
    12,
  );
  shape("pocket", "M307 758 H446 V800 Q379 879 307 800 Z", "#398daa", 9);
  oval("snap", 376, 782, 12, 12, "#ffcf42");
  oval("paw", 204, 762, 61, 99, fur, 12).transform = { rotation: 21 };
  shape(
    "arm",
    "M0 85 Q41 12 130 3 C202 -10 212 88 157 108 Q29 190 0 85Z",
    fur,
    12,
    null,
    [470, 638, 200, 150],
  ).transform = { anchorX: 25, anchorY: 85 };
  const gesture = [
    [0, 20],
    [14, -32],
    [23, -9],
    [33, -32],
    [46, 16],
  ];
  for (const { cue } of strokes) gesture.push([cue.down, -29], [cue.up, 9]);
  gesture.push(
    [act.start, -32],
    [act.end - 1, 12],
    [recap.start + 16, -32],
    [duration - 6, 8],
  );
  track("arm", "rotation", gesture);
  shape(
    "scarf",
    "M447 601 Q606 566 675 633 L618 647 L637 705 Q543 697 447 601Z",
    "#f35e48",
    11,
  );
  oval("collar", 357, 614, 177, 58, "#f35e48", 12);
  shape("head", "M0 0", "none", 0, null, [80, 252, 540, 380]);
  track(
    "head",
    "rotation",
    Array.from({ length: Math.floor(duration / 18) + 1 }, (_, i) => [
      18 * i,
      3 * Math.sin(i * 1.7),
    ]),
  );
  for (const x of [81, 453]) {
    oval("ear-" + x, x, 84, 61, 63, fur, 12, "head");
    oval("inner-" + x, x, 84, 33, 34, "#773f3c", 0, "head");
  }
  shape(
    "face",
    "M21 219 C25 -67 497 -91 523 205 C566 434 -8 435 21 219Z",
    fur,
    13,
    "head",
  );
  shape(
    "bib",
    "M64 230 C59 139 177 88 288 179 C419 76 517 160 492 258 C448 390 81 388 64 230Z",
    cream,
    0,
    "head",
  );
  for (const x of [196, 388]) {
    oval("eye-" + x, x, 201, 22, 33, ink, 0, "head");
    oval("glint-" + x, 14, 20, 7, 8, "#ffffff", 0, "eye-" + x);
    const blink = [[0, 1]];
    for (let f = 55; f + 5 < duration; f += 89)
      blink.push([f, 1], [f + 2, 0.08], [f + 5, 1]);
    track("eye-" + x, "scaleY", blink);
    track("eye-" + x, "x", [
      [0, 0],
      [42, 0],
      [55, 10],
      [recap.start, 10],
      [recap.start + 12, 0],
    ]);
    oval("cheek-" + x, x < 250 ? 120 : 450, 254, 33, 17, "#fa9c7f", 0, "head");
  }
  oval("mouth", 294, 285, 29, 32, ink, 0, "head");
  oval("tongue", 29, 47, 19, 11, "#ff8186", 0, "mouth");
  track("mouth", "scaleY", mouth);
  shape(
    "nose",
    "M250 232 C246 202 341 202 338 232 Q299 290 250 232Z",
    ink,
    0,
    "head",
  );
  shape(
    "smile",
    "M247 264 Q268 293 294 265 Q320 293 343 264",
    "none",
    9,
    "head",
  );
  shape(
    "hat",
    "M143 39 L166 -50 Q244 -98 324 -50 L350 22Z",
    "#ffca3e",
    11,
    "head",
  );
  shape(
    "brim",
    "M95 65 Q78 25 222 8 Q389 -14 404 26 Q415 72 278 62 Q124 87 95 65Z",
    "#ffdc60",
    11,
    "head",
  );
  for (let i = 0; i < 7; i++) {
    const t = (i * 2 * Math.PI) / 7;
    const id = "spark-" + i;
    const f = act.start + i * 2;
    shape(
      id,
      "M30 0 Q31 29 60 30 Q31 31 30 60 Q29 31 0 30 Q29 29 30 0",
      "#ffad18",
      0,
      null,
      [1170 + 396 * Math.cos(t), 455 + 325 * Math.sin(t), 60, 60],
    ).visible = { in: f, out: f + 21 };
    track(id, "scale", [
      [f, 0.02],
      [f + 7, 1.2],
      [f + 20, 0.03],
    ]);
  }
  if (action === "swim") {
    for (let i = 0; i < 5; i++) {
      const f = act.start + 26 + i * 11;
      oval(
        "bubble-" + i,
        1135 + 55 * i,
        894,
        14 + i * 3,
        14 + i * 3,
        "#dcfffa",
        4,
      ).visible = { in: f, out: recap.start };
      track("bubble-" + i, "y", [
        [f, 0],
        [recap.start, -232],
      ]);
    }
  }
}
