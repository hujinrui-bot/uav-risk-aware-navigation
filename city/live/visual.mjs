import * as T from "three";
import {kit,mesh,pi,vec,canvasTexture} from "../shapes.mjs";
import {textures,prepareSurfaces,materialTexture} from "../surfaces.mjs";
import {cinema} from "../cinema.mjs";
import {architecture} from "../architecture.mjs";
import {yellowCrane,theatre,galaxy} from "../landmarks.mjs";
import {ground,moving,tree as plantTree} from "./scene.mjs";
import {scatter,skyline,horizon} from "./landscape.mjs";
import {random,norm} from "../world.mjs";
import {vehicle} from "./vehicles.mjs";
import {walker} from "./walkers.mjs";
import {furnish} from "./furniture.mjs";
import {river,roofline} from "./waterfront.mjs";
import {bank} from "./districts.mjs";
import oak from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/oak_color.png";
import ash from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/ash_color.png";
import aspen from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/aspen_color.png";
import pine from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/pine_color.png";
import willow from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/willow_color_1k.jpg";
import willowN from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/willow_normal_1k.jpg";
import bark from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/oak_color_1k.jpg";
import barkN from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/oak_normal_1k.jpg";
import barkR from "../node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/oak_roughness_1k.jpg";

const cached={};
async function resources(){
  await Promise.all([prepareSurfaces(),...Object.entries({oak,ash,bark,barkN,barkR,aspen,pine,willow,willowN}).map(async ([id,url])=>{
    if(cached[id])return;
    const map=await materialTexture(url);
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.colorSpace=id.endsWith("N")||id==="barkR"?T.NoColorSpace:T.SRGBColorSpace;
    map.anisotropy=8;map.userData.shared=true;
    cached[id]=map;
  })]);
}

