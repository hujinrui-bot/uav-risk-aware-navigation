// Extract rotated envelopes and empirical dimensions from the Wuchang sample.
// This is ODbL-derived data, deliberately separate from all synthetic layouts.
import {readFileSync,writeFileSync} from "node:fs";
import {bounds} from "./world.mjs";

const url=file=>new URL("../docs/city/"+file,import.meta.url);
const sample=JSON.parse(readFileSync(url("wuhan.json"))).sites.find(s=>s.id==="tower");
const center=[120,-520];
const candidates=sample.buildings.filter(o=>{
  const e=bounds(o[2]);
  return Math.abs(e.x-center[0])<=100&&Math.abs(e.z-center[1])<=60;
});
let a=0,b=0;
for(const [, ,ring] of candidates)ring.forEach(([x,z],i)=>{
  const [u,v]=ring[(i+1)%ring.length];
  const d=Math.hypot(u-x,v-z),theta=Math.atan2(v-z,u-x);
  a+=d*Math.cos(4*theta);b+=d*Math.sin(4*theta);
});
const yaw=Math.atan2(b,a)/4,c=Math.cos(yaw),s=Math.sin(yaw);
const parcels=candidates.map(([, ,ring])=>{
  const d=bounds(ring.map(([u,v])=>{
    const x=u-center[0],z=v-center[1];
    return [x*c+z*s,z*c-x*s];
  }));
  return [d.x,d.z,d.x1-d.x0,d.z1-d.z0].map(n=>+n.toFixed(2));
});
const pack={origin:[sample.lon,sample.lat],center,yaw,local:"x east, z south, metres before rotation",parcels,
  attribution:"© OpenStreetMap contributors via OpenFreeMap and OpenMapTiles",
  license:"https://opendatacommons.org/licenses/odbl/1-0/",source:"wuhan.json",detail:"Oriented envelopes only; heights unknown."};
writeFileSync(url("lanes.json"),JSON.stringify(pack,null,2)+"\n");
console.log("Wuchang:",parcels.length,"footprints, grid yaw",yaw*180/Math.PI);
for(const k of [2,3]){
  const l=parcels.map(p=>p[k]).sort((a,b)=>a-b);
  console.log([.1,.25,.5,.75,.9].map(q=>l[Math.floor(q*l.length)]));
}
