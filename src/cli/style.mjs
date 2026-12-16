import {compose} from "../styles/compose.mjs";
import {studyCard,objectCard} from "../styles/report.mjs";
import {spawnSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {dirname,join,resolve} from "node:path";
import {parseArgs} from "node:util";
import {applyStyle,redraw} from "../styles/transfer.mjs";

const load = p => JSON.parse(readFileSync(p,"utf8"));
const save = (path,obj) => {
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path, JSON.stringify(obj,null,2)+"\n");
};

export function learnStyle(path, seconds=10, start=0) {
  if (!Number.isFinite(start) || start < 0) throw Error("Expected start >= 0");
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60) throw Error("Expected 0 < seconds <= 60");
  const py = fileURLToPath(new URL("../styles/observe.py",import.meta.url));
  const env = fileURLToPath(new URL("../../.venv/bin/python",import.meta.url));
  const result = spawnSync(process.env.HME_PYTHON || (existsSync(env) ? env : "python3"),[py,resolve(path),String(seconds),String(start)],
    {encoding:"utf8",maxBuffer:16*1024*1024});
  if (result.error || result.status) throw Error(
    (result.error?.message || result.stderr.trim().split("\n").at(-1))+
    " (requires Python 3, pip install -r src/styles/requirements.txt)");
  return JSON.parse(result.stdout);
}

export function runStyle([cmd,...args]) {
  try {
    if (cmd === "compose-style") {
      const {positionals:p,values:v}=parseArgs({args,allowPositionals:true,options:{
        style:{type:"string"},out:{type:"string"}}});
      if(p.length!==1||!v.out||[p[0],v.style].some(x=>x&&resolve(x)===resolve(v.out)))
        throw Error("Expected a brief and distinct --out");
      const scene=compose(load(p[0]),v.style?load(v.style):undefined);
      save(v.out,scene);
      console.log(JSON.stringify({scene:v.out,shapes:scene.nodes.length,tracks:scene.timeline.length}));
      return 0;
    }
    const learn = cmd === "learn-style";
    const str = {type:"string"};
    const {positionals:p, values:v} = parseArgs({args,allowPositionals:true,
      options:learn ? {dir:str,seconds:str,start:str} : {out:str,motion:{type:"boolean"},shot:str}});
    if (learn) {
      if (p.length !== 1 || !v.dir) throw Error("Expected input and --dir");
      const study = learnStyle(p[0],v.seconds === undefined ? 10 : Number(v.seconds), Number(v.start ?? 0));
      const scene = redraw(study);
      save(join(v.dir,"style.json"),study.profile);
      save(join(v.dir,"objects.json"),study.objects);
      save(join(v.dir,"frames.json"),study.frames);
      save(join(v.dir,"redraw.scene.json"),scene);
      writeFileSync(join(v.dir,"study.svg"),studyCard(study,scene));
      writeFileSync(join(v.dir,"objects.svg"),objectCard(study));
      console.log(JSON.stringify({dir:v.dir,frames:study.frames.length,shapes:scene.nodes.length,
        shots:study.profile.motion?.shots.length ?? 0,hasMotion:!!study.profile.motion?.progress}));
    } else {
      if (p.length !== 2 || !v.out || p.some(s => resolve(s) === resolve(v.out)))
        throw Error("Expected profile, scene and distinct --out");
      if (v.shot !== undefined && !/^\d+$/.test(v.shot)) throw Error("Expected zero-based --shot");
      save(v.out,applyStyle(load(p[0]),load(p[1]),v));
      console.log(JSON.stringify({scene:v.out,motion:!!v.motion || v.shot !== undefined}));
    }
    return 0;
  } catch (e) {
    console.error(cmd+": "+e.message);
    return 2;
  }
}
