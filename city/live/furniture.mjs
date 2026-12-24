import * as T from "three";
import props from "../textures/props.json";
import {textures} from "../surfaces.mjs";
import {kit,mesh,pi,vec} from "../shapes.mjs";
import {ground} from "./scene.mjs";
import {planting} from "./beds.mjs";

// Decimated CC0 geometry keeps UV seams and fits its collision envelope.
function scans(w,group,quality){
  const batches=new Map(),dummy=new T.Object3D(),axis=new T.Vector3(1,0,0);
  const add=(key,variant,tint)=>{
    const id=key+variant;
    if(!batches.has(id))batches.set(id,{key,variant,items:[]});
    dummy.updateMatrix();
    batches.get(id).items.push([dummy.matrix.clone(),new T.Color().setScalar(tint)]);
  };
  for(const o of w.solids){
    const {x,y,z,rx,ry,rz}=o;
    dummy.rotation.set(0,0,0);
    dummy.position.set(x,y,z);
    dummy.scale.set(rx*2,ry*2,rz*2);
    const tone=.77+(o.id%12)*.032;
    if(o.kind==="boulder"){
      dummy.rotation.y=o.id%2*pi;
      add("rocks",Math.floor(o.variant*props.rocks.length),tone);
    }else if(o.kind==="log"&&o.ends){
      const [a,b]=o.ends.map(vec),dir=b.clone().sub(a);
      dummy.position.copy(a).lerp(b,.5);
      dummy.scale.set(dir.length(),.57,.57);
      dummy.quaternion.setFromUnitVectors(axis,dir.normalize());
      dummy.rotateX(o.id*.74);
      add("trunk",0,tone);
    }else if(o.kind==="stump"){
      dummy.rotation.y=o.id%2*pi;
      add("stump",0,tone);
    }else if(o.kind==="bench"){
      dummy.rotation.y=z>0?0:pi;
      dummy.position.y+=.08;
      dummy.scale.set(Math.min(2.02,2*rx),.88,.71);
      add("bench",0,tone);
    }else if(o.kind==="divider"||o.kind==="planter"){
      const n=Math.ceil(rx/1.07);
      const green=o.kind==="planter";
      if(green)dummy.position.y=y-ry*.39;
      for(let i=0;i<n;i++){
        dummy.position.x=x-rx+(i+.5)*2*rx/n;
        dummy.scale.set(2*rx/n-.04,ry*(green?1.18:1.92),rz*1.93);
        add(o.kind,0,tone);
      }
    }
  }
  for(const {key,variant,items} of batches.values()){
    const {pos,uv,idx}=props[key][variant];
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));
    geo.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);geo.computeVertexNormals();
    const material=new T.MeshStandardMaterial({map:textures[key],normalMap:quality?textures[key+"N"]:null,
      normalScale:new T.Vector2(.67,.67),side:T.DoubleSide,roughness:.89});
    const batch=new T.InstancedMesh(geo,material,items.length);
    items.forEach(([matrix,color],i)=>{batch.setMatrixAt(i,matrix);batch.setColorAt(i,color)});
    batch.castShadow=true;batch.receiveShadow=true;group.add(batch);
  }
}

function storefront(k,o){
  const {x,y,z,rx,ry,rz,kind}=o,top=y+ry;
  const {box,post}=k;
  const frame=0x373934,wood=0x986b46,ivory=0xebdfc0;
  const shelter=kind==="shelter",market=kind==="kiosk";
  const weave=shelter?0x294653:[0x943b31,0x395c53,0x636153,0x916e42][o.id%4];
  for(const a of [-1,1])for(const b of [-1,1])post([x+a*(rx-.2),y,z+b*(rz-.21)],.07,ry*2,frame);
  box([x,top-.17,z],[rx*2,.22,rz*2],weave);
  if(shelter){
    const rear=z+Math.sign(z)*(rz-.14);
    box([x,y-.18,rear],[rx*2,.13+ry*1.67,.12],0x3d5961);
    for(let i=0;i<4;i++){
      const u=x+rx*(-.75+.5*i);
      box([u,y,rear-Math.sign(z)*.08],[rx*.46,ry*1.26,.06],i%2?0xb8beb0:0x396762);
      box([u,.54,z],[1.84,.12,.49],wood);
      for(const j of [-.73,.73])box([u+j,.27,z],[.06,.54,.32],frame);
      for(let r=0;r<9;r++)box([u,y+.84-r*.18,rear-Math.sign(z)*.12],[rx*.37,.037,.025],r%3===0?0xb57e45:0x415a62);
    }
    const side=Math.sign(z);
    k.sign("光 谷 广 场   ·   公 交", [x,top-.38,z-side*(rz-.015)],6,.51,side<0?0:pi,"#354d4f","#faf2cf");
    return;
  }
  const rows=12;
  for(let j=0;j<rows;j++){
    const u=x-rx+(j+.5)*rx*2/rows;
    box([u,top-.05,z],[rx*2/rows,.081,rz*1.95],j%2?ivory:weave);
    for(const sign of [-1,1])box([u,top-.28,z+sign*(rz-.05)],[rx*2/rows,.48,.08],j%2?ivory:weave);
  }
  box([x,.53,z],[rx*1.89,1.1,rz*1.77],wood);
  box([x,1.12,z],[rx*1.96,.09,rz*1.84],ivory);
  for(let i=-1;i<=1;i++){
    box([x,1.52+i*.45,z],[rx*1.79,.059,rz*.69],wood);
    for(let j=0;j<16;j++){
      const a=x+rx*(j/9-.83);
      const h=.22+.12*Math.cos(j*3+i);
      post([a,1.54+h/2+i*.45,z],.082,h,[0xbdb886,0x665437,0xc16137,0x805042][(j+1+i)%4]);
    }
  }
  if(market)for(const s of [-1,1]){
    const t=z+s*(rz-.06);
    k.sign(o.id%2?"江 城 茶 饮":"街 角 书 屋",[x,top-.77,t],3.4,.63,s>0?0:pi,"#423831","#ffe5b5");
  }
}

