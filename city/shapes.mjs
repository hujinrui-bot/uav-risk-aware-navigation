import * as T from "three";

export const pi=Math.PI, tau=2*pi;
export const vec=a=>new T.Vector3(...a);
export function canvasTexture(width,height,paint) {
  const c=document.createElement("canvas");
  c.width=width;c.height=height;
  paint(c.getContext("2d"),width,height);
  const texture=new T.CanvasTexture(c);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
export function mesh(group,geo,material,cast=true) {
  const m=new T.Mesh(geo,material);
  m.castShadow=cast;
  m.receiveShadow=true;
  group.add(m);
  return m;
}

// Batch repeating city details by primitive, including pillars, trees and rails.
export function kit(group) {
  const shapes={
    box:new T.BoxGeometry(),
    post:new T.CylinderGeometry(1,1,1,10),
    disc:new T.CylinderGeometry(1,1,1,80),
    leaf:new T.DodecahedronGeometry(1,0),
    ball:new T.SphereGeometry(1,16,10)
  };
  const batches={}, dummy=new T.Object3D(),up=new T.Vector3(0,1,0);
  function add(key,p,scale,col,rot=0) {
    dummy.position.set(...p);
    dummy.scale.set(...scale);
    if(typeof rot==="number")dummy.rotation.set(0,rot,0);
    else dummy.quaternion.copy(rot);
    dummy.updateMatrix();
    (batches[key]??=[]).push([dummy.matrix.clone(),new T.Color(col)]);
  }
  const post=(p,r,h,c,full=false)=>add(full?"disc":"post",p,[r,h,r],c);
  const box=(p,s,c,rot)=>add("box",p,s,c,rot);
  function rod(a,b,r,c) {
    const v=vec(b).sub(vec(a)),l=v.length();
    if(l<.0001)return;
    add("post",vec(a).lerp(vec(b),.5).toArray(),[r,l,r],c,new T.Quaternion().setFromUnitVectors(up,v.normalize()));
  }
  const ball=(p,s,c)=>add("ball",p,s,c);
  function sign(label,p,w,h,yaw,bg="#143d3d",fg="#ffe499",vertical=false) {
    const map=canvasTexture(vertical?192:1024,vertical?640:256,(c,x,y)=>{
      c.fillStyle=bg;c.fillRect(0,0,x,y);
      c.strokeStyle=fg;c.lineWidth=7;c.strokeRect(7,7,x-14,y-14);
      c.textAlign="center";c.textBaseline="middle";
      c.fillStyle=fg;c.font="bold "+(vertical?154:Math.min(174,900/label.length))+"px KaiTi, STKaiti, serif";
      if(vertical)Array.from(label).forEach((ch,i)=>c.fillText(ch,x/2,(i+.55)*y/label.length));
      else c.fillText(label,x/2,y*.54);
    });
    const m=mesh(group,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map}));
    m.rotation.y=yaw;m.position.set(...p);
  }
  function finish() {
    const mat=new T.MeshLambertMaterial();
    for(const [key,rows] of Object.entries(batches)){
      const m=new T.InstancedMesh(shapes[key],mat,rows.length);
      rows.forEach(([v,col],i)=>{m.setMatrixAt(i,v);m.setColorAt(i,col)});
      m.castShadow=true;m.receiveShadow=true;
      group.add(m);
    }
  }
  return {group,add,box,rod,ball,post,sign,finish};
}
