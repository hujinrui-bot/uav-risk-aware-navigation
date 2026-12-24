// Separately held-out follow-up, never train on the earlier test maps.
import {resolve} from "node:path";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {dir,report,weights,chosen,readSelection,checksum,json} from "./models.mjs";
import {scene} from "./scene.mjs";
import {loadActor} from "./navigator.mjs";
import {cases,makeTask,fly} from "./tasks.mjs";
const guided=process.argv.includes("--subgoal"),study=guided?"subgoal":"dense";
const opt=JSON.parse(readFileSync(resolve(dir,guided?"subgoal.json":"transfer.json")));
const validate=process.argv[2]==="--validate";
const maps=validate?opt.validation:opt.heldout;
const plan=readSelection();
const actors=[];
const selected=[];
if(validate){
  const current=loadActor(JSON.parse(readFileSync(process.argv[3])));
  for(const mode of guided?opt.validation_modes:["ppo"])actors.push(["new",mode,current]);
}else{
  actors.push(["geometry","geo",null]);
  for(const seed of opt.seeds){
    const base=chosen(plan,"ppo",seed);
    const folder=resolve(weights,study,"ppo-"+seed);
    const parentPath=resolve(weights,"dense","ppo-"+seed,"actor.json");
    const parent=guided?loadActor(JSON.parse(readFileSync(parentPath))):base;
    const logs=JSON.parse(readFileSync(resolve(folder,"training.json")));
    const path=resolve(folder,"actor.json");
    const trained=loadActor(JSON.parse(readFileSync(path)));
    if(logs.at(-1).additional_steps!==opt.budget||trained.seed!==seed)throw Error("Unfinished seed "+seed);
    const best=logs.slice(1).sort((a,b)=>b.score-a.score)[0];
    if(trained.steps!==parent.steps+best.additional_steps||guided&&best.source_sha256!==checksum(parentPath))
      throw Error("Model selection error");
    selected.push({seed,steps:trained.steps,sha256:checksum(path),base:parent.steps,validation:best});
    for(const mode of guided?opt.validation_modes:["ppo","guard"]){
      actors.push(["base",mode,base],["new",mode,trained]);
      if(guided)actors.push(["dense",mode,parent]);
    }
  }
}
const rows=[];
for(const [id,profile] of opt.profiles)for(const map of maps){
  const w=scene(id,map,3,profile);
  for(const name of cases)for(const speed of opt.speeds){
    const task=makeTask(w,name,speed);
    for(const [version,mode,actor] of actors)rows.push({version,...fly(w,task,mode,actor)});
  }
  if(!validate)console.log(id,map,rows.length);
}
if(validate){
  const result={arrived:0,collision:0,timeout:0,unreachable:0};
  for(const r of rows)result[r.end]++;
  result.score=(result.arrived-.4*result.collision)/rows.length;
  result.episodes=rows.length;
  if(guided){
    const weights=opt.selection;
    result.score=0;result.groups={};
    for(const mode of opt.validation_modes){
      const group=rows.filter(row=>row.mode===mode);
      const fraction=end=>group.filter(row=>row.end===end).length/group.length;
      const total=key=>group.reduce((sum,r)=>sum+r[key],0);
      const arrival=fraction("arrived"),collision=fraction("collision");
      const intervention=total("interventions")/total("decisions");
      result.groups[mode]={episodes:group.length,arrival,collision,intervention};
      result.score+=weights[mode]*(arrival-weights.collision*collision)-weights.intervention*intervention;
    }
  }
  console.log(JSON.stringify(result));
}else{
  const out=resolve(report,study);
  mkdirSync(out,{recursive:true});
  const fields=Object.keys(rows[0]);
  writeFileSync(resolve(out,"episodes.csv"),[fields.join(","),...rows.map(r=>fields.map(k=>r[k]).join(","))].join("\n")+"\n");
  json(resolve(out,"models.json"),selected);
}
