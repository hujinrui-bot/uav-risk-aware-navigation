import {writeFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {gzipSync} from "node:zlib";
import {cfg,report,root,json,dir,checksum} from "./models.mjs";
import {localSelection,localPolicy} from "./local-model.mjs";
import {tours,tour} from "./tours.mjs";
import {homeTour,homeTourSpec} from "./home-tour.mjs";

const out=resolve(report,"tours"),logs=resolve(root,"runs/fpv/tours");
mkdirSync(logs,{recursive:true});
mkdirSync(out,{recursive:true});
const rows=[],archives={};
for(const seed of cfg.seeds){
  const actor=localPolicy(seed);
  for(const job of [...Object.keys(tours),homeTourSpec.id]){
    const m=job==="homes"?homeTour(actor):tour(job,actor);
    while(m.tick()){}
    const {events,history,targets,logs:decisions,...row}=m.summary();
    const key=job+"-"+seed;
    const encoded=gzipSync(JSON.stringify({...row,events,history,targets,logs:decisions.map(({inferenceMs,...d})=>d)}));
    const name=key+".json.gz";
    writeFileSync(resolve(logs,name),encoded);
    if(!row.completed||seed===localSelection().defaultSeed){
      writeFileSync(resolve(out,name),encoded);
      archives[name]=checksum(resolve(out,name));
    }
    rows.push({...row,lastEvent:events.at(-1)});
    console.log(key,row.status,row.elapsed.toFixed(2),row.metres.toFixed(1),row.minFree.toFixed(3),
      row.arrivals,row.changed,row.gateChanges,row.invalid,row.interventions,row.decisions,row.portals);
  }
}
json(resolve(out,"results.json"),rows);
json(resolve(out,"manifest.json"),{archives,source:checksum(resolve(dir,"tours.mjs")),
  homeTour:checksum(resolve(dir,"home-tour.mjs")),
  selection:checksum(resolve(report,"local","selection.json")),results:checksum(resolve(out,"results.json"))});
