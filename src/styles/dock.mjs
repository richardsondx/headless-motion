// An original sunset staged as nested vector parts. Paws and pole share a grip.
import {canvas,linear,radial,fade} from "./paint.mjs";
const ink="#211d48", cream="#fff1bb";
function cat(stage,id,x,y,size,kitten) {
  const b=stage.group(id,x,y,size);
  const coat=kitten?"#ffb141":"#ff8238", shadow=kitten?"#ee7134":"#d74634";
  const tail="M-50 -45 C-140 -3 -164 -60 -206 -54 Q-245 -48 -237 -90";
  b.line(id+"-tail-edge",tail,ink,47);
  b.line(id+"-tail",tail,coat,35);
  b.oval(id+"-tail-tip",-237,-90,20,20,cream);
  b.line(id+"-tail-band","M-192 -52 L-205 -54",shadow,36);
  b.path(id+"-body","M-66 -208 Q-129 -113 -104 -44 Q-87 1 19 -7 Q105 -12 84 -94 L55 -194Z",coat,1,8,ink);
  b.path(id+"-haunch","M-69 -188 Q-118 -103 -99 -49 Q-79 -12 -12 -14 Q-74 -81 -28 -179Z",shadow);
  b.oval(id+"-bib",40,-104,40,75,cream);
  b.oval(id+"-leg",-43,-49,63,48,ink);
  b.oval(id+"-thigh",-44,-51,57,42,coat);
  for(const k of [0,1]){
    const xx=8+k*66;
    b.oval(id+"-ankle"+k,xx,-20,37,23,ink);
    b.oval(id+"-foot"+k,xx,-20,30,17,cream);
    b.line(id+"-toe"+k,`M${xx+10} -5 v-10`,shadow,3);
  }
  const h=b.group(id+"-head",0,-225);
  const face="M-125 -70 Q-146 -181 -120 -179 L-52 -134 Q-2 -150 54 -133 L113 -176 Q132 -183 121 -65 C155 30 94 65 8 66 Q-153 74 -125 -70Z";
  h.path(id+"-face",face,coat,1,9,ink);
  h.path(id+"-ears","M-112 -98 L-118 -156 L-74 -124Z M77 -125 L108 -154 L108 -96Z","#ae3c47");
  h.path(id+"-stripes","M-52 -129 Q-31 -64 -24 -135 L-8 -137 Q11 -45 21 -136 L40 -133 Q47 -81 61 -122 Q6 -146 -52 -129Z",shadow);
  h.path(id+"-cheek","M-121 -62 L-76 -47 L-124 -35 L-124 -14 L-87 -5 L-116 7 Q-130 -20 -121 -62Z",shadow);
  h.path(id+"-muzzle","M-48 30 Q-36 -12 6 -12 Q34 -46 60 -15 Q111 -17 113 20 Q98 57 26 61 Q-19 62 -48 30Z",cream);
  for(const [i,u] of [-15,84].entries()){
    if(kitten) h.line(id+"-eye"+i,`M${u-12} -39 q12 -18 24 0`,ink,7);
    else {
      h.oval(id+"-eye"+i,u,-44,10,16,ink);
      h.oval(id+"-gleam"+i,u+3,-50,3.5,5,"#ffffff");
    }
    h.oval(id+"-blush"+i,u,-15,15,7,"#eb5453",.68);
  }
  h.path(id+"-nose","M22 -19 Q36 -24 50 -19 Q48 -9 36 -7 Q25 -9 22 -19",ink);
  h.line(id+"-smile","M36 -9 v8 Q24 15 12 2 M36 -1 Q50 15 61 1",ink,4);
  h.line(id+"-whiskers","M-31 -11 l-63 -12 M-31 1 l-60 9 M99 -12 l47 -11 M99 1 l49 7",ink,3);
  stage.track(id+"-head","rotation",kitten?[2,-6,4,2]:[-3,1,-3]);
  const scarf=kitten?"#fd4e59":"#14c8bb";
  b.path(id+"-scarf","M-84 -176 Q3 -142 83 -173 L77 -141 Q-13 -110 -92 -144Z",scarf,1,7,ink);
  b.path(id+"-knot","M-76 -150 q-62 -20 -102 21 l43 1 -10 24 q56 -3 69 -46Z",scarf,1,6,ink);
  const arm="M-40 -108 Q-2 -50 67 -93";
  b.line(id+"-arm-line",arm,ink,49);
  b.line(id+"-arm",arm,coat,36);
  b.oval(id+"-shoulder",-40,-108,19,21,coat);
  if(kitten) {
    b.line("rod","M44 -85 Q492 -265 871 -351",ink,13);
    b.line("fishing-line","M871 -351 L871 90",cream,3);
  }
  b.oval(id+"-cuff",68,-93,31,28,ink);
  b.oval(id+"-paw",68,-93,24,21,cream);
  b.line(id+"-digits","M78 -110 v10 m-11 -13 v11",shadow,3);
}

