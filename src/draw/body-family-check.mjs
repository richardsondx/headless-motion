// body-family-check.mjs — the DV-6 drawing checker.
//
// It grades body plan families the way the DV-1 to DV-4 checkers
// grade their parts: numbers only, named faults, fixed bars.
//
// - FAMILY_BAND: every family parameter, probed just outside
//   its band on both sides, is rejected with a BODY_FAMILY
//   error, and the family ear shape outside its band is too.
// - FAMILY_DISTINCT: the two shipping families differ by at
//   least the stated margins on trunk aspect, limb share,
//   muzzle length, and tail share, measured on the plans.
// - FAMILY_CHECKER_PASS: for each family, the rendered
//   character's geometry passes the existing DV-1 face checker,
//   the DV-2 hand checker (plain hand and grip scene), the DV-3
//   foot checker (stand feet and the sit fixture), and the DV-4
//   marking cycle checker, all built at that family's plan.
//   A failure is reported under the underlying checker's own
//   fault name, tagged with the family.
//
// checkBodyFamilies({ U, plans }): plans defaults to one plan
// per shipping family at U; a caller may pass broken plans to
// prove the checker can fail (the distinctness bar is graded on
// whatever plans it is given).

import { bodyPlan, FAMILIES } from "./body-plan.mjs";
import { faceAtTurn } from "./face.mjs";
import { checkFaceModel } from "./face-check.mjs";
import { handAt, gripScene } from "./hand.mjs";
import { checkHand, checkGripScene } from "./hand-check.mjs";
import { footAt } from "./foot.mjs";
import { checkFoot, checkFootScene } from "./foot-check.mjs";
import { markingsFor, TIGER_MARKINGS } from "./marking.mjs";
import { checkMarkingCycle } from "./marking-check.mjs";
import { rig, posePreset } from "./rig.mjs";

export const FAMILY_CHECK_BARS = Object.freeze({
  trunkAspectDiff: 0.15,
  limbShareDiff: 0.04,
  muzzleDiff: 0.2,
  tailShareDiff: 0.1,
});

const NUMERIC_PARAMS = ["headRatio", "trunkAspect", "limbToTrunk", "tailToTrunk", "muzzleLength"];

