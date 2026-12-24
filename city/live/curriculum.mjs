// Additional randomized encounter curriculum. The known trajectory is used
// to construct a training task only; the observation channels are unchanged.
import {atGround,valid,margin} from "./scene.mjs";
import {distance,clamp} from "../world.mjs";

export function crossTraffic(w,rng,cap) {
  const options=w.movers.filter(o=>o.a[0]===o.b[0]);
  const o=options[Math.floor(rng()*options.length)];
  for(let i=0;i<80;i++){
    const dir=rng()<.5?-1:1;
    const z=w.kind==="forest"?(rng()-.5)*67:(rng()-.5)*6;
    const x=o.a[0];
    const span=13+rng()*24,far=10+rng()*28;
    const slope=(rng()-.5)*(w.kind==="forest"?.81:.29);
    const p=atGround(w,x-dir*span,z-slope*span);
    const g=atGround(w,x+dir*far,z+slope*far);
    if(!valid(w,p,0,1.35)||!valid(w,g,null,1.28))continue;
    const t=distance(p,g)*span/(span+far)/cap+cap/18+.20+(rng()-.5)*1.05;
    const u=clamp((z-o.a[1])/(o.b[1]-o.a[1]),.01,.99);
    const angle=Math.asin(2*u-1);
    const omega=o.omega*(.76+.49*rng());
    const phase=(rng()<.5?angle:Math.PI-angle)-t*omega;
    return {w:{...w,movers:w.movers.map(m=>m===o?{...o,omega,phase}:m)},p,g};
  }
  return null;
}

export function closeApproach(w,p,rng) {
  for(let i=0;i<120;i++){
    const g=atGround(w,(rng()-.5)*187,(rng()-.5)*109);
    const gap=margin(w,...g,null);
    if(gap>.66&&gap<1.53&&distance(g,p)<92&&distance(g,p)>13)return g;
  }
  return null;
}
