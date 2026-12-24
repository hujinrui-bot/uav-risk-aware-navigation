// Draw online observations, never random numbers masquerading as sensors.
import {readFileSync} from "node:fs";
import {scene} from "./scene.mjs";
import {session} from "./session.mjs";
import {loadActor} from "./navigator.mjs";
import {aheadActor} from "./ahead.mjs";
import {housingMap,housingTask,housingScore} from "./ahead-trials.mjs";

const net=JSON.parse(readFileSync(process.argv[2]));
const samples=[];
if(process.argv.includes("--ahead")){
  const actor=aheadActor(net);
  for(const layout of ["lanes","courts"])for(const cap of [5,8,11]){
    const w=housingMap(layout,33059);
    const q=housingTask(w,cap===8?"switch":"opposite",cap);
    const {run}=housingScore(w,q,"guard",actor,true);
    for(const d of run.logs)samples.push([[...d.obs,...d.preview],d.action]);
  }
}else{
const actor=loadActor(net);
for(const id of ["tower","han","tiandi","plaza"]){
  for(const cap of [5,8,11]){
    const mode=process.argv.includes("--guided")&&cap>5?"guard":actor.noHistory?"blind":"ppo";
    const r=session(scene(id,31019),mode,actor,cap,819,true,true);
    while(r.s.status==="flying"&&r.s.ticks<107){
      if(r.s.frame===105||r.s.frame===227)r.randomGoal();
      r.tick();
    }
    for(const d of r.logs)samples.push([d.obs,d.action]);
  }
}
}
process.stdout.write(JSON.stringify(samples));