function vegetation(w,group,quality) {
  // Branch geometry and the radii of every leaf cluster come directly from
  // the collision scene. Use fixed foliage across the entire arena (no LOD pop).
  const woods=[[],[]],leaves=[[],[],[],[]];
  let barkId=0;
  const up=new T.Vector3(0,1,0);
  const dummy=new T.Object3D();
  const limb=(a,b,r,tint)=>{
    const d=vec(b).sub(vec(a));
    dummy.position.copy(vec(a)).lerp(vec(b),.5);
    dummy.scale.set(r,d.length(),r);
    dummy.quaternion.setFromUnitVectors(up,d.normalize());
    dummy.updateMatrix();woods[barkId].push([dummy.matrix.clone(),tint]);
  };
  const outer={...w,solids:[],cells:new Map(),trees:[]};
  const edge=random(w.seed+481);
  for(let i=0;i<(w.kind==="forest"?252:55);i++){
    const a=edge()*pi*2;
    const d=1.11+edge()*.51,r=d/Math.max(Math.abs(Math.sin(a)),Math.abs(Math.cos(a)));
    const x=101*Math.sin(a)*r,z=61*Math.cos(a)*r;
    if(w.kind==="street"&&Math.abs(z)<20)continue;
    if(w.river&&z<bank(w,x)&&z>-92)continue;
    plantTree(outer,x,z,9+edge()*11,Math.floor(edge()*1e8));
  }
  for(const tree of [...w.trees,...outer.trees]){
    const far=Math.abs(tree.x)>100||Math.abs(tree.z)>60;
    const rng=random(tree.seed);
    const leafType=w.profile==="district"?tree.seed%(w.kind==="forest"?4:3):tree.seed%2;
    barkId=Number(w.profile==="district"&&tree.seed%7<3);
    const hue=tree.seed%15===0?.073:.137+rng()*.127;
    const base=new T.Color().setHSL(leafType===3?.24:hue,.46,.50+rng()*.25,T.SRGBColorSpace);
    const twig=random(tree.seed+491);
    for(const o of tree.parts){
      if(o.type==="limb") {
        const tint=new T.Color(.54,.48,.41).multiplyScalar(.68+.62*(tree.seed%11)/10);
        const main=tree.parts[0]===o;
        if(!far){
          const mid=vec(o.a).lerp(vec(o.b),.54);
          const side=new T.Vector3(-o.dz,0,o.dx).normalize().multiplyScalar(o.r*.29);
          mid.add(side);
          limb(o.a,mid.toArray(),o.r,tint);
          limb(mid.toArray(),o.b,o.r*.79,tint);
          if(w.profile==="district"&&!main){
            // The finer bifurcations stay close to the major branch; no
            // independently animated mesh may sweep across a flight gap.
            for(const sign of [-1,1]){
              const baseBranch=vec(o.a).lerp(vec(o.b),.4+twig()*.26);
              const fork=vec(o.b).lerp(baseBranch,.13+twig()*.3);
              fork.x+=sign*o.dz*.27;fork.z-=sign*o.dx*.27;
              fork.y-=o.dy*(.04+twig()*.16);
              limb(baseBranch.toArray(),fork.toArray(),o.r*.42,tint);
              const tip=fork.clone().lerp(vec(o.b),.68);
              tip.y+=.16;
              limb(fork.toArray(),tip.toArray(),o.r*.28,tint);
            }
          }
          if(main)for(let j=0;j<6;j++){
            const a=j*pi/3+rng()*.44;
            const x=tree.x+o.r*(2+1.3*rng())*Math.cos(a),z=tree.z+o.r*2.7*Math.sin(a);
            limb([tree.x,tree.y+o.r*1.8,tree.z],[x,ground(w,x,z)-.061,z],o.r*.42,tint);
          }
        }else limb(o.a,o.b,o.r,tint);
        continue;
      }
      const n=far?(quality===0?5:9):quality===0?20:quality===1?33:53;
      for(let i=0;i<n;i++){
        const angle=rng()*2*pi,vertical=rng()*1.88-.94;
        const rad=Math.sqrt(1-vertical**2);
        const u=Math.cos(angle)*rad,v=Math.sin(angle)*rad;
        const scale=.12+.51*rng();
        const size=(far?1.16:(.62+.31*rng()))*o.rx;
        const a=[o.x,o.y,o.z],p=[o.x+u*o.rx*scale,o.y+vertical*o.ry*scale,o.z+v*o.rz*scale];
        if(!far&&i%4===0){
          const y=tree.y+(o.y-tree.y)*.82;
          const t=[o.x*.68+tree.x*.32,y,o.z*.68+tree.z*.32];
          limb(i%8===0?a:t,p,.037,new T.Color(.39,.35,.31));
        }
        dummy.position.set(...p);
        dummy.scale.set(size*1.14,size*1.27,size);
        dummy.rotation.set(-vertical*.9,pi/2-angle+(rng()-.5)*.95,rng()*pi,"YXZ");
        dummy.updateMatrix();
        const col=base.clone().multiplyScalar(1.26+vertical*.65+rng()*.55);
        leaves[leafType].push([dummy.matrix.clone(),col]);
      }
    }
  }
  function batch(geo,mat,rows,cast=true) {
    const m=new T.InstancedMesh(geo,mat,rows.length);
    rows.forEach(([a,c],i)=>{m.setMatrixAt(i,a);m.setColorAt(i,c)});
    m.receiveShadow=true;m.castShadow=cast;group.add(m);
    return m;
  }
  for(const map of [cached.bark,cached.barkN,cached.barkR])map.repeat.set(1.6,2.3);
  const material=new T.MeshStandardMaterial({map:cached.bark,roughness:.98,
    normalMap:quality?cached.barkN:null,normalScale:new T.Vector2(.77,.77),roughnessMap:cached.barkR});
  batch(new T.CylinderGeometry(.62,1,1,quality?10:6),material,woods[0]);
  if(woods[1].length){
    for(const map of [cached.willow,cached.willowN])map.repeat.set(1.1,2.2);
    const mat=new T.MeshStandardMaterial({map:cached.willow,roughness:.91,normalMap:quality?cached.willowN:null});
    batch(new T.CylinderGeometry(.66,1,1,quality?10:6),mat,woods[1]);
  }
  for(let i=0;i<leaves.length;i++){
    if(!leaves[i].length)continue;
    const map=[cached.oak,cached.ash,cached.aspen,cached.pine][i];
    const mat=new T.MeshLambertMaterial({map,alphaTest:.30,side:T.DoubleSide});
    mat.alphaToCoverage=quality===2;
    mat.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",
        "outgoingLight+=diffuseColor.rgb*vec3(.17,.22,.08);\n#include <opaque_fragment>");
    };
    batch(new T.PlaneGeometry(),mat,leaves[i]);
  }
  const litter=[];
  const rng=random(w.seed);
  for(let i=0;i<(w.kind==="forest"?7400:1850);i++){
    const tree=w.trees[Math.floor(rng()*w.trees.length)];
    if(!tree)break;
    const x=tree.x+10*(rng()-.5),z=tree.z+10*(rng()-.5),size=.065+.16*rng();
    dummy.position.set(x,ground(w,x,z)+.019,z);
    dummy.rotation.set(-pi/2+.04*rng(),0,rng()*pi);
    dummy.scale.set(size*.51,size,.1);
    dummy.updateMatrix();
    litter.push([dummy.matrix.clone(),new T.Color().setHSL(.069+.13*rng(),.48,.22+.23*rng(),T.SRGBColorSpace)]);
  }
  batch(new T.CircleGeometry(1,5),new T.MeshLambertMaterial({side:T.DoubleSide}),litter,false);
}

