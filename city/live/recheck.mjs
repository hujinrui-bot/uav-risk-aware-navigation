// Recompute a single archived task, without rendering, from its seed tuple.
// Example: node city/live/recheck.mjs test han.41009.cross.5 shield 359
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {root,report,chosen,readSelection} from "./models.mjs";
import {checkTrial,trial} from "./trial.mjs";
import {snapshot} from "./session.mjs";

const [split="test",key="han.41009.cross.5",mode="shield",rawSeed="359"]=process.argv.slice(2);
if(!["test","additional"].includes(split))throw Error("Split must be test or additional");
const index=JSON.parse(readFileSync(resolve(report,split,"index.json")));
const seed=mode==="geo"?0:Number(rawSeed);
const expected=index.results[[key,mode,seed].join(".")];
assert.ok(expected,"Unknown experiment tuple");
const [id,map,name,cap]=key.split(".");
const actor=mode==="geo"?null:chosen(readSelection(),mode==="blind"?"blind":"ppo",seed);
const run=trial({id,map:Number(map),cap:Number(cap),name,mode,seed,profile:split==="test"?"benchmark":"field"},actor);
while(run.s.status==="flying")run.tick();
const out=resolve(root,"runs/fpv/recheck");
mkdirSync(out,{recursive:true});
const file=resolve(out,[split,key,mode,seed,"json"].join("."));
writeFileSync(file,JSON.stringify(snapshot(run))+"\n");
assert.ok(checkTrial(run,expected),"Mismatch with archived outcome, see "+file);
console.log("Matched",key,mode,seed,run.s.status,run.s.time.toFixed(3),run.s.minFree.toFixed(3),run.s.interventions,file);
