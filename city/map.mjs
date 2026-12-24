// OpenStreetMap vector geometry, in metres relative to a public landmark.
import {loadTile,edition} from "./tiles.mjs";
import {execFileSync} from "node:child_process";
import {existsSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {PNG} from "pngjs";
import clip from "polygon-clipping";

const centres = [
  {
    "id": "tower",
    "name": "黄鹤楼",
    "lon": 114.297048,
    "lat": 30.547081
  },
  {
    "id": "han",
    "name": "楚河汉街",
    "lon": 114.342495,
    "lat": 30.554159
  },
  {
    "id": "plaza",
    "name": "光谷广场",
    "lon": 114.393634,
    "lat": 30.508386
  },
  {
    "id": "tiandi",
    "name": "光谷天地",
    "lon": 114.405071,
    "lat": 30.479547
  }
];
const root=new URL("../docs/city/",import.meta.url);
const cache=new URL("../runs/wuhan/",import.meta.url);
mkdirSync(root,{recursive:true});
mkdirSync(cache,{recursive:true});
const PI=Math.PI;
const tileX=lon=>(lon+180)/360*16384;
const tileY=lat=>(1-Math.asinh(Math.tan(lat*PI/180))/PI)*8192;
const lon=x=>x/16384*360-180;
const lat=y=>Math.atan(Math.sinh(PI*(1-y/8192)))*180/PI;
const dataHashes={};
const used=new Map();
function tile(x,y){
  const key=x+"/"+y;
  if(!used.has(key)){
    console.log("vector",key);
    const data=loadTile(x,y);
    used.set(key,data.items);
    dataHashes["14/"+key]=data.sha256;
  }
  return used.get(key);
}
const demCache=new Map();
function elevation(xx,yy){
  const x=Math.floor(xx/4),y=Math.floor(yy/4);
  const key="12/"+x+"/"+y;
  if(!demCache.has(key)){
    const dest=new URL("elevation-"+x+"-"+y+".png",cache);
    if(!existsSync(dest)){
      const png=execFileSync("curl",["-fsSL","--retry","2","--max-time","40",
          "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/"+key+".png"],{maxBuffer:500000});
      PNG.sync.read(png);
      writeFileSync(dest,png);
    }
    const png=readFileSync(dest);
    dataHashes["terrarium/"+key]=createHash("sha256").update(png).digest("hex");
    demCache.set(key,PNG.sync.read(png));
  }
  const {data,width,height}=demCache.get(key);
  const i=4*(Math.floor((xx/4-x)*width)+Math.floor((yy/4-y)*height)*width);
  return data[i]*256+data[i+1]+data[i+2]/256-32768;
}
function area(ring){
  let acc=0;
  for(let i=1;i<ring.length;i++)acc+=ring[i-1][0]*ring[i][1]-ring[i][0]*ring[i-1][1];
  return Math.abs(acc/2);
}
function project(place){
  const lonM=111319.49*Math.cos(place.lat*PI/180),latM=110860;
  const xAt=l=>(l-place.lon)*lonM, zAt=l=>(place.lat-l)*latM;
  const projectPt=([x,y])=>[xAt(x),zAt(y)];
  const toDm=r=>r.map(p=>p.map(v=>Math.round(v*10)/10));
  const dim=760;
  const buildings=[],streets=[],areas=[];
  const xMin=Math.floor(tileX(place.lon-dim/lonM)),xMax=Math.floor(tileX(place.lon+dim/lonM));
  const yMin=Math.floor(tileY(place.lat+dim/latM)),yMax=Math.floor(tileY(place.lat-dim/latM));
  const inside=([x,z])=>Math.abs(x)<=dim&&Math.abs(z)<=dim;
  for(let x=xMin;x<=xMax;x++)for(let y=yMin;y<=yMax;y++){
    const x0=Math.max(-dim,xAt(lon(x))),x1=Math.min(dim,xAt(lon(x+1)));
    const z0=Math.max(-dim,zAt(lat(y))),z1=Math.min(dim,zAt(lat(y+1)));
    const border=[[[x0,z0],[x1,z0],[x1,z1],[x0,z1],[x0,z0]]];
    const inTile=([a,b])=>a>=x0&&a<x1&&b>=z0&&b<z1;
    for(const {layer,tags,geo} of tile(x,y)){
      const cls=tags.class;
      if(layer==="transportation"&&geo.type.endsWith("LineString")){
        if(tags.brunnel==="tunnel"||tags.layer<0||["ferry","aerialway"].includes(cls))continue;
        const lines=geo.type==="MultiLineString"?geo.coordinates:[geo.coordinates];
        for(const points of lines){
          const path=points.map(projectPt);
          // Split linework at tile bounds; buffer duplicates must not spawn extra vehicles.
          let seg=[];
          const flush=()=>{if(seg.length>1)streets.push([cls,tags.subclass||"",tags.brunnel==="bridge"?1:0,tags.oneway||0,toDm(seg)]);seg=[]};
          for(let i=1;i<path.length;i++){
            const a=path[i-1],b=path[i];
            if(!inTile(a)&&!inTile(b)&&!inTile([(a[0]+b[0])/2,(a[1]+b[1])/2])){flush();continue;}
            if(!seg.length)seg.push(a);
            seg.push(b);
          }
          flush();
        }
      }
      if(!["building","water","landuse","landcover","park","transportation"].includes(layer)||!geo.type.endsWith("Polygon"))continue;
      if(tags.hide_3d||tags.brunnel==="tunnel")continue;
      const polys=geo.type==="MultiPolygon"?geo.coordinates:[geo.coordinates];
      for(const poly of polys){
        const outer=poly[0].map(projectPt);
        if(outer.length<4)continue;
        const mid=outer.reduce((v,p)=>[v[0]+p[0]/outer.length,v[1]+p[1]/outer.length],[0,0]);
        if(layer==="building"){
          if(!inside(mid)||!inTile(mid)||area(outer)<8)continue;
          const h=Math.round(tags.render_height||5),base=Math.round(tags.render_min_height||0);
          if(h<=base)continue;
          buildings.push([h,base,toDm(outer.slice(0,-1)),...poly.slice(1).map(r=>toDm(r.slice(0,-1).map(projectPt)))]);
        }else{
          if(outer.every(p=>p[0]<x0)||outer.every(p=>p[0]>x1)||outer.every(p=>p[1]<z0)||outer.every(p=>p[1]>z1))continue;
          const shape=[outer,...poly.slice(1).map(r=>r.map(projectPt))];
          const rings=outer.every(inTile)?[shape]:clip.intersection(shape,border);
          for(const rs of rings){
            if(!rs[0]||area(rs[0])<8)continue;
            areas.push([layer,cls,...rs.map(r=>toDm(r.slice(0,-1)))]);
          }
        }
      }
    }
  }
  // AWS Terrarium elevations sampled once per DEM pixel, with bilinear lookup at render time.
  const tx=tileX(place.lon)*64-.5,ty=tileY(place.lat)*64-.5;
  const range=25, step=2*range+1,grid=[];
  const x0=Math.floor(tx)-range, y0=Math.floor(ty)-range;
  for(let j=0;j<step;j++)for(let i=0;i<step;i++) grid.push(Math.round(elevation((x0+i+.5)/64,(y0+j+.5)/64)*10)/10);
  const height={step,origin:projectPt([lon((x0+.5)/64),lat((y0+.5)/64)]),
    spacing:[lonM*360/1048576, (lat(y0/64)-lat((y0+step)/64))*latM/step],grid};
  console.log(place.name,buildings.length,"buildings",streets.length,"routes",areas.length,"land/water",Math.min(...grid),Math.max(...grid));
  return {...place,dim,buildings,streets,areas,height};
}
const sites=centres.map(project);
writeFileSync(new URL("wuhan.json",root),JSON.stringify({edition,sites})+"\n");
writeFileSync(new URL("sources.json",root),JSON.stringify({edition,dataHashes},null,2)+"\n");
