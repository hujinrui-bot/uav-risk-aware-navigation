// Predeclared commands for the five new districts, never a set of poses.
// Unscheduled destinations depend on the actual vehicle state at arrival.
import {snapshot} from "./session.mjs";
import {district,districtSession} from "./districts.mjs";
import {monitorDistrict} from "./district-trials.mjs";
import {HZ} from "./dynamics.mjs";
import {interventions} from "./interventions.mjs";
import {denseCourts,denseFlight} from "./courts-plus.mjs";
import {alleyRoute} from "./alleys.mjs";
import {atGround,valid,margin} from "./scene.mjs";

export const tours={
  woodland:{id:"tower",seconds:100,seed:2804,changes:[18.15,43.55,76.25]},
  waterfront:{id:"han",seconds:100,seed:4109,changes:[[6.85,-24,-48],[15.15,68,-49],[30.25,85,2],[62.65,-83,0]]},
  roundabout:{id:"plaza",seconds:100,seed:6912,changes:[[8.15,4,52],[22.35,89,0],[34.65,-89,1],[71.25,6,-55]]},
  diversion:{id:"tiandi",seconds:100,seed:1053,changes:[45.55,67.35,86.85],closure:[3.25,37.65]},
  housing:{id:"lanes",seconds:100,seed:8714,changes:[37.15,68.55,83.25]},
  dense:{id:"dense",seconds:100,seed:8715,anchors:[[8.15,55,-30],[25.35,-55,30],
    [44.65,45,30],[63.15,-36,-30],[82.55,28,26]]},
  long:{id:"tower",seconds:600,seed:1024,changes:[]}
};

export function tour(job,actor,seconds=null,mode="guard"){
  const spec=tours[job];
  if(!spec)throw Error("Unknown district mission "+job);
  const frames=Math.round((seconds??spec.seconds)*HZ);
  if(frames<=0||frames>spec.seconds*HZ)throw Error("Invalid duration");
  const w=spec.id==="dense"?denseCourts(80621):district(spec.id);
  const run=spec.id==="dense"?denseFlight(w,mode,actor,11,true,spec.seed,true):
    districtSession(w,mode,actor,11,spec.seed,true,true),{s}=run;
  const counts=monitorDistrict(w);
  let changes;
  if(spec.id==="dense"){
    const chosen=[],entries=[];let from=atGround(w,-89,0);
    for(const [time,x,z] of spec.anchors){
      const candidates=w.passages.filter(p=>!chosen.includes(p)).sort((a,b)=>
        Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));
      const goal=candidates.find(p=>{
        const target=atGround(w,p.x,p.z);
        return valid(w,target,null,1.17)&&margin(w,...target,null)>.45&&
          alleyRoute(w,from,target).length>0;
      });
      if(!goal)throw Error("No reachable housing passage near "+[x,z]);
      chosen.push(goal);entries.push([Math.round(time*HZ),[goal.x,goal.z]]);
      from=atGround(w,goal.x,goal.z);
    }
    changes=new Map(entries);
  }else changes=new Map(spec.changes.map(change=>Array.isArray(change)?
    [Math.round(change[0]*HZ),change.slice(1)]:[Math.round(change*HZ),null]));
  const gates=new Set((spec.closure||[]).map(t=>Math.round(t*HZ)));
  let closures=0;
  function tick(){
    if(s.status!=="flying"||s.frame>=frames)return false;
    if(changes.has(s.frame)){
      const p=changes.get(s.frame);
      const ok=p?run.setGoal(...p,"timed"):run.randomGoal();
      if(ok)run.targets.at(-1).source="timed";
      else run.event("计划目标被拒绝",{attempt:p});
    }
    if(gates.has(s.frame)){
      const outcome=run.toggleGate();
      if(!outcome.ok)run.event("封路拒绝",{message:outcome.message});
      else closures++;
    }
    run.tick();
    counts.record(s);
    return true;
  }
  function summary(){
    const record=snapshot(run);
    const {segments,...stats}=interventions(record.logs);
    return {...record,scene:job==="dense"?"dense":record.scene,job,layoutType:w.layoutType??"base",
      requestedFrames:frames,completed:s.frame===frames&&run.failed===0,
      frames:s.frame,trees:w.trees.length,buildings:w.buildings.length,movers:w.movers.length,
      study:"local",filter:"original",area:w.area,gateChanges:closures,...counts.summary(),
      audit:{...stats,bursts:segments.length}};
  }
  return {run,tick,summary,frames,spec};
}
