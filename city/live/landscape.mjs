import * as T from "three";
import {bounds,random,contains} from "../world.mjs";
import {textures} from "../surfaces.mjs";
import plants from "../textures/vegetation.json";
import wuhan from "../../docs/city/wuhan.json";
import {ground} from "./scene.mjs";
import {mesh,pi} from "../shapes.mjs";

// Only distant buildings: crop any footprint that overlaps the local test
// area. Neither these footprints nor the artistic terrain guide navigation.
export function skyline(w){
  const site=wuhan.sites.find(site=>site.id===(w.siteId||w.id));
  const [cx,cz]=w.center,c=Math.cos(w.angle),b=Math.sin(w.angle);
  const rng=random(w.seed+59),out=[];
  const transform=([x,z])=>[(x-cx)*c+(z-cz)*b,(z-cz)*c-(x-cx)*b];
  for(const [h0,,...polygons] of site.buildings){
    if(polygons[0].length<3||contains(polygons,0,0))continue;
    const rings=polygons.filter(r=>r.length>=3).map(r=>r.map(transform));
    const {x,z,x0,x1,z0,z1}=bounds(rings[0]);
    if(x0<108&&x1>-108&&z0<69&&z1>-69)continue;
    if(Math.hypot(x,z)>510)continue;
    const size=(x1-x0)*(z1-z0);
    const h=h0===5?3.4*Math.round(1+rng()*3+(size>260?3:0)+(size>1900?4:0)):h0;
    const top=h+ground(w,x,z);
    out.push({x,z,rings,h,low:-3,y:0,top,variant:rng(),distant:true});
  }
  if((w.profile==="district"||w.profile==="survey")&&!["tower","han"].includes(w.id)){
    // Fill missing coverage only outside the flight box. Never turn this
    // procedural facade ring into mapped or navigable geometry.
    const rng=random(w.seed+913);
    for(let k=0;k<4;k++)for(let i=0;i<11;i++){
      const t=(i-5)*23.2+rng()*4,side=k%2?-1:1;
      const x=k<2?t:(135+rng()*38)*side,z=k<2?(88+rng()*25)*side:t;
      const rx=7.5+rng()*2.75,rz=7.9+rng()*2;
      if(out.some(o=>{
        const b=bounds(o.rings[0]);
        return b.x1>x-rx&&b.x0<x+rx&&b.z1>z-rz&&b.z0<z+rz;
      }))continue;
      const h=(w.id==="lanes"?8:18)+rng()*(w.id==="lanes"?17:47);
      out.push({x,z,rings:[[[x-rx,z-rz],[x+rx,z-rz],[x+rx,z+rz],[x-rx,z+rz]]],
        h,low:-3,y:0,top:h,variant:rng(),distant:true,rowHouse:w.id==="lanes",design:i%3});
    }
  }
  return out;
}

export function horizon(w,group){
  const forest=w.kind==="forest";
  const geo=new T.PlaneGeometry(1100,1100,142,142);
  geo.rotateX(-Math.PI/2);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    const t=Math.min(1,Math.max(0,(Math.max(Math.abs(x),Math.abs(z))-113)/49));
    pos.setY(i,ground(w,x,z)-.95+t*(forest?2.8+3.4*Math.sin(x*.045)*Math.cos(z*.034):.20));
  }
  geo.computeVertexNormals();
  const map=(forest?textures.turf:textures.pavement).clone();
  map.userData.shared=false;map.repeat.setScalar(90);map.needsUpdate=true;
  mesh(group,geo,new T.MeshLambertMaterial({map,color:forest?0x757a60:0x7f827f}),false);
}

export function scatter(w,group,quality){
  const forest=w.kind==="forest";
  const rng=random(2019+w.seed);
  const helper=new T.Object3D();
  const color=new T.Color();
  for(const [type,collection] of Object.entries(plants)){
    const fern=type==="fern";
    const mat=new T.MeshLambertMaterial({
      side:T.DoubleSide,map:textures[type],alphaTest:fern?.33:.18,alphaToCoverage:quality===2
    });
    // Light through thin leaves; colour stays tied to the plant atlas.
    mat.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace("#include <opaque_fragment>",
        "outgoingLight+=diffuseColor.rgb*vec3(.38,.47,.29)+vec3(.014,.019,.005);\n#include <opaque_fragment>");
    };
    const count=(forest?(fern?[34,84,149]:[2900,6700,10600]):(fern?[17,28,44]:[390,710,980]))[quality];
    for(const src of collection){
      const geo=new T.BufferGeometry();
      geo.setAttribute("position",new T.Float32BufferAttribute(src.pos,3));
      geo.setAttribute("uv",new T.Float32BufferAttribute(src.uv,2));
      geo.setIndex(src.idx);
      geo.computeVertexNormals();
      const model=new T.InstancedMesh(geo,mat,count);
      const clump=fern?1:forest?12:8;
      let x=0,z=0,n=0;
      for(let i=0;i<count;i++){
        if(i%clump===0){
          const a=w.trees[Math.floor(rng()*w.trees.length)];
          if(!a)break;
          const angle=rng()*2*pi,d=(forest?6:.96)*rng()+.42;
          x=a.x+Math.cos(angle)*d;z=a.z+Math.sin(angle)*d;
        }
        const angle=rng()*2*pi,dist=fern?0:rng()*(forest?1.23:.46);
        const X=x+dist*Math.cos(angle),Z=z+dist*Math.sin(angle);
        const h=fern?.22+.23*rng():.10+rng()**1.29*.24;
        helper.position.set(X,ground(w,X,Z)-.036,Z);
        helper.rotation.set(.04,rng()*2*pi,.025);
        helper.scale.set(h*(fern?1.15:1.93),h,h*1.23);
        helper.updateMatrix();
        model.setMatrixAt(n,helper.matrix);
        const value=.87+rng()*.74;
        model.setColorAt(n++,color.setRGB(value,value*.98,value*.67));
      }
      model.count=n;model.castShadow=false;model.receiveShadow=true;
      group.add(model);
    }
  }
}