function floor(w,group,quality) {
  const k=quality===2?3072:1536;
  const map=canvasTexture(k,k,(c,n)=>{
    c.scale(n/242,n/242);c.translate(121,121);
    c.fillStyle=w.kind==="forest"?"black":"#00ff00";
    c.fillRect(-122,-122,244,244);
    if(w.lines){
      c.lineJoin="round";
      for(const {path,width} of w.lines){
        c.lineWidth=width;c.strokeStyle="#eb1300";c.beginPath();
        for(const [x,z] of path)c.lineTo(x,z);
        c.stroke();
      }
    }
    for(const r of w.roads) {
      c.fillStyle=r.walk?"#00ff00":"red";
      c.fillRect(r.x-r.rx,r.z-r.rz,r.rx*2,r.rz*2);
      if(r.walk)continue;
      c.save();c.translate(r.x,r.z);
      if(r.rz>r.rx)c.rotate(pi/2);
      c.strokeStyle="#eeeefa";c.lineWidth=.14;
      for(const m of [-1,1]){
        const z=m*(Math.min(r.rx,r.rz)-.57);
        c.beginPath();c.moveTo(-121,z);c.lineTo(121,z);c.stroke();
      }
      c.setLineDash([3,4]);c.lineWidth=.19;
      c.beginPath();c.moveTo(-121,0);c.lineTo(121,0);c.stroke();
      c.restore();
    }
    for(const r of w.roads.slice(1))for(const sign of [-1,1]){
      if(r.walk||r.rx>r.rz||w.island?.outer)continue;
      c.fillStyle="white";
      const z=w.roads[0].z+sign*(w.roads[0].rz+4.1);
      for(let j=-5;j<=5;j++)c.fillRect(r.x+j-.2,z-1.4,.48,2.8);
    }
    if(w.island){
      const {x,z,r}=w.island;
      c.setLineDash([]);c.fillStyle="red";c.beginPath();c.arc(x,z,w.island.outer||r+6,0,2*pi);c.fill();
      c.fillStyle="black";c.beginPath();c.arc(x,z,r,0,2*pi);c.fill();
      c.strokeStyle="white";c.lineWidth=.22;c.stroke();
      c.setLineDash([2.5,3.4]);c.beginPath();c.arc(x,z,r+3.5,0,2*pi);c.stroke();
      if(w.island.outer){
        c.beginPath();c.arc(x,z,r+7.2,0,2*pi);c.stroke();c.setLineDash([]);
        for(let j=0;j<4;j++){
          c.save();c.rotate(j*pi/2);
          c.fillStyle="white";
          for(let i=-9;i<10;i++)c.fillRect(r+14,i,3.8,.46);
          for(let i=-8;i<9;i+=4){
            c.fillRect(r+23,i-.09,4.6,.18);
            c.lineWidth=.35;
            const u=i<0?r+27.6:r+23,sign=i<0?1:-1;
            c.beginPath();c.moveTo(u-1.51*sign,i-.54);c.lineTo(u,i);c.lineTo(u-1.51*sign,i+.54);c.stroke();
          }
          c.restore();
        }
      }
    }
  });
  map.colorSpace=T.NoColorSpace;
  const ao=canvasTexture(1536,1536,(c,n)=>{
    c.scale(n/242,n/242);c.translate(121,121);c.fillStyle="#fff";c.fillRect(-121,-121,242,242);
    for(const tree of w.trees){
      const {x,z}=tree,r=tree.h*.49;
      const g=c.createRadialGradient(x,z,.07,x,z,r);
      g.addColorStop(0,"#080904ed");g.addColorStop(.28,"#18171382");g.addColorStop(1,"#20221800");
      c.fillStyle=g;c.fillRect(x-r,z-r,r*2,r*2);
    }
    for(const b of [...w.buildings,...w.cars]){
      if(b.rings){
        c.beginPath();
        for(const ring of b.rings){
          c.moveTo(...ring[0]);for(const p of ring.slice(1))c.lineTo(...p);
          c.closePath();
        }
        c.lineJoin="round";
        for(const width of [6,4,2,1,.54]){
          c.strokeStyle="#0d181a36";c.lineWidth=width;c.stroke();
        }
        continue;
      }
      for(let r=.25;r<4;r+=.5){
        c.fillStyle="#10121224";c.fillRect(b.x-b.rx-r,b.z-b.rz-r,b.rx*2+2*r,b.rz*2+2*r);
      }
    }
    for(const o of w.solids){
      if(o.kind!=="lamp"||o.type!=="limb"||o.dy<4)continue;
      const g=c.createRadialGradient(o.x,o.z,0,o.x,o.z,.95);
      g.addColorStop(0,"#171714d9");g.addColorStop(1,"#13191800");
      c.fillStyle=g;c.fillRect(o.x-1,o.z-1,2,2);
    }
  });
  ao.colorSpace=T.NoColorSpace;
  const mat=new T.MeshStandardMaterial({roughness:.85,metalness:.02});
  mat.userData.local=[map,ao];
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{uMat:{value:map},uGrass:{value:textures.turf},uEarth:{value:textures.earth},
      uPaving:{value:textures.pavement},uAsphalt:{value:textures.asphalt},uAO:{value:ao},
      uEarthN:{value:textures.earthN},uAsphaltN:{value:textures.asphaltN},uPavingN:{value:textures.pavementN}});
    s.vertexShader="varying vec3 vP;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvP=position;");
    s.fragmentShader="varying vec3 vP;uniform sampler2D uMat,uEarth,uGrass,uPaving,uAsphalt,uAO,uEarthN,uAsphaltN,uPavingN;\n"+s.fragmentShader
    .replace("#include <map_fragment>",`
      vec2 loc=vP.xz, tex=loc*vec2(1.,-1.)/242.+.5;
      vec3 types=texture2D(uMat,tex).rgb;
      float ao=texture2D(uAO,tex).r;
      vec3 a=texture2D(uAsphalt,loc*.098).rgb;
      vec3 tiles=texture2D(uPaving,loc*.21).rgb;
      vec3 grass=texture2D(uGrass,loc*.23).rgb;
      vec3 dirt=texture2D(uEarth,loc*.22).rgb;
      vec3 patches=texture2D(uEarth,loc*.018).rgb;
      float noise=patches.g*.75+texture2D(uGrass,loc*.039).g*.26;
      float road=max(types.r,types.g);
      float pool=texture2D(uEarth,loc*.038+vec2(.8,.34)).r;
      float wet=smoothstep(.345,.457,pool*.45+noise+tiles.r*.037+a.g*.04)*road*(1.-types.b);
      vec3 bed=mix(dirt*.54,grass*vec3(.42,.74,.42),smoothstep(.107,.295,noise*ao));
      vec3 street=mix(tiles*vec3(.65,.68,.69),a*.44,types.r);
      diffuseColor.rgb=mix(bed,street,road)*ao*(.93-.26*wet);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.58,.58,.54),types.b*.92);
    `)
    .replace("#include <normal_fragment_maps>",`
      vec2 dn=mix(texture2D(uEarthN,loc*.22).rg,mix(texture2D(uPavingN,loc*.21).rg,
        texture2D(uAsphaltN,loc*.098).rg,types.r),road)*2.-1.;
      normal=normalize(normal+mat3(viewMatrix)*vec3(dn.x,0.,dn.y)*mix(.51,.02,wet));
    `)
    .replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor=mix(.86,.185,wet);")
    .replace("#include <opaque_fragment>","#include <opaque_fragment>\ngl_FragColor.a=1.-wet*.68;");
  };
  const geo=new T.PlaneGeometry(242,242,210,210);geo.rotateX(-pi/2);
  const a=geo.attributes.position;
  for(let i=0;i<a.count;i++)a.setY(i,ground(w,a.getX(i),a.getZ(i)));
  geo.computeVertexNormals();mesh(group,geo,mat,false);
}

