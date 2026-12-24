import {writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {gzipSync} from "node:zlib";
import {missions,liveMission} from "./missions.mjs";
import {cfg,chosen,readSelection,report,json,root,trained} from "./models.mjs";

const dev=process.argv.includes("--dev");
const dir=resolve(dev?resolve(root,"runs/live"):report,"missions");
mkdirSync(dir,{recursive:true});
const plan=dev?null:readSelection();
const table=[];
for(const seed of cfg.seeds){
  const actor=dev?trained("base","ppo",seed).actor:chosen(plan,"ppo",seed);
  for(const job of Object.keys(missions)){
    const flight=liveMission(job,actor);
    while(flight.tick()){}
    const {events,history,logs,targets,...row}=flight.summary();
    const signature=job+"-"+seed;
    const folder=resolve(root,"runs/fpv/continuous");
    mkdirSync(folder,{recursive:true});
    const fields={events,history,logs:logs.map(({inferenceMs,...d})=>d),targets};
    const buf=gzipSync(JSON.stringify({...row,...fields}));
    writeFileSync(resolve(folder,signature+".json.gz"),buf);
    if(!dev&&(seed===plan.default.seed||!row.completed))writeFileSync(resolve(dir,signature+".json.gz"),buf);
    table.push({...row,lastEvent:events.at(-1)});
    console.log(signature,row.status,row.elapsed.toFixed(2),row.metres.toFixed(1),
      row.arrivals,row.interventions,row.minFree.toFixed(3));
    json(resolve(dir,"results.json"),table);
  }
}
