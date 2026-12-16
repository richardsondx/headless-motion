// A grammar for radial organisms. A brief supplies anatomy and staging.
// A study supplies material, multiplicity, detail scale and performance.
import {canvas,linear,radial,fade} from "./paint.mjs";
import {dock} from "./dock.mjs";

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
function blend(a,b,t){
  return "#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t)
    .toString(16).padStart(2,"0")).join("");
}
function sample(curve,t) {
  if(!curve) return t;
  const x=t*(curve.length-1), i=Math.floor(x);
  return curve[i]+(x-i)*((curve[i+1]??curve[i])-curve[i]);
}

export function interpret(profile, shot=0) {
  if(profile?.schema!=="hme.style/1" || !profile.palette?.length ||
     profile.palette.some(c=>!/^#[0-9a-f]{6}$/i.test(c.hex))) throw Error("Expected a measured hme.style/1 profile");
  const role=profile.roles?.[shot];
  const motion=profile.motion?.shots?.[shot];
  if(!role && !motion && shot!==0) throw Error("Shot out of range");
  const colors=profile.palette.map(c=>c.hex);
  const bg=colors[0], light=colors[Math.min(4,colors.length-1)];
  const event=role?.separation;
  const before=clamp(role?.before||3,1,6);
  const after=event?clamp(role.after,before,12):before;
  const fallback={repeats:5,unitRatio:.16};
  return {bg,light,body:role?.body??colors[1]??bg,accent:role?.accent??colors.at(-1),
    before,after,scale:event?.sizeRatio??1,aspect:clamp(role?.aspect??1,.75,1.3),
    initial:role?.initial??fallback,final:event?role.final:role?.initial??fallback,
    split:event?.progress,clock:motion?.progress};
}

function habitat(s,p,foreground) {
  const {bg,light,body,accent}=p;
  const {rect,oval,path,rand,track}=s;
  const dark=blend(bg,"#010522",.56);
  if(!foreground){
    rect("sea",0,0,1920,1080,radial(.49,.42,.6,light,bg));
    for(let i=0;i<9;i++){
      const x=rand()*2300;
      path("ray"+i,`M${x} 0 l${rand()*130+30} 0 l-545 965 h-293Z`,accent,.028);
    }
    for(let i=0;i<100;i++){
      const x=rand()*1920,y=rand()*1050,r=1+rand()*4;
      oval("dust"+i,x,y,r,r,accent,.1+rand()*.45);
      if(i%4===0) track("dust"+i,"y",[0,-80-r*34],"linear");
    }
    for (let i=0;i<21;i++){
      const x=115+(i%4)*523+rand()*90, y=248+rand()*880, r=5+rand()*13;
      const bubble=s.group("bubble"+i,x,y);
      bubble.oval("bubble-wall"+i,0,0,r,r,accent,.17);
      bubble.oval("bubble-flare"+i,-r*.34,-r*.44,r*.27,r*.19,accent,.75);
      track("bubble"+i,"y",[0,-120-120*rand()],"linear");
      track("bubble"+i,"x",[0,12,0,12,0]);
    }
    for(let i=0;i<4;i++){
      const school=s.group("shoal"+i,240+i*489,144+(i%2)*475,.65+i*.11);
      for(let j=0;j<7;j++){
        const fish=school.group("fish"+i+"-"+j,rand()*400,rand()*145,.5+rand()*.65,-12);
        fish.path("fin"+i+"-"+j,"M-20 -12 L-6 -3 Q9 -17 32 0 Q11 14 -6 3 L-20 12Z",dark,.46);
      }
      track("shoal"+i,"x",[0,110],"linear");
    }
    path("ridge","M0 631 Q214 728 326 807 T983 902 Q1480 755 1750 768 L1920 600 V1080 H0Z",bg,.58);
    return;
  }
  for(let i=0;i<48;i++){
    const x=rand()*1920,h=60+rand()*270*(.42+Math.abs(x-960)/880);
    const g=s.group("fan"+i,x,1080,h/260,rand()*46-23);
    const c=i%3?blend(bg,light,.3):blend(bg,accent,.58);
    g.line("stem"+i,"M0 0 Q14 -96 0 -245",c,9);
    for(let j=0;j<5;j++){
      const y=-40-j*42, side=j%2?1:-1;
      g.path("leaf"+i+"-"+j,`M5 ${y} q${side*60} -23 ${side*64} -82 q${-side*61} 26 ${-side*64} 82Z`,c);
    }
    g.oval("bud"+i,0,-244,11,21,i%5?c:body);
  }
  path("reef","M0 728 Q150 731 219 930 Q445 887 608 1032 Q748 1016 936 1080 H0Z M1920 727 Q1700 805 1714 944 Q1431 889 1269 1080 H1920Z",dark);
  for(let i=0;i<16;i++){
    const side=i%2, x=side?1920-rand()*366:rand()*366;
    const y=887+Math.min(x,1920-x)*.51+rand()*64;
    const coral=s.group("coral"+i,x,y,.38+rand()*.95,rand()*36-18);
    const paint=blend(bg,i%3?body:accent,rand()*.66+.18);
    coral.path("branch"+i,"M-12 0 Q-8 -25 -25 -34 Q-60 -43 -45 -95 Q-37 -43 -7 -57 L0 -116 Q4 -37 43 -125 Q55 -67 17 -46 L11 0Z",paint);
    for(const [j,u,v] of [[0,0,-116],[1,-45,-95],[2,43,-125]])
      coral.oval("tip"+i+"-"+j,u,v,10,14,paint);
  }
  path("bank","M0 861 Q227 1001 483 1080 H0Z M1920 861 Q1693 1001 1437 1080 H1920Z",dark);
}

function organism(s,id,design,unit,p,anatomy){
  const {body,accent,bg}=p;
  const pale=blend(body,"#fff5eb",.48), shade=blend(bg,body,.54);
  const g=s.group(id,0,0);
  const count=clamp(Math.round(design.repeats),3,20);
  const radius=clamp(design.unitRatio*104,9,27);
  g.oval(id+"-aura",0,15,305,305,radial(.5,.5,.5,body,fade(body)),.34);
  for(let j=0;j<anatomy.streamers;j++) {
    const f=j/(anatomy.streamers-1)-.5;
    const k=id+"-ribbon"+j;
    const strand=g.group(k,f*211,17,1,f*-14);
    const d=100+unit*(1-Math.abs(f))*117;
    strand.path(k+"-silk",`M-13 -7 C-58 ${d*.36} 37 ${d*.48} -5 ${d}
      C74 ${d*.52} -21 ${d*.42} 14 -7Z`,j%2?accent:body,.87);
    s.track(k,"rotation",Array.from({length:9},(_,i)=>-f*20+11*Math.sin(i*1.6+j*.86)));
  }
  const bell=g.group(id+"-bell",0,0);
  bell.oval(id+"-lining",0,31,144,43,shade);
  bell.path(id+"-cap","M-152 35 C-150 -165 144 -190 152 35 Q149 63 121 47 Q7 -1 -119 47 Q-151 62 -152 35Z",
    radial(.32,.25,.78,pale,body,shade));
  bell.path(id+"-crescent","M-132 0 Q-96 -136 53 -107 Q-73 -105 -132 0Z",pale);
  bell.path(id+"-rim","M-150 24 Q-25 -25 150 24 Q146 64 121 47 Q7 -1 -119 47 Q-150 59 -150 24Z",body);
  for(let j=0;j<count;j++){
    const t=(j+.5)/count, x=(t-.5)*284;
    const y=16+24*(x/142)**2, r=Math.min(radius,132/count);
    bell.oval(id+"-bead"+j,x,y,r,r,accent);
    bell.oval(id+"-spec"+j,x-r*.3,y-r*.38,r*.39,r*.31,blend(accent,"#ffffff",.6));
    if(j%2===0) bell.oval(id+"-freckle"+j,x*.77,y-56,r*.48,r*.48,pale,.78);
  }
  bell.path(id+"-glint","M-89 -58 Q-59 -97 -9 -95 Q-48 -78 -60 -59 Q-80 -38 -89 -58Z","#ffffff",.52);
  const beats=Array.from({length:13},(_,j)=>Math.cos(j*Math.PI/2+unit*4));
  s.track(id+"-bell","scaleX",beats.map(v=>p.aspect*(1+v*.066)));
  s.track(id+"-bell","scaleY",beats.map(v=>1-v*.091));
}

// Split a flotilla into parent/daughter groups without taking coordinates from the film.
export function compose(brief,profile){
  if(brief.scene==="dock") return dock();
  if(brief.scene!=="reef") throw Error("Expected a dock or reef brief");
  const {seed=42,streamers=7,frames=120,shot=0}=brief;
  if(![seed,streamers,frames,shot].every(Number.isSafeInteger)||frames<24||frames>600||
     streamers<2||streamers>14||shot<0) throw Error("Invalid seed, shot, streamers (2–14) or frames (24–600)");
  const p=interpret(profile,shot);
  const s=canvas("midnight-bloom",frames,seed);
  habitat(s,p,false);
  const time=Array.from({length:frames},(_,i)=>i/(frames-1));
  const split=time.map(t=>sample(p.split??[0,0],t));
  const clock=time.map(t=>sample(p.clock,t));
  for(let i=0;i<p.after;i++){
    const index=i%p.before, child=i>=p.before;
    const count=1+Math.floor((p.after-index-1)/p.before);
    const lane=(Math.floor(i/p.before)+.5)/count-.5;
    const span=1570/p.before, x=175+span*(index+.5);
    const size=Math.min(1.48,span/345)*(index%2?1:.78);
    const y=index%2?451:591;
    const key="swimmer"+i, group=s.group(key,x,y);
    const unit=.76+.23*Math.sin(i*3+1);
    // Separate parts inherit the smaller measured construction at the transition.
    for(const phase of child || !p.split?["final"]:["initial","final"]){
      const root=key+"-"+phase;
      const part=group.group(root,0,0);
      organism({...s,group:part.group},root+"-animal",p[phase],unit,p,{streamers});
      if(p.split) s.track(root,"opacity",split.map(v=>phase==="initial"?1-v:v),"linear");
    }
    s.track(key,"x",time.map((t,j)=>lane*span*.93*split[j]+(clock[j]-.5)*64),"linear");
    s.track(key,"y",time.map((t,j)=>90-218*clock[j]+(child?1:-1)*split[j]*(84+index*23)
      +19*Math.sin(6*Math.PI*t+unit*4)),"linear");
    s.track(key,"scale",split.map(v=>size*(1+(p.scale-1)*v)),"linear");
    s.track(key,"rotation",time.map((t,j)=>9*Math.sin(t*6+i)+lane*split[j]*49),"linear");
  }
  habitat(s,p,true);
  return s.finish();
}
