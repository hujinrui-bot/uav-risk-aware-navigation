// A denser, deliberately different housing layout. Existing trial maps stay
// untouched; only selected broad facades open short, collision-checked alleys.
import {random} from "../world.mjs";
import {box} from "./scene.mjs";
import {courts,courtFlight} from "./courts.mjs";

export const denseNames=["加密里弄","庭院支巷","窄巷折返"];
const cellSize=8;

export function denseCourts(seed=80621){
  if(!Number.isSafeInteger(seed))throw Error("Invalid dense housing layout");
  const w=courts(seed),rng=random(seed+0x51ed270b),split=new Set(),originalCount=w.buildings.length;
  const rate=[.66,.73,.62][Math.abs(seed%3)];
  for(const b of w.buildings){
    if(b.rx*2<9.4||b.rz*2<6.2||rng()>rate)continue;
    split.add(b);
  }
  const remaining=w.buildings.filter(b=>!split.has(b));
  w.buildings=remaining;
  w.solids=w.solids.filter(o=>!split.has(o));
  w.cells=new Map();
  const opening=3.15;
  for(const b of split){
    const width=b.rx*2,half=(width-opening)/2;
    if(half<2.8)continue;
    const bottom=b.y-b.ry,height=b.ry*2;
    const original=b.design??0,variation=b.variant??rng();
    for(const side of [-1,1]){
      const x=b.x+side*(opening+half)/2;
      const part=box(w,"building",x,b.z,half,b.rz*2,height,bottom);
      Object.assign(part,{rowHouse:true,flat:b.flat,design:side<0?original:(original+(rng()<.5?1:3))%4,
        variant:(variation+rng()*.29)%1,splitAlley:true});
      w.buildings.push(part);
    }
    w.passages.push({x:b.x,z:b.z,width:opening,span:b.rz*2,y:5.0,building:b.id});
  }
  w.cells.clear();
  w.solids.forEach((o,id)=>{
    o.id=id;
    for(let j=Math.floor((o.z-o.rz)/cellSize);j<=Math.floor((o.z+o.rz)/cellSize);j++){
      for(let i=Math.floor((o.x-o.rx)/cellSize);i<=Math.floor((o.x+o.rx)/cellSize);i++){
        const key=i+128*j;
        if(!w.cells.has(key))w.cells.set(key,[]);
        w.cells.get(key).push(o);
      }
    }
  });
  w.variantName=denseNames[Math.abs(seed%3)];
  w.originalBuildings=originalCount;
  w.splitBuildings=split.size;
  w.addedBuildings=w.buildings.length-w.originalBuildings;
  w.name="高密住宅巷道";
  w.area=denseNames[(seed-80601+3)%3];
  w.layoutType="dense-housing";
  return w;
}

export function denseFlight(w,mode,actor,cap=11,continuous=false,seed=1024,record=true){
  return courtFlight(w,mode,actor,cap,continuous,seed,record);
}
