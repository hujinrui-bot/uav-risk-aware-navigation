// Draw online observations, never random numbers masquerading as sensors.
import {readFileSync} from "node:fs";
import {scene} from "./scene.mjs";
import {session} from "./session.mjs";
import {loadActor} from "./navigator.mjs";

const actor=loadActor(JSON.parse(readFileSync(process.argv[2])));
const samples=[];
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
process.stdout.write(JSON.stringify(samples));
