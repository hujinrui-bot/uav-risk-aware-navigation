import {clamp} from "../world.mjs";
import {extent} from "./scene.mjs";

export function projection(width,height,zoom=1,cx=0,cz=0) {
  const scale=Math.min(width/(2*extent[0]+10),height/(2*extent[1]+10))*zoom;
  const xLimit=Math.max(0,extent[0]+5-width/scale/2),zLimit=Math.max(0,extent[1]+5-height/scale/2);
  cx=clamp(cx,-xLimit,xLimit);cz=clamp(cz,-zLimit,zLimit);
  const u=width/2-cx*scale,v=height/2-cz*scale;
  return {cx,cz,scale,u,v,toMap:(x,z)=>[u+x*scale,v+z*scale],toWorld:(a,b)=>[(a-u)/scale,(b-v)/scale]};
}
