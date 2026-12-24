import {clamp,random} from "../world.mjs";

export const BODY=.34;
export const zones={
  tower:{name:"黄鹤楼",area:"蛇山林地",kind:"forest",seed:60301,center:[147,6],angle:0},
  han:{name:"楚河汉街",area:"汉街步行区",kind:"street",seed:60302,center:[-323,-336],angle:.65},
  plaza:{name:"光谷广场",area:"环岛东路",kind:"street",seed:60303,center:[178,-30],angle:-.14},
  tiandi:{name:"光谷天地",area:"关山大道",kind:"street",seed:60304,center:[-80,24],angle:-1.46}
};
export const extent=[100,60],spacing=8;
export const goalHeight=3.25;
const tau=2*Math.PI;
export function ground(w,x,z){
  const a=w.kind==="forest"?.50:.095;
  return a*(Math.sin(x*.063+w.phase)*Math.cos(z*.074)+.76*Math.sin(z*.11-x*.027));
}
export const atGround=(w,x,z,h=goalHeight)=>[x,ground(w,x,z)+h,z];

function enroll(w,o) {
  o.id=w.solids.length;
  w.solids.push(o);
  const imin=Math.floor((o.x-o.rx)/spacing),imax=Math.floor((o.x+o.rx)/spacing);
  for(let j=Math.floor((o.z-o.rz)/spacing);j<=Math.floor((o.z+o.rz)/spacing);j++){
    for(let i=imin;i<=imax;i++){
      const key=i+128*j;
      if(!w.cells.has(key))w.cells.set(key,[]);
      w.cells.get(key).push(o);
    }
  }
  return o;
}

export function box(w,kind,x,z,width,depth,height,bottom=ground(w,x,z)-.15){
  return enroll(w,{type:"box",kind,x,z,rx:width/2,rz:depth/2,y:bottom+height/2,ry:height/2});
}
function limb(w,kind,a,b,r) {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
  return enroll(w,{type:"limb",kind,a,b,dx,dy,dz,l2:dx*dx+dy*dy+dz*dz,r,
    x:a[0]+dx/2,y:a[1]+dy/2,z:a[2]+dz/2,rx:Math.abs(dx)*.5+r,rz:Math.abs(dz)*.5+r,ry:Math.abs(dy)*.5+r});
}
function cluster(w,x,y,z,r) {
  return enroll(w,{type:"crown",kind:"tree",x,y,z,rx:r,ry:r*1.18,rz:r});
}
export function tree(w,x,z,h,seed) {
  const rng=random(seed),y=ground(w,x,z);
  const parts=[],start=[x,y-.22,z],top=[x+(rng()-.5)*.52,y+h*.83,z+(rng()-.5)*.52];
  const radius=h*(.023+.012*rng());
  parts.push(limb(w,"tree",start,top,radius));
  const n=4+Math.floor(rng()*3);
  for(let k=0;k<n;k++){
    const angle=tau*(rng()*.08+k/n),spread=h*(.165+.082*rng());
    const a=[x,y+h*(.28+.19*rng()),z],b=[x+Math.cos(angle)*spread,y+h*(.58+.22*rng()),z+Math.sin(angle)*spread];
    parts.push(limb(w,"tree",a,b,radius*.41));
    parts.push(cluster(w,b[0],b[1],b[2],h*(.115+.062*rng())));
  }
  parts.push(cluster(w,top[0],top[1],top[2],h*.188));
  w.trees.push({x,y,z,h,seed,radius,parts});
}
function lamp(w,x,z,side) {
  const y=ground(w,x,z);
  const base=[x,y-.16,z],top=[x,y+6.1,z],tip=[x,y+6.4,z+1.48*side];
  limb(w,"lamp",base,top,.147);
  limb(w,"lamp",top,tip,.15);
  box(w,"lamp",x,tip[2],.35,.91,.22,y+6.35);
}
function dynamic(w,kind,a,b,speed,phase,lift) {
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const car=kind==="traffic",horizontal=a[1]===b[1];
  const actor={id:w.movers.length,kind,type:"box",a,b,omega:speed*2/len,phase,lift,
    rx:car?(horizontal?2.45:1.18):.79,ry:car?1.56:.46,rz:car?(horizontal?1.18:2.45):.79};
  w.movers.push(actor);
  return actor;
}
export function moving(w,o,t,out={}) {
  const theta=o.phase+t*o.omega, u=.5+.5*Math.sin(theta);
  const x=o.a[0]+(o.b[0]-o.a[0])*u,z=o.a[1]+(o.b[1]-o.a[1])*u;
  let lift=o.lift;
  // The crossing drone climbs above van roofs near a junction. Other
  // traffic moves on disjoint lanes. No actor depends on the ego vehicle.
  if(o.kind==="drone"&&w.kind==="street"){
    let nearness=0;
    for(let i=1;i<w.roads.length;i++)nearness=Math.max(nearness,clamp((12-Math.abs(x-w.roads[i].x))/8));
    lift+=1.24*nearness*nearness*(3-2*nearness);
  }
  out.x=x;out.z=z;out.y=ground(w,x,z)+lift;
  out.rx=o.rx;out.ry=o.ry;out.rz=o.rz;
  out.vx=(o.b[0]-o.a[0])*.5*Math.cos(theta)*o.omega;
  out.vz=(o.b[1]-o.a[1])*.5*Math.cos(theta)*o.omega;
  out.type="box";out.kind=o.kind;out.id=o.id;
  return out;
}