export function dock() {
  const s=canvas("evening-at-the-pier");
  const {rect,oval,path,line,track,rand}=s;
  rect("sky",0,0,1920,646,linear("#222465","#81488e","#f27167","#ffb64d"));
  oval("glow",1320,497,660,660,radial(.5,.5,.5,"#ffdf75",fade("#ff9e4e")));
  for(let i=0;i<50;i++) oval("star"+i,rand()*1920,rand()*223,2,2,cream,rand()*.8);
  for(const [i,x,y,k] of [[0,170,233,1],[1,869,315,.7],[2,1580,146,.6],[3,600,112,.47]]) {
    const g=s.group("cloud"+i,x,y,k);
    g.path("wisp"+i,"M-90 0 Q-58 -18 6 -16 Q51 -80 107 -39 Q143 -109 212 -35 Q295 -27 309 -9 L404 0Z","#ffceba",.35);
    g.rect("streak"+i,10,14,201,5,"#ffd4ad",3,.5);
    track("cloud"+i,"x",[0,38+i*5],"linear");
  }
  oval("sun",1320,490,130,130,"#fff9b5");
  path("mountains","M0 410 L198 339 384 477 571 406 798 530 1042 454 1193 533 1440 535 1705 364 1920 447 V640 H0Z","#a44c73");
  path("slopes","M0 491 L195 402 368 521 661 459 984 558 1132 523 1392 588 1740 450 1920 508 V640 H0Z","#643769");
  path("cape","M0 506 Q292 485 610 595 L794 623 H0Z M1920 466 Q1757 510 1522 596 L1455 626 H1920Z","#342958");
  for(let i=0;i<76;i++){
    const x=i%2?rand()*432:1920-rand()*365,y=i%2?525+x*.19:490+(1920-x)*.36;
    const k=rand()*1.1+.23;
    s.group("fir"+i,x,y,k).path("needles"+i,"M0 -94 L-17 -45 H-9 L-24 -14 H-15 L-30 15 H30 L15 -14 H24 L9 -45 H17Z","#342958");
  }
  rect("water",0,609,1920,471,linear("#ff9a66","#86427a","#283c77","#101d45"));
  for(let i=0;i<95;i++){
    const t=rand(),sun=i%2;
    const x=sun?1320+(rand()-.5)*(220+t*382):rand()*1920;
    const w=rand()*138+14;
    rect("wake"+i,x-w/2,610+t*460,w,2+rand()*8,sun?"#ffe289":"#ffa095",5,.17+rand()*.55);
    if(sun)track("wake"+i,"x",[0,16*Math.sin(i),0]);
  }
  const ship=s.group("boat",272,637);
  ship.path("sails","M-63 -14 L-3 -113 V-14Z M6 -83 L53 -14 H6Z",cream);
  ship.path("keel","M-81 -7 H72 L49 13 H-51Z",ink);
  track("boat","x",[0,86],"linear");
  for(const x of [987,1060,1121])line("gull"+x,`M${x} ${235+x%56} q21 -4 30 12 q9 -21 32 -24`,ink,6);
  for(let i=0;i<7;i++){
    const y=770+i*40+i*i*4,w=i*55;
    path("plank"+i,`M${205-w} ${y} h${1210+2*w} l54 ${39+i*8} H${153-w}Z`,i%2?"#733849":"#914451",1,7,ink);
    line("rim"+i,`M${210-w} ${y+5} h${1200+2*w}`,"#e78261",5);
    for(let j=0;j<7;j++)rect("grain"+i+"-"+j,232-w+rand()*(1000+w*2),y+14+rand()*17,30+rand()*130,4,"#592f47",2,.7);
  }
  for(const x of [243,1374,42,1586]){
    const y=x===243||x===1374?698:889;
    rect("post"+x,x-41,y,82,162,"#432343",9);
    rect("light"+x,x-24,y,25,159,"#793a4a",6);
    oval("cap"+x,x,y,42,14,"#ec9766");
    oval("ring"+x,x,y,29,9,"#984351");
    for(let i=0;i<3;i++)rect("rope"+x+"-"+i,x-46,y+22+i*11,92,10,"#edb077",5);
  }
  oval("cast",787,828,479,44,ink,.53);
  cat(s,"milo",630,822,1.27,false);
  cat(s,"minnow",1040,822,.79,true);
  for(let i=1;i<4;i++)oval("ripple"+i,1728,892,36*i,6*i,"#ffc37f",.18);
  oval("float",1728,891,14,14,"#ff3d45");
  rect("band",1714,886,28,6,cream,3);
  for(const id of ["float","band"])track(id,"y",[0,5,0,5,0]);
  path("pail","M775 821 h105 l-14 91 h-77Z","#0c899a",1,7,ink);
  line("handle","M782 835 q43 -118 92 0",ink,6);
  rect("lip",769,811,117,17,"#43dfce",7);
  return s.finish();
}
