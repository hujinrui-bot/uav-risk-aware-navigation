import * as T from "three";
import sky from "./textures/sky.jpg";
import turf from "./textures/turf.jpg";
import pavement from "./textures/pavement.jpg";
import asphalt from "./textures/asphalt.jpg";
import stone from "./textures/stone.jpg";
import earth from "./textures/earth.jpg";
import brick from "./textures/brick.jpg";
import earthN from "./textures/earth_nor.jpg";
import asphaltN from "./textures/asphalt_nor.jpg";
import pavementN from "./textures/pavement_nor.jpg";
import grass from "./textures/grass.webp";
import fern from "./textures/fern.webp";
import rocks from "./textures/rocks.webp";
import rocksN from "./textures/rocks_n.webp";
import stump from "./textures/stump.webp";
import stumpN from "./textures/stump_n.webp";
import trunk from "./textures/trunk.webp";
import trunkN from "./textures/trunk_n.webp";
import bench from "./textures/bench.webp";
import benchN from "./textures/bench_n.webp";
import planter from "./textures/planter.webp";
import planterN from "./textures/planter_n.webp";
import divider from "./textures/divider.webp";
import dividerN from "./textures/divider_n.webp";

export const textures={};
const small=new Map();
export async function materialTexture(asset){
  const key=asset.source;
  // The recorder embeds the source image directly. The standalone viewer
  // uses the same maps, with a compact first load on HTTP connections.
  const full=key?globalThis.flightParts["full:"+key]:asset;
  const url=full||globalThis.flightParts["preview:"+key];
  if(!url)throw Error("没有找到材质 "+key);
  const map=await new T.TextureLoader().loadAsync(url);
  if(!full)small.set(key,map);
  return map;
}
export async function refineTextures(){
  if(!small.size)return;
  const images=await Promise.all(Array.from(small,async ([key,map])=>{
    const url=globalThis.flightParts["full:"+key];
    if(!url)throw Error("高清材质缺失");
    return [map,await new T.ImageLoader().loadAsync(url)];
  }));
  // Do not swap textures piecemeal in the middle of a rendered frame.
  for(const [map,image] of images){
    map.dispose();
    map.image=image;map.needsUpdate=true;
  }
  small.clear();
}
export async function prepareSurfaces() {
  if(textures.sky)return;
  const props={rocks,rocksN,stump,stumpN,trunk,trunkN,bench,benchN,planter,planterN,divider,dividerN};
  await Promise.all(Object.entries({sky,turf,pavement,asphalt,stone,earth,brick,earthN,asphaltN,pavementN,grass,fern,...props}).map(async ([key,url])=>{
    const tex=await materialTexture(url);
    tex.colorSpace=key.endsWith("N")?T.NoColorSpace:T.SRGBColorSpace;
    if(key==="grass"||key==="fern"||key in props)tex.flipY=false;
    tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.anisotropy=8;
    tex.userData.shared=true;
    if(key==="sky")tex.mapping=T.EquirectangularReflectionMapping;
    textures[key]=tex;
  }));
}
