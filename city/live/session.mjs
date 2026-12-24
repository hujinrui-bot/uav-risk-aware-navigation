import {scene,atGround,valid,sampleGoal,ground} from "./scene.mjs";
import {createState,retarget,DT} from "./dynamics.mjs";
import {advance} from "./navigator.mjs";
import {random,norm,distance} from "../world.mjs";

export function session(w,mode,actor,cap=11,seed=1024,continuous=true,log=true) {
  const rng=random(seed);
  const sign=w.kind==="forest"?1:-1,z=w.roads[0]?.z||0;
  let start=atGround(w,sign*89,z),goal=atGround(w,-sign*89,z);
  if(!valid(w,start,0))start=sampleGoal(w,rng,start,2,25,0);
  if(!valid(w,goal))goal=sampleGoal(w,rng,goal,2,26);
  const s=createState(w,start,goal,cap,seed);
  const run={s,mode,actor,continuous,seed,rng,arrivals:0,replaced:0,failed:0,collisions:0,invalid:0,
    trail:[s.p.slice()],events:[],logs:[],targets:[],last:"flying",reason:null};
  run.model=()=>run.mode!=="geo"&&run.actor?{version:run.actor.version,seed:run.actor.seed,
    steps:run.actor.steps,noHistory:run.actor.noHistory}:null;
  run.event=(label,extra={})=>run.events.push({time:s.time,label,...extra});
  run.targets.push({time:0,p:goal,number:1});
  run.event("任务开始",{goal,start,seed,mode,cap,model:run.model()});
  run.select=(mode,actor)=>{
    if(mode!=="geo"&&!actor)throw Error("未载入策略");
    run.mode=mode;run.actor=actor;
    s.path=null;s.pathId=null;
    run.event("控制器切换",{mode,model:run.model()});
  };
  run.setGoal=(x,z,source="click")=>{
    const previous=s.status;
    const old=s.goal.slice();
    if(!retarget(s,x,z)){
      run.invalid++;
      run.event("目标无效",{x,z,source});
      return false;
    }
    if(previous==="flying"&&s.frame)run.replaced++;
    run.last="flying";
    run.targets.push({time:s.time,p:s.goal.slice(),number:s.goalId,source});
    run.event("目标更新 · "+s.goalId,{p:s.p.slice(),v:s.v.slice(),target:s.goal.slice(),old,source});
    return true;
  };
  run.randomGoal=()=>{
    let p;
    for(let i=0;i<100;i++){
      p=sampleGoal(w,rng,s.p,75,240,s.time);
      if(distance(s.goal,p)>20)break;
    }
    return run.setGoal(p[0],p[2],"random");
  };
  const record=(d,state)=>{
    if(log)run.logs.push({...d,model:run.model(),x:state.p.slice(),v:state.v.slice(),obs:Array.from(state.obs),
      clearance:state.free,goalPosition:state.goal.slice()});
    if(d.reason&&run.reason!==d.reason)run.event(d.reason==="clearance"?"安全干预 · 净空":"安全干预 · 进展",{from:d.raw,to:d.cmd});
    run.reason=d.reason;
  };
  run.tick=()=>{
    if(s.status!=="flying")return;
    advance(s,run.mode,run.actor,record);
    if(s.frame%6===0)run.trail.push(s.p.slice());
    if(s.time-s.lastGoalChange>65&&s.status==="flying")s.status="timeout";
    if(s.status==="flying")return;
    run.last=s.status;
    const err=distance(s.p,s.goal);
    if(s.status==="arrived"){
      run.arrivals++;run.event("到达 · "+s.goalId+"  误差 "+err.toFixed(2)+" m",{err,p:s.p.slice()});
      if(run.continuous)run.randomGoal();
    }else{
      run.failed++;
      if(s.status==="collision")run.collisions++;
      run.event(({collision:"碰撞",timeout:"任务超时",unreachable:"无法规划"})[s.status],{err,hit:s.collision});
    }
  };
  return run;
}
export function snapshot(r) {
  const {s}=r;
  return {schema:"risknav-live-4",scene:s.w.id,profile:s.w.profile,sceneSeed:s.w.seed,taskSeed:r.seed,mode:r.mode,
    model:r.model(),controlHz:10,physicsHz:60,
    status:s.status,elapsed:s.time,cap:s.cap,metres:s.distance,meanSpeed:s.distance/Math.max(DT,s.time),
    peak:s.peak,minFree:s.minFree,collisions:r.collisions,interventions:s.interventions,
    decisions:s.ticks,arrivals:r.arrivals,failed:r.failed,changed:r.replaced,invalid:r.invalid,
    events:r.events,targets:r.targets,history:r.trail,logs:r.logs};
}
