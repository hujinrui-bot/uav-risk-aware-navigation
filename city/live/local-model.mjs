import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {weights,checksum,report} from "./models.mjs";
import {specialist} from "./specialist.mjs";
export function localSelection(){
  return JSON.parse(readFileSync(resolve(report,"local","selection.json")));
}
export function localNetwork(seed){
  const selection=localSelection();
  const target=selection.selected.find(s=>s.seed===(seed??selection.defaultSeed));
  if(!target)throw Error("Missing local actor");
  const file=resolve(weights,"local","ppo-"+target.seed,"actor.json");
  if(checksum(file)!==target.sha256)throw Error("Changed local actor");
  const data=JSON.parse(readFileSync(file));
  if(data.seed!==target.seed||data.steps!==target.steps||data.noHistory)throw Error("Local actor mismatch");
  return data;
}
export const localPolicy=seed=>specialist(localNetwork(seed));