export function checkBodyFamilies({ U = 128, plans = null } = {}) {
  const findings = [];
  const perFamily = {};
  const built = plans ?? Object.fromEntries(Object.keys(FAMILIES).map((name) => [name, bodyPlan(U, { family: name })]));

  // FAMILY_BAND: probe each numeric parameter just outside its
  // band, and an ear shape outside the family's band.
  for (const [name, fam] of Object.entries(FAMILIES)) {
    for (const key of NUMERIC_PARAMS) {
      const band = fam[key];
      for (const probe of [band.min - 0.01, band.max + 0.01]) {
        let threw = null;
        try {
          bodyPlan(U, { family: name, [key]: probe });
        } catch (err) {
          threw = err;
        }
        if (!threw || !/BODY_FAMILY/.test(threw.message)) {
          findings.push({ fault: "FAMILY_BAND", family: name, detail: `${key} ${probe} was not rejected with a BODY_FAMILY error (band ${band.min}-${band.max})` });
        }
      }
    }
    const badEar = name === "milo" ? "round" : "triangle";
    let earThrew = null;
    try {
      bodyPlan(U, { family: name, earShape: badEar });
    } catch (err) {
      earThrew = err;
    }
    if (!earThrew || !/BODY_FAMILY/.test(earThrew.message)) {
      findings.push({ fault: "FAMILY_BAND", family: name, detail: `earShape "${badEar}" was not rejected with a BODY_FAMILY error` });
    }
  }

  // FAMILY_DISTINCT: the shipping families, on the given plans.
  const names = Object.keys(built);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = built[names[i]];
      const b = built[names[j]];
      const checks = [
        ["trunkAspect", Math.abs(a.trunkAspect - b.trunkAspect), FAMILY_CHECK_BARS.trunkAspectDiff],
        ["limbToTrunk", Math.abs(a.limbToTrunk - b.limbToTrunk), FAMILY_CHECK_BARS.limbShareDiff],
        ["muzzleLength", Math.abs(a.muzzleLength - b.muzzleLength), FAMILY_CHECK_BARS.muzzleDiff],
        ["tailToTrunk", Math.abs(a.tailToTrunk - b.tailToTrunk), FAMILY_CHECK_BARS.tailShareDiff],
      ];
      for (const [key, diff, bar] of checks) {
        if (!(diff >= bar)) {
          findings.push({ fault: "FAMILY_DISTINCT", family: `${names[i]}/${names[j]}`, detail: `${key} differs by ${diff.toFixed(3)}, bar ${bar}` });
        }
      }
      if (a.earShape === b.earShape) {
        findings.push({ fault: "FAMILY_DISTINCT", family: `${names[i]}/${names[j]}`, detail: `both families use earShape "${a.earShape}"` });
      }
    }
  }

  // FAMILY_CHECKER_PASS: DV-1 to DV-4 at each family's plan.
  for (const [name, plan] of Object.entries(built)) {
    const record = {};

    // DV-1: the face checker on a head sized by this plan, with
    // the plan's muzzle length carried on the head descriptor.
    const head = { cx: 0, cy: 0, w: plan.headW, muzzleScale: plan.muzzleScale };
    const dv1 = checkFaceModel(head, (h, t, e, o) => faceAtTurn(h, t, e, o));
    record.dv1 = { ok: dv1.ok, findings: dv1.findings.length, samples: dv1.samples };
    for (const f of dv1.findings) findings.push({ ...f, family: name, via: "DV-1" });

    // DV-2: plain hand and the grip scene at this plan.
    const rodEnds = (angleDeg, len = 300) => {
      const rad = (angleDeg * Math.PI) / 180;
      const p1 = { x: 100, y: 300 };
      return [p1, { x: Math.round(p1.x + Math.cos(rad) * len), y: Math.round(p1.y + Math.sin(rad) * len) }];
    };
    let dv2Findings = 0;
    const handRes = checkHand(handAt(plan, { x: 200, y: 200 }));
    dv2Findings += handRes.findings.length;
    for (const f of handRes.findings) findings.push({ ...f, family: name, via: "DV-2" });
    for (const angle of [-35, -13.3, 25]) {
      const [p1, p2] = rodEnds(angle);
      const gripRes = checkGripScene(gripScene(plan, p1, p2));
      dv2Findings += gripRes.findings.length;
      for (const f of gripRes.findings) findings.push({ ...f, family: name, via: "DV-2", detail: `angle ${angle}: ${f.detail ?? f.fault}` });
    }
    record.dv2 = { ok: dv2Findings === 0, findings: dv2Findings };

    // DV-3: stand feet and the sit fixture at this plan.
    let dv3Findings = 0;
    const stand = rig(plan, posePreset("stand").params);
    for (const [leg, side] of [[stand.legs.left, -1], [stand.legs.right, 1]]) {
      const foot = footAt(plan, leg.ankle, { side, view: "front", footBottomY: leg.footBottomY, planted: leg.planted });
      const res = checkFoot(foot, { groundY: leg.footBottomY });
      dv3Findings += res.findings.length;
      for (const f of res.findings) findings.push({ ...f, family: name, via: "DV-3" });
    }
    const sitPosed = rig(plan, posePreset("sit").params);
    const sitScene = {
      left: footAt(plan, sitPosed.legs.left.ankle, { side: -1, view: "front", footBottomY: sitPosed.legs.left.footBottomY, planted: sitPosed.legs.left.planted }),
      right: footAt(plan, sitPosed.legs.right.ankle, { side: 1, view: "front", footBottomY: sitPosed.legs.right.footBottomY, planted: sitPosed.legs.right.planted }),
      sit: true,
    };
    const sitRes = checkFootScene(sitScene);
    dv3Findings += sitRes.findings.length;
    for (const f of sitRes.findings) findings.push({ ...f, family: name, via: "DV-3" });
    record.dv3 = { ok: dv3Findings === 0, findings: dv3Findings, sitOverlapSqPx: sitRes.sitOverlapSqPx };

    // DV-4: the marking cycle (squash, turn, body turn) at this
    // plan, standing and sit bases.
    let dv4Findings = 0;
    let maxSlide = 0;
    for (const base of [{}, posePreset("sit").params]) {
      const res = checkMarkingCycle(plan, TIGER_MARKINGS, markingsFor, base);
      dv4Findings += res.findings.length;
      maxSlide = Math.max(maxSlide, res.maxSlide ?? 0);
      for (const f of res.findings) findings.push({ ...f, family: name, via: "DV-4" });
    }
    record.dv4 = { ok: dv4Findings === 0, findings: dv4Findings, maxSlide };

    record.checkerPass = record.dv1.ok && record.dv2.ok && record.dv3.ok && record.dv4.ok;
    if (!record.checkerPass) {
      findings.push({ fault: "FAMILY_CHECKER_PASS", family: name, detail: `DV-1 ${record.dv1.findings}, DV-2 ${record.dv2.findings}, DV-3 ${record.dv3.findings}, DV-4 ${record.dv4.findings} findings at this family plan` });
    }
    perFamily[name] = record;
  }

  return { ok: findings.length === 0, findings, perFamily, U };
}
