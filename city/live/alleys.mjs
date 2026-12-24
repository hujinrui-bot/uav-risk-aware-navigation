// The 2.5 m benchmark lattice misses real alley mouths. For the mapped site
// only use a finer search and coalesce short edges before waypoint tracking.
import {aStar} from "ngraph.path";
import {distance,mix3,norm} from "../world.mjs";
import {atGround,margin} from "./scene.mjs";

const cache=new WeakMap();
const resolution=.5;
const directions=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
const h=(a,b)=>Math.hypot(a.i-b.i,a.j-b.j);
function open(w,a,b,clearance){
  const n=Math.ceil(distance(a,b)/.19);
  for(let i=1;i<n;i++)if(margin(w,...mix3(a,b,i/n),null,null,null,2.5)<clearance)return false;
  return true;
}

function graph(w){
  if(cache.has(w))return cache.get(w);
  const nodes=new Map();
  const cell=(i,j)=>{
    const id=(i+256)+512*(j+128);
    if(!nodes.has(id)){
      const p=atGround(w,i*resolution,j*resolution);
      const free=margin(w,...p,null,null,null,2.8);
      nodes.set(id,{i,j,id,p,free});
    }
    return nodes.get(id);
  };
  const search=aStar({
    getNode:id=>nodes.get(id),
    forEachLinkedNode(id,visit){
      const a=nodes.get(id);
      if(!a.edges){
        a.edges=[];
        for(const [i,j] of directions){
          const b=cell(a.i+i,a.j+j);
          if(b.free<.50)continue;
          if(Math.min(a.free,b.free)<.84&&!open(w,a.p,b.p,.39))continue;
          a.edges.push(b);
        }
      }
      for(const b of a.edges)visit(b);
    }
  },{heuristic:h,distance:(a,b)=>h(a,b)*(1+.44/(a.free*a.free+.11))});
  const entry=p=>{
    const x=Math.round(p[0]/resolution),z=Math.round(p[2]/resolution);
    let candidate=null,score=Infinity;
    for(let r=0;r<=6;r++){
      for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
        if(Math.max(Math.abs(i),Math.abs(j))!==r)continue;
        const node=cell(x+i,z+j);
        if(node.free<.50)continue;
        const cost=distance(p,node.p)+.26/node.free;
        if(cost<score&&open(w,p,node.p,Math.min(.29,margin(w,...p,null)*.68))){
          candidate=node;score=cost;
        }
      }
      if(candidate&&r>=1)break;
    }
    return candidate;
  };
  const data={entry,search};
  cache.set(w,data);
  return data;
}

export function alleyRoute(w,from,to){
  if(w.profile!=="survey"&&!w.fine)throw Error("Fine search not enabled for this map");
  const {entry,search}=graph(w);
  const a=entry(from),b=entry(to);
  if(!a||!b)return [];
  const path=search.find(a.id,b.id).reverse();
  if(!path.length)return [];
  const out=[from.slice()];
  for(let i=0;i<path.length;){
    let j=i;
    for(let t=i+1;t<Math.min(i+6,path.length);t++){
      const d=Math.min(path[t].free,margin(w,...out.at(-1),null));
      if(!open(w,out.at(-1),path[t].p,Math.min(.96,d*.82)))break;
      j=t;
    }
    if(distance(out.at(-1),path[j].p)>.01)out.push(path[j].p);
    i=j+1;
  }
  if(distance(out.at(-1),to)<.1&&out.length>1)out.pop();
  out.push(to.slice());
  return out;
}

export function prepareAlley(s){
  if(s.pathId!==s.goalId||!s.path?.length||s.time-(s.plannedAt||0)>4.8&&s.idle>.65){
    s.path=alleyRoute(s.w,s.p,s.goal);
    s.pathId=s.goalId;
    s.pointer=0;s.plannedAt=s.time;
  }
  return s.path.length>0;
}

export function withAlleys(run){
  const {s,tick}=run;
  run.tick=()=>{
    if(s.status!=="flying")return;
    if(s.frame%6===0&&["geo","guided","guard"].includes(run.mode)&&!prepareAlley(s)){
      s.status=run.last="unreachable";run.failed++;
      run.event("无法规划",{speed:norm(s.v)});
      return;
    }
    tick();
  };
  return run;
}
