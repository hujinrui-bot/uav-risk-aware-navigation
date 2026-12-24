// Metres in the local map frame: +X right, +Y up, +Z down on the map.
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, u) => a + u * (b - a);
export const mix3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
export const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const norm = p => Math.sqrt(p[0]*p[0]+p[1]*p[1]+p[2]*p[2]);
export const distance = (a,b) => norm(sub(a,b));
export function random(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296);
}

export function bounds(ring) {
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for (const [x,z] of ring) {
    x0=Math.min(x0,x); x1=Math.max(x1,x);
    z0=Math.min(z0,z); z1=Math.max(z1,z);
  }
  return {x0,x1,z0,z1,x:(x0+x1)/2,z:(z0+z1)/2};
}
export function inside(r,x,z) {
  let hit=false;
  for(let i=0,j=r.length-1;i<r.length;j=i++){
    const a=r[i],b=r[j];
    if ((a[1]>z)!==(b[1]>z) && x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0]) hit=!hit;
  }
  return hit;
}
export const contains = (rings,x,z) => inside(rings[0],x,z) && !rings.slice(1).some(r=>inside(r,x,z));
