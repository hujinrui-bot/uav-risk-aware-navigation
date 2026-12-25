import {snapshot} from "./session.mjs";
import {HZ} from "./dynamics.mjs";
import {interventions} from "./interventions.mjs";
import {homeCourts,homeFlight} from "./courts-homes.mjs";
import {alleyRoute} from "./alleys.mjs";
import {atGround,valid,margin} from "./scene.mjs";

export const homeTourSpec={id:"homes",seconds:100,seed:8716,
  anchors:[[1.05,-60,-24],[25.35,60,20],[57.15,-76,34]]};

export function homeTour(actor,seconds=null,mode="guard"){
  const spec=homeTourSpec,frames=Math.round((seconds??spec.seconds)*HZ);
  if(frames<=0||frames>spec.seconds*HZ)throw Error("Invalid residential flight duration");
  const w=homeCourts(81401),run=homeFlight(w,mode,actor,11,true,spec.seed,true),{s}=run;
  const counts={steps:0,collisions:0,minClearance:Infinity};
  const goals=[],entries=[];let from=atGround(w,-89,0);
  for(const [time,x,z] of spec.anchors){
    const candidates=w.passages.filter(p=>!goals.includes(p)).sort((a,b)=>
      Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));
    const goal=candidates.find(p=>{
      const target=atGround(w,p.x,p.z);
      return valid(w,target,null,1.17)&&margin(w,...target,null)>.45&&alleyRoute(w,from,target).length>0;
    });
    if(!goal)throw Error("No reachable house passage near "+[x,z]);
    goals.push(goal);entries.push([Math.round(time*HZ),[goal.x,goal.z]]);
    from=atGround(w,goal.x,goal.z);
  }
  const changes=new Map(entries);
  function tick(){
    if(s.status!=="flying"||s.frame>=frames)return false;
    if(changes.has(s.frame)){
      const p=changes.get(s.frame),ok=run.setGoal(...p,"timed");
      if(ok)run.targets.at(-1).source="timed";
      else run.event("预设目标被拒绝",{attempt:p});
    }
    run.tick();counts.steps++;
    if(s.collision)counts.collisions++;
    counts.minClearance=Math.min(counts.minClearance,s.free);
    return true;
  }
  function summary(){
    const record=snapshot(run),{segments,...stats}=interventions(record.logs);
    return {...record,scene:"homes",job:"homes",layoutType:w.layoutType,
      requestedFrames:frames,completed:s.frame===frames&&run.failed===0,frames:s.frame,
      buildings:w.buildings.length,baseBuildings:w.originalBuildings,addedBuildings:w.addedBuildings,
      passages:w.passages.length,area:w.area,steps:counts.steps,collisions:run.collisions,
      minimumMeasuredClearance:counts.minClearance,bursts:segments.length,
      audit:{...stats,bursts:segments.length}};
  }
  return {run,tick,summary,frames,spec};
}
