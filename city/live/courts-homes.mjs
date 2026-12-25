// A separate, denser residential layout for in-flight passage selection.
// The established courts and dense evaluation layouts remain unchanged.
import {random} from "../world.mjs";
import {box} from "./scene.mjs";
import {courts,courtFlight} from "./courts.mjs";

export const homeNames=["密集里弄穿梭","院落交错穿梭","窄巷连续穿梭"];
const cellSize=8;
const passageWidth=3.15;

function rebuildCells(w){
  w.cells=new Map();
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
}

export function homeCourts(seed=81401){
  if(!Number.isSafeInteger(seed))throw Error("Invalid residential layout");
  const w=courts(seed),rng=random(seed+0x72c31e9b),original=[...w.buildings];
  const replaced=new Set(),parts=[];
  for(const b of original){
    const width=b.rx*2;
    if(width<9.4||b.rz*2<6.2){parts.push(b);continue}
    replaced.add(b);
    const openings=width>=16.2?2:1;
    const units=openings+1,partWidth=(width-openings*passageWidth)/units;
    if(partWidth<3.1){parts.push(b);replaced.delete(b);continue}
    const left=b.x-b.rx,bottom=b.y-b.ry,baseHeight=b.ry*2;
    let cursor=left;
    const originalDesign=b.design??0,baseVariant=b.variant??rng();
    for(let i=0;i<units;i++){
      const height=baseHeight>13&&rng()<.42?baseHeight-3.55:baseHeight;
      const x=cursor+partWidth/2;
      const part=box(w,"building",x,b.z,partWidth,b.rz*2,height,bottom);
      Object.assign(part,{rowHouse:true,flat:b.flat,design:(originalDesign+i+(rng()<.22?2:0))%4,
        variant:(baseVariant+rng()*.41+i*.13)%1,splitAlley:true,homeUnit:i});
      parts.push(part);
      cursor+=partWidth;
      if(i<openings){
        const passageX=cursor+passageWidth/2;
        w.passages.push({x:passageX,z:b.z,width:passageWidth,span:b.rz*2,y:5.0,
          building:b.id,source:"residential"});
        cursor+=passageWidth;
      }
    }
  }
  w.buildings=parts;
  w.solids=w.solids.filter(o=>!replaced.has(o));
  rebuildCells(w);
  w.profile="homes";
  w.layoutType="dense-residential";
  w.originalBuildings=original.length;
  w.replacedBuildings=replaced.size;
  w.addedBuildings=w.buildings.length-original.length;
  w.newPassages=w.passages.length;
  w.variantName=homeNames[Math.abs(seed%3)];
  w.area=w.variantName;
  w.name="密集住宅穿梭区";
  return w;
}

export function homeFlight(w,mode,actor,cap=11,continuous=false,seed=1024,record=true){
  return courtFlight(w,mode,actor,cap,continuous,seed,record);
}
