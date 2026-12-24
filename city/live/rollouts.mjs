// Binary VecEnv worker. Observations, physics and contacts run in the same
// modules as the browser. No Three.js, page state or recorded runs are read.
import {readSync,writeSync} from "node:fs";
import {random,clamp,distance,norm} from "../world.mjs";
import {sampleGoal,scene,valid,atGround} from "./scene.mjs";
import {OBS,createState,step,retarget,observe} from "./dynamics.mjs";
import {policyVelocity} from "./navigator.mjs";
import {crossTraffic,closeApproach} from "./curriculum.mjs";

const count=Number(process.argv[2]),seed=Number(process.argv[3]),noHistory=process.argv[4]==="blind";
const rng=random(seed+83),worlds=new Map(),slots=[];
const input=Buffer.alloc((count*3+2)*4),controls=new Float32Array(input.buffer,input.byteOffset,count*3+2);
const output=Buffer.alloc(count*(OBS+6)*4),res=new Float32Array(output.buffer,output.byteOffset,output.length/4);
let stage=0;
function reset(i){
  const kind=rng()<.53?"tower":"han";
  const variant=1+Math.floor(rng()*56);
  const key=kind+"-"+variant+"-"+stage;
  const level=Math.min(3,stage);
  if(!worlds.has(key))worlds.set(key,scene(kind,1000+variant+stage*100,level));
  let w=worlds.get(key);
  let p=sampleGoal(w,rng,[0,0,0],1,116,0);
  const range=[28,48,66,89,113][stage];
  let g=sampleGoal(w,rng,p,7,range,0);
  const cap=stage===0?5:stage===1?5+3*rng():[5,8,11][Math.floor(rng()*3)];
  let encounter=false;
  if(stage===4){
    const pick=rng();
    if(pick<.38){
      const task=crossTraffic(w,rng,cap);
      if(task){({w,p,g}=task);encounter=true}
    }else if(pick<.55)g=closeApproach(w,p,rng)||g;
  }
  const s=createState(w,p,g,cap,Math.floor(rng()*1e9),level);
  const change=stage>=2&&rng()<(encounter?.07:stage>=3?.56:.23);
  s.switchAt=change?Math.floor(7+rng()*Math.min(45,distance(p,g)/cap*6)):Infinity;
  s.switched=false;
  s.timeout=Math.ceil((distance(p,g)/cap*1.9+5)*10);
  s.total=0;s.since=0;
  s.prevDist=distance(p,g);s.record=s.prevDist;
  slots[i]=s;
  return s;
}
function loop(){
  let pos=0;
  while(pos<input.length){
    const n=readSync(0,input,pos,input.length-pos);
    if(!n)return false;
    pos+=n;
  }
  stage=controls[0];
  const init=controls[1];
  if(init===2)return false;
  for(let i=0;i<count;i++){
    let s=init?reset(i):slots[i];
    const offset=i*(OBS+6);
    let reward=0,end=0,returns=0,ticks=0,nearest=0,switched=0;
    if(!init){
      const idx=i*3+2,action=[controls[idx],controls[idx+1],controls[idx+2]];
      const cmd=policyVelocity(s,s.goal,action);
      step(s,cmd);
      const d=distance(s.p,s.goal),change=s.prevDist-d;
      const smooth=distance(action,s.lastAction);
      const gap=Math.max(0,1.65-s.free);
      reward=1.8*change-.046-.092*gap*gap-.018*smooth*smooth-.018*Math.abs(s.v[1]);
      if(s.ticks>10&&norm(s.v)<.45)reward-=.17;
      s.lastAction=action;
      s.prevDist=d;s.since++;
      if(d<s.record-.45){s.record=d;s.since=0}
      if(s.status==="collision"){reward-=21;end=2}
      else if(s.status==="arrived"){reward+=18;end=1}
      else if(s.ticks>=s.timeout||s.since>56){reward-=8;end=3}
      if(!end&&s.ticks===s.switchAt){
        let next=sampleGoal(s.w,s.rng,s.p,10,68,s.time);
        if(s.rng()<.42){
          const start=atGround(s.w,s.p[0]-s.v[0]*3.5,s.p[2]-s.v[2]*3.5);
          if(valid(s.w,start,s.time)&&distance(start,s.p)>5)next=start;
        }
        if(retarget(s,next[0],next[2])){
          s.record=s.prevDist=distance(s.p,s.goal);
          s.since=0;s.timeout=s.ticks+Math.ceil((s.prevDist/s.cap*1.9+6)*10);
          s.switched=true;
        }
      }
      s.total+=reward;
      if(end){
        returns=s.total;ticks=s.ticks;nearest=s.minFree;switched=Number(s.switched);
        s=reset(i);
      }
    }
    res.set(observe(s,s.goal,noHistory),offset);
    res.set([reward,end,returns,ticks,nearest,switched],offset+OBS);
  }
  let sent=0;
  while(sent<output.length)sent+=writeSync(1,output,sent,output.length-sent);
  return true;
}
while(loop()){}