function city(w,k) {
  const buildings=w.buildings.map(o=>{
    const {x,z,rx,rz}=o,top=o.y+o.ry;
    const r=[[x-rx,z-rz],[x+rx,z-rz],[x+rx,z+rz],[x-rx,z+rz]];
    return {x,z,low:o.y-o.ry,y:0,h:top,top,rings:o.rings||[r],variant:o.variant,mall:w.id==="tiandi"&&z>0,design:o.design,rowHouse:o.rowHouse};
  });
  if(w.passages)for(const o of w.solids){
    if(o.kind!=="portal")continue;
    const {x,z,rx,rz,ry,y}=o,low=y-ry,top=y+ry;
    const rings=[[[x-rx,z-rz],[x+rx,z-rz],[x+rx,z+rz],[x-rx,z+rz]]];
    buildings.push({x,z,low,y:low,h:top-low,top,rings,variant:o.variant,design:o.design,rowHouse:true,portal:true});
  }
  buildings.push(...skyline(w));
  architecture({buildings,site:{id:w.id},gates:[{x:0,z:0},{x:80,z:0},{x:-80,z:0}],ground:(x,z)=>ground(w,x,z)},k);
  for(const o of w.solids){
    if(o.kind!=="lamp")continue;
    if(o.type==="limb")k.rod(o.a,o.b,o.r,0x344044);
    else{
      k.box([o.x,o.y,o.z],[o.rx*2,o.ry*2,o.rz*2],0x364247);
      k.box([o.x,o.y-.11,o.z],[o.rx*1.8,.024,o.rz*1.7],0xffefca);
    }
  }
  for(const r of w.roads) {
    if(r.walk)continue;
    for(const side of [-1,1]){
      if(r.rx>r.rz) {
        for(let i=-99;i<100;i+=2){
          if(w.roads.some(q=>q.rz>q.rx&&Math.abs(q.x-i)<q.rx+1))continue;
          if(w.island?.outer&&Math.abs(i)<w.island.outer)continue;
          const z=r.z+side*r.rz;
          k.box([i,ground(w,i,z)+.065,z],[1.99,.14,.29],0x978f7e);
        }
      }else for(let z=-59;z<60;z+=2){
        if(Math.abs(z-w.roads[0].z)<w.roads[0].rz+1||w.island?.outer&&Math.abs(z)<w.island.outer)continue;
        const x=r.x+r.rx*side;
        k.box([x,ground(w,x,z)+.065,z],[.29,.14,1.99],0x9c998f);
      }
    }
  }
}


