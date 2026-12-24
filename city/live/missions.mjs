import {scene} from "./scene.mjs";
import {session,snapshot} from "./session.mjs";
import {HZ} from "./dynamics.mjs";

// Schedule commands, never positions of the aircraft. A newly selected
// destination must be handed to the same ten-Hz actor used on screen.
export const missions={
  tower:{scene:"tower",seconds:96,cap:11,seed:1024,changes:[7.25,32.45,68.65]},
  han:{scene:"han",seconds:96,cap:11,seed:1024,changes:[8.25,28.15,58.35]},
  endurance:{scene:"tower",seconds:600,cap:11,seed:2026,changes:[24.15,119.25,311.45,498.65]},
  plaza:{scene:"plaza",seconds:96,cap:11,seed:1024,changes:[7.25,38.15,59.55]},
  tiandi:{scene:"tiandi",seconds:96,cap:11,seed:1024,changes:[8.25,36.35,73.65]}
};

export function liveMission(job,actor,seconds=null){
  const spec=missions[job];
  if(!spec)throw Error("Unknown trial "+job);
  const frames=Math.round((seconds??spec.seconds)*HZ);
  if(frames<=0||frames>spec.seconds*HZ)throw Error("Invalid duration");
  const w=scene(spec.scene),run=session(w,"guard",actor,spec.cap,spec.seed,true,true);
  const {s}=run;
  const changes=new Set(spec.changes.map(t=>Math.round(t*HZ)));
  function tick(){
    if(s.status!=="flying"||s.frame>=frames)return false;
    if(changes.has(s.frame)){
      if(!run.randomGoal())throw Error("Retarget rejected");
      run.targets.at(-1).source="timed";
    }
    run.tick();
    return true;
  }
  function summary(){
    const record=snapshot(run);
    return {job,requestedFrames:frames,completed:s.frame===frames&&run.failed===0,
      frames:s.frame,trees:w.trees.length,buildings:w.buildings.length,movers:w.movers.length,...record};
  }
  return {run,tick,summary,frames,spec};
}
