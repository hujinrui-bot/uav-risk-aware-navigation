import {loadActor} from "./navigator.mjs";
import cfg from "./local.json" with {type:"json"};

// The architecture stays fpv-4. Identify the trained branch separately
// after the shared loader has checked dimensions and finite parameters.
export function specialist(net){
  const actor=loadActor(net);
  if(actor.noHistory||!cfg.seeds.includes(actor.seed)||actor.steps<=0)throw Error("无效的街区模型");
  return {...actor,version:cfg.version};
}
