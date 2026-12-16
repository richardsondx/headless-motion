// Local coordinates for nested, independently animated vector parts.
import {checked} from "./transfer.mjs";
const stops = colors => colors.map((c,i) => typeof c === "string" ? {at:i/(colors.length-1),color:c} : c);
export const linear = (...colors) => ({type:"linear",angle:180,stops:stops(colors)});
export const radial = (cx,cy,r,...colors) => ({type:"radial",cx,cy,r,stops:stops(colors)});
export const fade = color => ({color,alpha:0,at:1});
export function canvas(id, duration=144, seed=19) {
  const nodes=[], timeline=[];
  const scene={schema:"hme.scene/1.0",meta:{id,width:1920,height:1080,duration,fps:24,seed,register:"dark"},
    palette:{},fonts:[],nodes,timeline,events:[]};
  function rand() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  function brush(parent=null) {
    function add(id,kind,x,y,w,h,fill,extra={},transform={}) {
      nodes.push({id,type:"shape",parent,z:nodes.length,box:{x,y,w,h},props:{kind,fill,...extra},transform});
      return id;
    }
    return {
      group:(id,x,y,scale=1,rotation=0)=>brush(add(id,"rect",x,y,1,1,"none",{},
        {scale,rotation,anchorX:0,anchorY:0})),
      rect:(id,x,y,w,h,c,radius=0,opacity=1)=>add(id,"rect",x,y,w,h,c,{radius},{opacity}),
      oval:(id,x,y,a,b,c,opacity=1)=>add(id,"ellipse",x-a,y-b,2*a,2*b,c,{},{opacity}),
      path:(id,d,fill,opacity=1,width=0,color=fill)=>add(id,"path",0,0,1920,1080,fill,
        {d,...(width?{stroke:{width,color}}:{})},{opacity}),
      line:(id,d,c,width,opacity=1)=>add(id,"path",0,0,1920,1080,"none",{d,stroke:{color:c,width}},{opacity}),
    };
  }
  function track(node,prop,values,ease="easeInOutSine") {
    timeline.push({node,prop:"transform."+prop,keys:values.map((v,i)=>({
      f:Math.round(i*(duration-1)/(values.length-1)),v,...(i?{ease}:{})}))});
  }
  return {...brush(),track,rand,finish:()=>checked(scene)};
}