export function objectDistance(o,x,y,z) {
  if(o.type==="box"){
    const a=Math.abs(x-o.x)-o.rx,b=Math.abs(y-o.y)-o.ry,c=Math.abs(z-o.z)-o.rz;
    return Math.sqrt(Math.max(0,a)**2+Math.max(0,b)**2+Math.max(0,c)**2)+Math.min(0,Math.max(a,b,c));
  }
  if(o.type==="limb"){
    const a=x-o.a[0],b=y-o.a[1],c=z-o.a[2],u=clamp((a*o.dx+b*o.dy+c*o.dz)/o.l2);
    return Math.sqrt((a-u*o.dx)**2+(b-u*o.dy)**2+(c-u*o.dz)**2)-o.r;
  }
  // Conservative for a prolate ellipsoid, exact at the equator.
  return Math.sqrt((x-o.x)**2+((y-o.y)/1.18)**2+(z-o.z)**2)-o.rx;
}

export function local(w,x,z,r,list=[]) {
  list.length=0;
  // Variants of the traffic phase share a single immutable set of solids.
  // Keep their query IDs unique even when stepping interleaved environments.
  const stamp=++w.spatial.stamp;
  for(let j=Math.floor((z-r)/spacing);j<=Math.floor((z+r)/spacing);j++){
    for(let i=Math.floor((x-r)/spacing);i<=Math.floor((x+r)/spacing);i++){
      const cell=w.cells.get(i+j*128);
      if(!cell)continue;
      for(let k=0;k<cell.length;k++) {
        const o=cell[k];
        if(o.stamp===stamp)continue;
        o.stamp=stamp;
        if(Math.abs(o.x-x)>o.rx+r||Math.abs(o.z-z)>o.rz+r)continue;
        list.push(o);
      }
    }
  }
  return list;
}

export function margin(w,x,y,z,t,hit=null,items=null,limit=4) {
  const h=y-ground(w,x,z);
  let d=Math.min(limit+BODY,h,7.8-h,extent[0]-Math.abs(x),extent[1]-Math.abs(z));
  if(hit)hit.kind=d===h?"ground":"boundary";
  const solids=items||local(w,x,z,d,w.search);
  for(let i=0;i<solids.length;i++){
    const o=solids[i];
    if(Math.abs(x-o.x)>o.rx+d||Math.abs(z-o.z)>o.rz+d||Math.abs(y-o.y)>o.ry+d)continue;
    const dist=objectDistance(o,x,y,z);
    if(dist<d){d=dist;if(hit){hit.kind=o.kind;hit.id=o.id}}
  }
  if(t!==null)for(const o of w.movers){
    const dist=objectDistance(moving(w,o,t,w.scan),x,y,z);
    if(dist<d){d=dist;if(hit){hit.kind=o.kind;hit.id=o.id}}
  }
  return d-BODY;
}

