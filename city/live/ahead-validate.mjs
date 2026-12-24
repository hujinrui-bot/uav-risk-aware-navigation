import {readFileSync} from "node:fs";
import cfg from "./ahead.json" with {type:"json"};
import {aheadActor} from "./ahead.mjs";
import {housingMap,housingTask,housingScore,housingTotals} from "./ahead-trials.mjs";

const net=aheadActor(JSON.parse(readFileSync(process.argv[2])));
const modes=["guided","guard"],rows=[];
for(const layout of cfg.layouts)for(const seed of cfg.validation){
  const w=housingMap(layout,seed);
  for(const name of cfg.checks)for(const cap of cfg.caps){
    const q=housingTask(w,name,cap);
    for(const mode of modes)rows.push(housingScore(w,q,mode,net).result);
  }
}
const totals=mode=>housingTotals(rows.filter(r=>r.mode===mode));
const guided=totals("guided"),guard=totals("guard");
const mark=r=>(r.arrived-.75*r.collision)/r.n;
const score=.62*mark(guided)+.38*mark(guard)-.52*guard.editRate+.022*(guard.meanSpeed??0)*guard.arrived/guard.n;
console.log(JSON.stringify({guided,guard,score,by:cfg.layouts.map(scene=>Object.fromEntries(modes.map(mode=>
  [mode,housingTotals(rows.filter(r=>r.mode===mode&&r.scene===scene))])))}));
