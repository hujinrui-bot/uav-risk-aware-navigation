import {scene} from "./scene.mjs";
import {session} from "./session.mjs";
import {makeTask} from "./tasks.mjs";
import {createState,HZ} from "./dynamics.mjs";
import {district} from "./districts.mjs";
import {districtTrial,challenge} from "./district-trials.mjs";

// A new session may explicitly start from a benchmark task instead of the
// exhibition start. No state is overwritten once the first frame has run.
export function trial(config,actor){
  const {profile,id,map,cap,name,mode}=config;
  if(profile==="district"){
    const w=district(id,map);
    const run=districtTrial(w,challenge(w,name,cap),mode,actor);
    run.trial=config;
    return run;
  }
  const w=scene(id,map,3,profile);
  const task=makeTask(w,name,cap);
  if(task.encounter)w.movers[task.encounter.id].phase=task.encounter.phase;
  const {start,points,seed}=task;
  const run=session(w,mode,actor,cap,seed,false,true);
  const {s}=run;
  Object.assign(s,createState(w,start,points[0].p,cap,seed));
  run.trail=[s.p.slice()];
  run.targets=[{time:0,p:s.goal.slice(),number:1,source:"experiment"}];
  run.events=[];
  run.event("独立测试 · "+task.key,{mode,model:run.model(),start,goal:s.goal.slice(),seed,profile});
  const block=w.buildings[0]||w.trees[0];
  if(run.setGoal(block.x,block.z,"rejection-test"))throw Error("无效目标检查失败");
  run.trial=config;
  const tick=run.tick;
  let next=1;
  run.release=()=>{
    if(!run.trial)return;
    run.event("切换至自由任务");
    run.trial=null;
  };
  run.tick=()=>{
    if(s.status!=="flying")return;
    if(run.trial&&points[next]?.frame===s.frame){
      const g=points[next++].p;
      if(!run.setGoal(g[0],g[2],"experiment"))throw Error("实验目标未能生效");
    }
    tick();
    if(run.trial&&s.frame>=points.at(-1).frame+65*HZ&&s.status==="flying"){
      s.status=run.last="timeout";run.failed++;run.event("任务超时");
    }
  };
  return run;
}

export function checkTrial(run,expected){
  const s=run.s;
  const [end,time,free,interventions]=expected;
  return s.status===end&&Math.abs(s.time-time)<.001&&Math.abs(s.minFree-free)<.001&&
    s.interventions===interventions;
}