function cityItems(w,k){
  const {box,rod,post,ball}=k;
  const metal=0x434943,brass=0xc3976b,wood=0x795b49;
  for(const o of w.solids){
    const {x,y,z,rx,ry,rz,kind}=o;
    if(kind==="lantern"){
      post([x,y,z],.088,ry*2,metal);
      post([x,.32,z],.154,.75,metal);
      for(const a of [.68,.78,4.18,4.25])post([x,a,z],.136,.052,brass);
    }else if(kind==="fixture"){
      const fancy=w.id==="han"||w.id==="lanes";
      if(fancy){
        post([x,y,z],.249,.56,0xf1d8ab);
        for(let i=0;i<6;i++)post([x+.241*Math.cos(i*pi/3),y,z+.241*Math.sin(i*pi/3)],.017,.61,metal);
        post([x,y+.30,z],.34,.070,metal);
        post([x,y+.366,z],.24,.087,metal);
        post([x,y-.31,z],.28,.08,metal);
        ball([x,y+.42,z],[.062,.061,.062],brass);
      }else{
        post([x,y,z],.083,.83,metal);
        post([x,y+.31,z],.34,.131,metal,true);
        post([x,y+.24,z],.31,.04,0xffebc8,true);
      }
    }else if(kind==="directory"){
      const major=rz>rx;
      const angle=major?pi/2:0;
      const size=Math.max(rx,rz)*1.93;
      box([x,y,z],[size,ry*2,.34],0x273535,angle);
      box([x,y+ry*.78,z],[size,.08,.36],brass,angle);
      const face=(u,level,side)=>[x+(major?side*.181:u),y+level,z+(major?-u:side*.181)];
      for(const side of [-1,1]){
        for(let i=0;i<10;i++){
          box(face(0,ry*.38-i*ry*.095,side),[size*(i%3?.52:.8),.025,.013],i%3?0xc6c8b8:brass,angle);
        }
        k.sign("导 览",[...face(0,ry*.615,side)],size*.94,.32,angle+(side<0?pi:0),"#213231","#eedcb7");
      }
    }else if(kind==="planter"){
      box([x,y+.12*ry,z],[rx*1.92,.06,rz*1.81],0x342c23);
    }else if(kind==="kiosk"||kind==="awning"||kind==="shelter"){
      storefront(k,o);
    }else if(kind==="rail"){
      const [a,b]=o.ends;
      post([a[0],.57,a[1]],.066,1.26,metal);
      ball([a[0],1.22,a[1]],[.092,.075,.092],brass);
      for(const v of [.16,.68,1.12])rod([a[0],v,a[1]],[b[0],v,b[1]],v>1?.055:.027,v>1?wood:metal);
      for(let j=1;j<8;j++)post([x-1+j*.25,.58,a[1]+(b[1]-a[1])*j/8],.014,.89,metal);
    }else if(kind==="pier"){
      for(let j=0;j<25;j++)box([x,y,z-rz+(j+.5)*rz*2/25],[rx*2,ry*2,rz*2/25-.017],j%2?0x886c59:wood);
    }else if(kind==="bollard"){
      post([x,y,z],rx,ry*2,metal);
      post([x,y+ry*.72,z],rx*1.1,.065,brass);
    }else if(kind==="bridge"||kind==="arch"){
      box([x,y,z],[rx*2,ry*2,rz*1.86],kind==="arch"?wood:0x426277);
      for(const side of [-1,1]){
        for(const h of [-.96,.96])box([x,y+ry*h,z],[rx*2,.14,rz*2],0xc6bcaa);
        for(let i=-rx;i<=rx;i+=1.46)box([x+i,y,z+side*(rz-.07)],[.069,ry*2,.12],metal);
        box([x,y+.3,z+side*(rz-.07)],[rx*2,.06,.12],0xd4cdb7);
      }
    }
  }
}

