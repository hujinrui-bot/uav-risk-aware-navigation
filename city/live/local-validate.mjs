import {readFileSync} from "node:fs";
import {district} from "./districts.mjs";
import {challenge,scoreDistrict} from "./district-trials.mjs";
import {loadActor} from "./navigator.mjs";
import cfg from "./local.json" with {type:"json"};
import protocol from "./district-protocol.json" with {type:"json"};

const actor=loadActor(JSON.parse(readFileSync(process.argv[2])));
const groups={};
const fresh=()=>({arrived:0,collision:0,timeout:0,unreachable:0,decisions:0,edits:0,episodes:0});
const row=(bucket,r)=>{
  bucket.episodes++;bucket[r.end]++;bucket.decisions+=r.decisions;bucket.edits+=r.interventions;
};
for(const mode of cfg.validation_modes){
  const total=fresh(),by={};
  for(const id of protocol.profiles){
    const bucket=by[id]=fresh();
    for(const map of cfg.validation_maps){
      const w=district(id,map);
      for(const name of protocol.tasks)for(const cap of protocol.speeds){
        const task=challenge(w,name,cap);
        const {result:r}=scoreDistrict(w,task,mode,actor);
        row(total,r);row(bucket,r);
      }
    }
    bucket.intervention=bucket.edits/bucket.decisions;
  }
  groups[mode]={...total,by,intervention:total.edits/total.decisions,
    score:(total.arrived-.4*total.collision)/total.episodes};
}
const {guided:g,guard:f}=groups;
console.log(JSON.stringify({groups,arrived:g.arrived+f.arrived,collision:g.collision+f.collision,timeout:g.timeout+f.timeout,
  score:.75*g.score+.25*f.score-.42*f.intervention,episodes:g.episodes+f.episodes}));