function woods(w,rng,level) {
  // Varied gap widths and staggering; keep a broad central start corridor.
  const pitch=[28,20,15.2,13.1][level];
  for(let i=0;i<190/pitch;i++)for(let j=0;j<113/pitch;j++){
    let x=-94+(i+.5+(rng()-.5)*.66)*pitch;
    let z=-55+(j+.5+(rng()-.5)*.72)*pitch;
    if(Math.abs(x)>95||Math.abs(z)>56||rng()<.085)continue;
    if(Math.hypot(x+89,z)<8||Math.hypot(x-89,z)<8)continue;
    if(Math.abs(x)<7&&Math.abs(z)<22)continue;
    if(Math.abs(z)<2.7&&Math.abs(x)>74)z+=5;
    const h=6.1+rng()*5;
    // Reserve enough space for the crossing drones including swept rotors.
    // The maximum branch reach plus crown radius is .424 * h.
    if(level>=2)for(const lane of (level===3?[-31,0,31]:[-31,31])){
      const span=h*.424+1.28;
      if(Math.abs(x-lane)<span)x=lane+(x<lane?-span:span);
    }
    tree(w,x,z,h,Math.floor(rng()*1e8));
  }
  if(level>=2){
    for(const side of [-1,1])dynamic(w,"drone",[side*31,-45],[side*31,45],3+rng()*3,rng()*tau,3.24);
    if(level===3)dynamic(w,"drone",[0,-50],[0,50],5.4,rng()*tau,3.2);
  }
}

function understory(w){
  const rng=random(w.seed+72931);
  // Deliberately denser, out-of-distribution woodland. These trees are
  // ordinary collision primitives, not a rendering-only screen layer.
  for(let i=0;i<2200&&w.trees.length<307;i++){
    const x=rng()*194-97,z=rng()*114-57;
    if(Math.hypot(Math.abs(x)-89,z)<6)continue;
    const h=5.9+rng()**1.28*10.6;
    if([-31,0,31].some(lane=>Math.abs(x-lane)<.424*h+1.28))continue;
    if(w.trees.some(t=>(t.x-x)**2+(t.z-z)**2<(2.1+.15*(t.h+h))**2))continue;
    tree(w,x,z,h,Math.floor(rng()*1e8));
  }
}

