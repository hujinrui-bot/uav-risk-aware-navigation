// Binary VecEnv worker. Observations, physics and contacts run in the same
// modules as the browser. No Three.js, page state or recorded runs are read.
import {readSync,writeSync,readFileSync} from "node:fs";
import {random,distance,norm} from "../world.mjs";
import {sampleGoal,scene,valid,atGround} from "./scene.mjs";
import {OBS,createState,step,retarget} from "./dynamics.mjs";
import {inputs,evaluateRequest} from "./subgoal.mjs";
import {district} from "./districts.mjs";
import {policyVelocity} from "./navigator.mjs";
import {crossTraffic,closeApproach} from "./curriculum.mjs";

const count=Number(process.argv[2]),seed=Number(process.argv[3]),noHistory=process.argv[4]==="blind";
const rng=random(seed+83),worlds=new Map(),slots=[];
const input=Buffer.alloc((count*3+2)*4),controls=new Float32Array(input.buffer,input.byteOffset,count*3+2);
const output=Buffer.alloc(count*(OBS+6)*4),res=new Float32Array(output.buffer,output.byteOffset,output.length/4);
const extra=JSON.parse(readFileSync(new URL("./transfer.json",import.meta.url)));
const subgoal=JSON.parse(readFileSync(new URL("./subgoal.json",import.meta.url)));
const local=JSON.parse(readFileSync(new URL("./local.json",import.meta.url)));
let stage=0;
function reset(i){
  const transfer=stage>=5,trained=stage===6,localStage=stage===7;
  const opt=localStage?local:trained?subgoal:extra;
  const kind=localStage?opt.profiles[Math.floor(rng()*opt.profiles.length)]:
    transfer?(rng()<opt.dense_probability?"tower":rng()<.53?"han":trained&&rng()<.47?"tiandi":"plaza"):rng()<.53?"tower":"han";
  const variant=1+Math.floor(rng()*(transfer?opt.variants:56));
  const key=kind+"-"+variant+"-"+stage;
  const level=Math.min(3,stage);
  if(!worlds.has(key))worlds.set(key,localStage?district(kind,opt.map_first+variant-1):
    transfer?scene(kind,opt.map_first+variant-1,3,"field"):scene(kind,1000+variant+stage*100,level));
  let w=worlds.get(key);
  let p=sampleGoal(w,rng,[0,0,0],1,116,0);
  const range=[28,48,66,89,113,102,137,150][stage];
  let g=sampleGoal(w,rng,p,7,range,0);
  const caps=trained||localStage?opt.caps:[5,8,11];
  const cap=stage===0?5:stage===1?5+3*rng():caps[Math.floor(rng()*caps.length)];
  let encounter=false;
  if(localStage&&kind==="tiandi"&&rng()<opt.probability_gate){
    if(!worlds.has(key+"-closed"))worlds.set(key+"-closed",district(kind,opt.map_first+variant-1,true));
    w=worlds.get(key+"-closed");
    p=sampleGoal(w,rng,[0,0,0],1,116,0);
    g=sampleGoal(w,rng,p,7,range,0);
  }else if(localStage&&kind==="lanes"&&rng()<.41){
    const dir=rng()<.5?-1:1;
    p=atGround(w,dir*89,0);
    g=atGround(w,-dir*89,0);
  }else if(!localStage&&stage>=4){
    const pick=rng();
    if(pick<(transfer?.17:.38)){
      const task=crossTraffic(w,rng,cap);
      if(task){({w,p,g}=task);encounter=true}
    }else if(pick<(transfer?.36:.55))g=closeApproach(w,p,rng)||g;
  }
  const s=createState(w,p,g,cap,Math.floor(rng()*1e9),level);
  s.guidance=localStage||trained&&rng()<opt.guided_probability;
  const change=stage>=2&&rng()<(localStage?opt.probability_change:encounter?.07:transfer?opt.change_probability:stage>=3?.56:.23);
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
      const cmd=policyVelocity(s,s.activeGoal,action);
      const initial=distance(s.p,s.activeGoal);
      const cost=evaluateRequest(s,cmd,stage===7);
      step(s,cmd);
      const d=distance(s.p,s.goal),change=s.prevDist-d;
      const smooth=distance(action,s.lastAction);
      const gap=Math.max(0,1.65-s.free);
      reward=1.8*change-.046-.092*gap*gap-.018*smooth*smooth-.018*Math.abs(s.v[1]);
      if(s.guidance)reward+=1.26*(initial-distance(s.p,s.activeGoal)-change)-cost;
      if(stage===7&&s.guidance){
        // Avoid learning to drive into a corner just to reduce global range.
        reward+=.54*(initial-distance(s.p,s.activeGoal)-change);
        reward-=.033*Math.abs(s.p[1]-s.activeGoal[1]);
      }
      if(stage>=5){
        const closing=Math.max(0,Math.min(norm(s.v)/11,1));
        reward-=.17*(1+closing)*Math.max(0,1.35-s.free)**2;
        if(s.status==="collision")reward-=16;
      }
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
    res.set(inputs(s,noHistory),offset);
    res.set([reward,end,returns,ticks,nearest,switched],offset+OBS);
  }
  let sent=0;
  while(sent<output.length)sent+=writeSync(1,output,sent,output.length-sent);
  return true;
}
while(loop()){}
