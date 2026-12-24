import {readFileSync} from "node:fs";
import {scene,sampleGoal} from "./scene.mjs";
import {advance,loadActor} from "./navigator.mjs";
import {createState,retarget} from "./dynamics.mjs";
import {distance,random} from "../world.mjs";

const config=JSON.parse(readFileSync(new URL("./config.json",import.meta.url)));
const actor=loadActor(JSON.parse(readFileSync(process.argv[2])));
const counts={arrived:0,timeout:0,collision:0};
let progress=0,n=0,totalTicks=0,changes=0;
for(const id of ["tower","han"])for(const seed of config.validation_maps) {
  const w=scene(id,seed);
  for(let j=0;j<6;j++){
    const r=random(seed*91+j*319);
    const p=sampleGoal(w,r,[0,0,0],1,115,0);
    const g=sampleGoal(w,r,p,28,96);
    const s=createState(w,p,g,config.speed_caps[j%3],seed+j);
    let d=distance(p,g);
    const change=j>=3;
    while(s.status==="flying"&&s.time<23){
      if(change&&s.frame===141){
        const q=sampleGoal(w,r,s.p,25,75,s.time);
        if(retarget(s,q[0],q[2])){d=distance(s.p,s.goal);changes++}
      }
      advance(s,"ppo",actor);
    }
    counts[s.status==="flying"?"timeout":s.status]++;
    totalTicks+=s.ticks;n++;
    progress+=Math.max(-1,1-distance(s.goal,s.p)/d);
  }
}
console.log(JSON.stringify({...counts,episodes:n,changes,progress:progress/n,
  score:(counts.arrived-counts.collision*.4+.25*progress)/n,meanTicks:totalTicks/n}));