function blocks(w,rng,level) {
  const zMain=w.id==="tiandi"?6:0;
  const avenue=w.id==="plaza"?14:w.id==="tiandi"?17:10;
  w.roads.push({x:0,z:zMain,rx:108,rz:avenue,walk:w.id==="han"});
  const cut=w.id==="plaza"?[-102,-58+(rng()-.5)*5,-9+(rng()-.5)*6,52+(rng()-.5)*5,102]:
    w.id==="tiandi"?[-102,-52+(rng()-.5)*6,5+(rng()-.5)*5,63+(rng()-.5)*7,102]:
    [-102,-45+(rng()-.5)*9,10+(rng()-.5)*9,56+(rng()-.5)*7,102];
  for(const x of cut.slice(1,-1))w.roads.push({x,z:0,rx:6.2,rz:65,walk:false});
  for(let i=0;i<4;i++)for(const side of [-1,1]) {
    if(level===0&&rng()<.57)continue;
    const lo=cut[i]+7.8,hi=cut[i+1]-7.8;
    const offset=avenue+1.8+rng()*3;
    const depth=w.id==="tiandi"&&side>0?13:w.id==="plaza"&&i===0?14:18;
    const z=zMain+side*(offset+depth/2);
    const split=lo+(hi-lo)*(.37+.22*rng());
    for(const [a,b] of [[lo,split-.35],[split+.35,hi]]){
      const extra=w.id==="plaza"?[7,15,34,4][i]:w.id==="tiandi"?(side===-1?13:0):0;
      const o=box(w,"building",(a+b)*.5,z,b-a,depth,10+rng()*15+extra,-.6);
      o.variant=rng();w.buildings.push(o);
    }
    const step=level>=2?13:21;
    for(let x=lo+2;x<hi;x+=step){
      const t=zMain+side*(avenue-.8-rng()*3);
      if(level>=1)tree(w,x,t,6.5+3*rng(),Math.floor(rng()*1e8));
      if(level>=2)lamp(w,x+4,zMain+side*(avenue-1.1),-side);
    }
    if(level>=1) {
      const car=box(w,"car",lo+9.45,zMain+side*(avenue-4.7),4.65,2.08,1.94);
      w.cars.push(car);
    }
    if(level===3){
      const edge=zMain+side*(offset+24);
      tree(w,lo+4,edge,7.8,Math.floor(rng()*1e8));
      tree(w,hi-5,edge,8.3,Math.floor(rng()*1e8));
    }
  }
  if(level>=2)for(const x of cut.slice(1,-1)){
    dynamic(w,"traffic",[x,-49],[x,49],4+rng()*5,rng()*tau,1.51);
  }
  if(level===3) {
    dynamic(w,"drone",[-82,zMain-.42],[82,zMain-.42],6.5,rng()*tau,3.3);
    if(w.id==="plaza"){
      // The central traffic island is offset from the axial crossing lanes.
      w.island={x:19,z:0,r:11.3};
      for(let j=0;j<10;j++){
        const a=j*tau/10;
        const x=19+Math.cos(a)*8.15,z=Math.sin(a)*8.15;
        if(Math.abs(z)>4.5)tree(w,x,z,6.9+rng()*.7,Math.floor(rng()*1e8));
      }
      for(const x of [-81,-34,74])lamp(w,x,-6.1,-1);
    }
    if(w.id==="tiandi"){
      for(let j=0;j<4;j++){
        const lo=cut[j]+9,hi=cut[j+1]-9;
        for(let x=lo;x<hi;x+=8.5){
          tree(w,x,zMain-6.4,7.1+rng()*1.8,Math.floor(rng()*1e8));
          if(x+3<hi)lamp(w,x+3,zMain-6.35,-1);
        }
      }
    }
  }
}

export function scene(id,seed=zones[id].seed,level=3,profile=seed===zones[id].seed?"field":"benchmark") {
  const zone=zones[id];
  const rng=random(seed);
  const w={...zone,id,seed,level,profile,phase:rng()*tau,trees:[],buildings:[],cars:[],roads:[],
    solids:[],movers:[],cells:new Map(),spatial:{stamp:0},scan:{},search:[]};
  if(w.kind==="forest"){
    woods(w,rng,level);
    if(profile==="field"&&level===3)understory(w);
  }
  else blocks(w,rng,level);
  return w;
}

export function valid(w,p,t=null,reserve=.55) {
  return p.every(Number.isFinite)&&margin(w,...p,t,null,null,2.5)>=reserve;
}
export function sampleGoal(w,rng,origin,minimum=16,maximum=255,t=null){
  for(let i=0;i<500;i++){
    const x=(rng()-.5)*190;
    const z=w.kind==="street"&&rng()<.56?w.roads[0].z+(rng()-.5)*13:(rng()-.5)*109;
    const d=Math.hypot(x-origin[0],z-origin[2]);
    if(d<minimum||d>maximum)continue;
    const p=atGround(w,x,z);
    if(valid(w,p,t,1.65))return p;
  }
  // Rejection sampling can miss a short annulus at a street corner. Search
  // deterministically without relaxing the sampling bounds or safety reserve.
  for(let i=0;i<64;i++){
    const d=minimum+(maximum-minimum)*(i+.5)/64;
    for(let j=0;j<96;j++){
      const a=j*tau/96;
      const x=origin[0]+Math.cos(a)*d,z=origin[2]+Math.sin(a)*d;
      if(Math.abs(x)>95||Math.abs(z)>54.5)continue;
      const p=atGround(w,x,z);
      if(valid(w,p,t,1.65))return p;
    }
  }
  throw Error("Unable to sample a clear goal: "+[w.id,w.seed,minimum,maximum]);
}
