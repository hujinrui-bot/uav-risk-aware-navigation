import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve,dirname} from "node:path";
import {createHash} from "node:crypto";
import {loadActor} from "./navigator.mjs";
import {cases,makeTask,fly} from "./tasks.mjs";
import {scene} from "./scene.mjs";

export const dir=dirname(fileURLToPath(import.meta.url));
export const root=resolve(dir,"../..");
export const cfg=JSON.parse(readFileSync(resolve(dir,"config.json")));
export const weights=resolve(root,"models/live",cfg.version);
export const report=resolve(root,"reports/fpv");
export const planFile=resolve(weights,"selection.json");
export const json=(name,value)=>writeFileSync(name,JSON.stringify(value,null,2)+"\n");
export const checksum=path=>createHash("sha256").update(readFileSync(path)).digest("hex");
export const readSelection=()=>JSON.parse(readFileSync(planFile));

export function trained(phase,family,seed) {
  const subdir=(phase==="encounter"?"encounter/":"")+family+"-"+seed;
  const path=resolve(weights,subdir);
  const actor=loadActor(JSON.parse(readFileSync(resolve(path,"actor.json"))));
  const history=JSON.parse(readFileSync(resolve(path,"training.json")));
  const cutoff=cfg.train.budget+(phase==="encounter"?cfg.encounter.extra_steps:0);
  if(history.at(-1).steps!==cutoff)throw Error("Incomplete training: "+subdir);
  const best=history.filter(row=>row.steps).sort((a,b)=>b.validation.score-a.validation.score)[0];
  if(actor.seed!==seed||actor.steps!==best.steps||actor.noHistory!==(family==="blind"))throw Error("Checkpoint mismatch: "+subdir);
  return {actor,meta:{phase,family,seed,subdir,steps:actor.steps,validation:best.validation,
    actorSha256:checksum(resolve(path,"actor.json")),policySha256:checksum(resolve(path,"policy.zip"))}};
}

export function chosen(plan,family,seed) {
  const found=plan.selected.find(x=>x.family===family&&x.seed===seed);
  const {actor,meta}=trained(found.phase,family,seed);
  if(meta.actorSha256!==found.actorSha256)throw Error("Actor changed. Reselect on validation maps.");
  return actor;
}

function select(){
  const candidates=[],selected=[];
  for(const family of ["ppo","blind"])for(const seed of cfg.seeds) {
    const variants=[];
    for(const phase of ["base","encounter"]){
      const {actor,meta}=trained(phase,family,seed);
      const stats={episodes:0,arrived:0,collision:0,timeout:0,unreachable:0};
      for(const id of ["tower","han"])for(const map of cfg.validation_maps){
        const w=scene(id,map);
        for(const name of cases)for(const cap of cfg.speed_caps){
          const result=fly(w,makeTask(w,name,cap),"ppo",actor);
          stats.episodes++;stats[result.end]++;
        }
      }
      // Fixed selection score: combined validation arrivals minus 0.4 per
      // collision. Favour the cheaper checkpoint on ties, never the test set.
      const rank=stats.arrived+meta.validation.arrived-.4*(stats.collision+meta.validation.collision);
      const result={...meta,challenge:stats,rank};
      variants.push(result);candidates.push(result);
      console.log(family,seed,phase,actor.steps,stats.arrived,stats.collision,stats.timeout,rank);
    }
    variants.sort((a,b)=>b.rank-a.rank||a.steps-b.steps);
    selected.push(variants[0]);
  }
  const winner=selected.filter(x=>x.family==="ppo").sort((a,b)=>b.rank-a.rank||a.steps-b.steps)[0];
  const blind=selected.find(x=>x.family==="blind"&&x.seed===winner.seed);
  const plan={version:cfg.version,validationMaps:cfg.validation_maps,default:winner,blind,selected,candidates};
  mkdirSync(report,{recursive:true});
  json(planFile,plan);
  console.log("Selected",winner.subdir,winner.steps);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))select();
