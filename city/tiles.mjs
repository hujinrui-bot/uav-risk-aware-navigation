// Only the small set of public vector tiles intersecting the city scenes.
import {mkdirSync, existsSync, writeFileSync, readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {VectorTile} from "@mapbox/vector-tile";
import Pbf from "pbf";

export const edition = "20261220_080001_pt";
const cache = new URL("../runs/wuhan/", import.meta.url);
export function loadTile(x,y) {
  mkdirSync(cache,{recursive:true});
  const f = new URL(x+"-"+y+".pbf",cache);
  if(!existsSync(f)) {
    const url="https://tiles.openfreemap.org/planet/"+edition+"/14/"+x+"/"+y+".pbf";
    const blob=execFileSync("curl",["-fsSL","--retry","2","--max-time","35","--compressed",url],{maxBuffer:3000000});
    if(!new VectorTile(new Pbf(blob)).layers.transportation) throw Error("Incomplete tile "+url);
    writeFileSync(f,blob);
  }
  const blob=readFileSync(f);
  const vt=new VectorTile(new Pbf(blob));
  const items=[];
  for(const [name,layer] of Object.entries(vt.layers)){
    for(let j=0;j<layer.length;j++) {
      const feat=layer.feature(j);
      const geo=feat.toGeoJSON(x,y,14);
      items.push({layer:name,id:feat.id,tags:feat.properties,geo:geo.geometry});
    }
  }
  return {items, sha256:createHash("sha256").update(blob).digest("hex")};
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  for(const id of process.argv.slice(2)){
    const [x,y]=id.split("-").map(Number);
    const {items}=loadTile(x,y);
    console.log(id,items.length,"buildings",items.filter(i=>i.layer==="building").length);
    for(const f of items) {
      if(!/黄鹤楼|楚河|汉街|光谷天地|光谷广场|光谷步行街|光谷世界城|关山大道|关山广场|世界城|光谷国际|光谷软件园|光谷时代|光谷书城|光谷国际|黄鹤亭|白云阁|首义|汉秀|武汉长江大桥|连通港|光谷金融/.test(f.tags.name))continue;
      let p=f.geo.coordinates;
      while(Array.isArray(p[0]))p=p[0];
      console.log(f.layer,f.tags.name,f.id,p.map(v=>v.toFixed(6)).join(","));
    }
  }
}
