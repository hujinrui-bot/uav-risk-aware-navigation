// VecEnv for the housing study. Uses the production dynamics, subgoal and
// preview code. Costs can refer to geometry, but only PPO's command is applied.
import {readSync,writeSync} from "node:fs";
import {random,distance,norm,clamp} from "../world.mjs";
import {sampleGoal,atGround,valid} from "./scene.mjs";
import {district} from "./districts.mjs";
import {courts} from "./courts.mjs";
import {prepareAlley} from "./alleys.mjs";
import {policyVelocity} from "./navigator.mjs";
import {inputs} from "./subgoal.mjs";
import {createState,retarget,step} from "./dynamics.mjs";
import {lookahead,probe,dimensions} from "./ahead.mjs";
import cfg from "./ahead.json" with {type:"json"};

const count=Number(process.argv[2]),seed=Number(process.argv[3]);
const rng=random(seed),worlds=new Map(),slots=[];
const commands=new Float32Array(count*3+2),observations=new Float32Array(count*(dimensions+6));
const input=Buffer.from(commands.buffer),output=Buffer.from(observations.buffer);
function reset(){
  const dense=rng()<(commands[0]>0?.56:.26);
  const id=cfg.start+Math.floor(rng()*cfg.variants),key=id+(dense?"c":"b");
  if(!worlds.has(key))worlds.set(key,dense?courts(id):district("lanes",id));
  const w=worlds.get(key);
  const cap=commands[0]?rng()<.52?11:rng()<.66?8:5:rng()<.52?8:5;
  let start,goal;
  if(rng()<.38){
    const sign=rng()<.5?-1:1;
    start=atGround(w,89*sign,0);goal=atGround(w,-89*sign,0);
  }else{
    start=sampleGoal(w,rng,[0,0,0],1,115,0);
    goal=sampleGoal(w,rng,start,19,167,0);
  }
  const s=createState(w,start,goal,cap,Math.floor(rng()*1e9));
  s.guidance=true;
  s.switchAt=rng()<.52?Math.floor(8+rng()*55):Infinity;
  s.returned=0;s.switched=0;
  s.since=0;s.best=distance(start,goal);
  s.stopAt=(s.best/s.cap*2.15+7)*10;
  return s;
}
function update(s,action){
  const cmd=policyVelocity(s,s.activeGoal,action);
  const {safe,limit,steps}=s.previewOptions;
  const predicted=probe(s,cmd,steps);
  const advance=cmd[0]*s.axes[0]+cmd[2]*s.axes[1];
  const lost=advance<limit*.23||Math.abs(cmd[1])>=2.6;
  const need=clamp(safe-predicted+.06,0,1.4);
  const change=distance(action,s.lastAction),initial=distance(s.p,s.activeGoal);
  const distanceFromAdvice=distance(cmd,s.advice.cmd)/Math.max(3,s.cap);
  const edit=Number(lost||predicted<safe);
  step(s,cmd);
  const progress=initial-distance(s.p,s.activeGoal);
  const gap=clamp(1.16-s.free,0,1.5);
  const d=distance(s.p,s.goal),speed=norm(s.v);
  // Progress is measured against the subgoal in force at the start of
  // the interval; changing the destination never creates a reward jump.
  let reward=1.97*progress-.065-.023*change*change-.036*Math.abs(s.v[1])-.033*Math.abs(s.p[1]-s.activeGoal[1])
    -.45*gap*gap-.54*edit-.91*need-.51*need*need-.28*Number(lost)
    -Math.min(1.62,.58*distanceFromAdvice+.84*distanceFromAdvice*distanceFromAdvice);
  if(speed<.6&&s.ticks>10)reward-=.24;
  s.lastAction=action;s.since++;
  if(d<s.best-.58){s.best=d;s.since=0}
  let end=0;
  if(s.status==="collision"){reward-=35;end=2}
  else if(s.status==="arrived"){reward+=17;end=1}
  else if(s.ticks>s.stopAt||s.since>84){reward-=7;end=3}
  if(!end&&s.ticks===s.switchAt){
    let p=sampleGoal(s.w,rng,s.p,10,128,s.time);
    if(rng()<.44){
      const q=atGround(s.w,s.p[0]-s.v[0]*2.7,s.p[2]-s.v[2]*2.7);
      if(distance(q,s.p)>6&&valid(s.w,q,s.time))p=q;
    }
    if(retarget(s,p[0],p[2])){
      s.switched++;s.best=distance(s.p,s.goal);s.since=0;
      s.switchAt=s.switched<2&&rng()<.36?s.ticks+Math.floor(7+rng()*27):Infinity;
      s.stopAt=s.ticks+(s.best/s.cap*2.15+7)*10;
    }
  }
  s.returned+=reward;
  return [reward,end];
}
function prepare(s){
  if(s.w.fine&&!prepareAlley(s))return false;
  inputs(s,false);
  return s.guidance;
}
function processStep(){
  let i=0;
  while(i<input.length){
    const n=readSync(0,input,i,input.length-i);
    if(!n)return false;
    i+=n;
  }
  if(commands[1]===2)return false;
  for(i=0;i<count;i++){
    const offset=i*(dimensions+6);
    let s=commands[1]?null:slots[i],reward=0,end=0,total=0,length=0,near=0,switched=0;
    if(s){
      [reward,end]=update(s,Array.from(commands.subarray(2+3*i,5+3*i)));
      if(!end&&!prepare(s)){end=3;reward-=7;s.returned-=7}
      if(end){total=s.returned;length=s.ticks;near=s.minFree;switched=s.switched;s=null}
    }
    if(!s){
      for(let j=0;j<32;j++){
        s=reset();
        if(prepare(s))break;
        s=null;
      }
      if(!s)throw Error("Cannot sample a connected pair");
      slots[i]=s;
    }
    observations.set(lookahead(s,s.obs),offset);
    observations.set([reward,end,total,length,near,switched],offset+dimensions);
  }
  let n=0;
  while(n<output.length)n+=writeSync(1,output,n,output.length-n);
  return true;
}
while(processStep()){}