export async function liveView(canvas) {
  const renderer=new T.WebGLRenderer({canvas,powerPreference:"high-performance",antialias:false});
  await resources();
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(66,1,.076,900);
  const sun=new T.DirectionalLight(0xffe4b7,3.21);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-124,right:124,top:124,bottom:-124,near:3,far:580});
  sun.shadow.bias=-.000072;sun.shadow.normalBias=.055;
  const sky=new T.HemisphereLight(0xd6ebff,0xf8dcbe,1.55);
  scene.add(sun,sun.target,sky);
  scene.environment=textures.sky;scene.environmentIntensity=.56;
  scene.fog=new T.FogExp2(0xcbc7c0,.0055);
  renderer.shadowMap.enabled=true;renderer.shadowMap.autoUpdate=false;renderer.shadowMap.type=T.PCFSoftShadowMap;
  let level=1,group=null,dynamic=[],barricade=null,riverTime=null,fx=cinema(renderer,scene,camera,false);
  function resize(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width||!height)return;
    renderer.setPixelRatio([.7,1,Math.min(1.35,devicePixelRatio)][level]);
    renderer.setSize(width,height,false);
    camera.aspect=width/height;
    camera.fov=camera.aspect<.92?80:66;
    camera.updateProjectionMatrix();
    fx.resize(canvas.width,canvas.height);
  }
  function load(w,quality=1){
    if(group){
      scene.remove(group);
      group.traverse(m=>{
        if(!m.isMesh)return;
        m.geometry.dispose();
        if(m.isInstancedMesh)m.dispose();
        const mat=m.material;
        for(const t of [...(mat.userData.local||[]),...(mat.userData.localMaps||[]),mat.map]){
          if(t&&!t.userData.shared)t.dispose();
        }
        mat.dispose();
      });
    }
    level=quality;
    fx.setQuality(level);
    const forest=w.kind==="forest";
    fx.lightDir.set(forest?-.9:-.6,forest?.78:1.15,forest?-.54:-.41).normalize();
    sun.position.copy(fx.lightDir).multiplyScalar(260);
    sun.intensity=forest?3.65:1.83;sky.intensity=forest?1.64:2.06;
    scene.fog.color.setHex(forest?0xcfcabd:0xbac5ca);
    scene.fog.density=forest?.0051:.00475;
    if(sun.shadow.map)sun.shadow.map.dispose();
    sun.shadow.map=null;
    sun.shadow.mapSize.setScalar([1024,2048,4096][level]);
    group=new T.Group();
    const k=kit(group);
    horizon(w,group);floor(w,group,level);vegetation(w,group,level);scatter(w,group,level);city(w,k);
    barricade=furnish(w,k,quality);
    riverTime=river(w,k);
    roofline(w,k);
    for(const o of w.cars){
      const car=vehicle(o);
      car.position.set(o.x,ground(w,o.x,o.z)+.85,o.z);
      car.rotation.y=o.z>(w.roads[0]?.z||0)?pi:0;
      group.add(car);
    }
    dynamic=w.movers.map(o=>{
      const m=o.kind==="pedestrian"?walker(o):vehicle(o);
      m.traverse(child=>{child.castShadow=false});
      const shadow=mesh(group,new T.CircleGeometry(1,20),new T.MeshBasicMaterial({color:0x121821,transparent:true,opacity:.32,depthWrite:false}),false);
      shadow.scale.set(o.rx,o.rz,1);shadow.rotation.x=-pi/2;
      group.add(m);
      return {o,m,shadow};
    });
    k.finish();
    if(w.id!=="tiandi"&&w.id!=="lanes"&&!w.island?.outer){
      const landmark=new T.Group(),key=kit(landmark);
      ({tower:yellowCrane,han:theatre,plaza:galaxy})[w.id](key);
      key.finish();
      const a=w.angle,[x,z]=w.center;
      landmark.position.set(-x*Math.cos(a)-z*Math.sin(a),forest?5:0,x*Math.sin(a)-z*Math.cos(a));
      landmark.rotation.y=a;
      group.add(landmark);
    }
    scene.add(group);renderer.shadowMap.needsUpdate=true;resize();
  }
  let angles=[0,0];
  function draw(s){
    if(barricade&&barricade.visible!==s.w.closed){
      barricade.visible=s.w.closed;renderer.shadowMap.needsUpdate=true;
    }
    if(riverTime)riverTime.value=s.time;
    for(const {o,m,shadow} of dynamic){
      const a=moving(s.w,o,s.time);
      m.position.set(a.x,a.y,a.z);
      if(m.userData.animate)m.userData.animate(a,s.time);
      else m.rotation.y=o.kind==="traffic"?Math.atan2(o.a[1]-o.b[1],o.b[0]-o.a[0]):Math.atan2(-a.vz,a.vx);
      shadow.position.set(a.x,ground(s.w,a.x,a.z)+.028,a.z);
    }
    camera.position.set(...s.p);
    // Small residual vibration of a damped camera mount driven by the
    // acceleration demand. It vanishes at rest and never affects the state.
    const response=Math.min(1,norm(s.a)/9.81);
    const flex=response*.0016*Math.sin(2*pi*12.7*s.time);
    const yaw=s.yaw+angles[0];
    camera.rotation.set(-.078-s.pitch*.34+angles[1]+flex,-pi/2-yaw,-s.roll*.52+flex*.52,"YXZ");
    fx.render();
  }
  return {draw,load,resize,angles,renderer};
}