function atrium(w,k){
  const {post,rod,box,group}=k;
  const metal=0xb6bab6;
  const r=w.island.r-.91;
  const glass=new T.MeshStandardMaterial({color:0x47707e,metalness:.61,roughness:.17,envMapIntensity:1.68});
  const curtain=mesh(group,new T.CylinderGeometry(15.5,15.5,8.1,104),glass);
  curtain.position.y=4;
  post([0,8.13,0],15.6,.25,metal,true);
  const point=(a,rad,h)=>[Math.cos(a)*rad,h,Math.sin(a)*rad];
  for(let i=0;i<72;i++){
    const a=i*pi/36;
    post(point(a,15.5,4),.066,8.12,0xc2c6c7);
    if(i%6===0){
      post(point(a,r,6.2),.31,12.45,metal);
      rod(point(a,r,8.1),point(a+.15,r+1.6,12.1),.19,metal);
      rod(point(a,r,8.1),point(a-.15,r-1.6,12.1),.19,metal);
    }
    if(i%18===0){
      box(point(a,15.61,3.5),[7.06,1.15,.15],0x364343,pi/2-a);
      k.sign("光 谷 广 场",point(a,15.73,3.5),7,1.07,pi/2-a,"#283b44","#f0d7a1");
    }
  }
  // A scaled interpretation of the central ribbon, over the flight ceiling.
  const steel=new T.MeshStandardMaterial({color:0xe5e8e4,side:T.DoubleSide,roughness:.21,metalness:.91,envMapIntensity:1.86});
  const pos=[];
  function side(a,b){return point(a,r+b*3.4*Math.cos(1.5*a),13.2+2.6*Math.sin(3*a)+b*2.24*Math.sin(1.5*a))}
  for(let i=0;i<210;i++){
    const a=i*pi/105,b=(i+1)*pi/105;
    const p=side(a,-1),q=side(a,1),u=side(b,-1),v=side(b,1);
    pos.push(...p,...q,...v,...p,...v,...u);
    rod(p,q,.054,0xcadddf);
    rod(p,u,.21,metal);rod(q,v,.21,metal);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(pos,3));geo.computeVertexNormals();
  mesh(group,geo,steel);
}

function barricade(w,group){
  const {x,z,width,depth,height}=w.gate;
  const frame=new T.Group(),k=kit(frame);
  const {box,rod,post,sign}=k;
  const iron=0x535854,orange=0xbc501f;
  frame.position.set(x,0,z);
  box([0,height*.5-.21,0],[width-.16,height,depth],0x53605e);
  for(const dir of [-1,1]){
    const u=dir*(width*.5-.07);
    for(let j=0;j<depth;j+=.21)box([u,3.65,j-depth/2],[.068,7.41,.063],0x656d67);
    for(let i=0;i<6;i++){
      const t=depth/6,a=i*t-depth/2;
      post([u,3.85,a],.062,7.75,iron);
      for(let j=0;j<2;j++){
        rod([u,1+j*3,a],[u,4+j*3,a+t],.052,0x9a9b8f);
        rod([u,4+j*3,a],[u,1+j*3,a+t],.052,0x9a9b8f);
      }
      box([u,.7,a+t*.5],[.19,1.31,t-.06],i%2?orange:0xe8e5cd);
    }
    sign("施 工 封 路   ·   请 绕 行",[u+dir*.13,3.37,0],10.29,1.05,dir*pi/2,"#a23d16","#fff4da");
    for(const i of [-1,1])sign("绕 行",[u+dir*.13,2.2,i*(depth*.4)],2.37,.72,dir*pi/2,"#e3b953","#232829");
  }
  k.finish();group.add(frame);frame.visible=w.closed;
  return frame;
}

export function furnish(w,k,quality){
  if(w.profile!=="district")return null;
  scans(w,k.group,quality);
  const beds=w.solids.filter(o=>o.kind==="planter");
  if(beds.length)mesh(k.group,planting(beds,w.seed,quality),
    new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}));
  if(w.kind==="street")cityItems(w,k);
  if(w.island)atrium(w,k);
  return w.gate?barricade(w,k.group):null;
}
