import * as T from "three";
import {random,clamp} from "../world.mjs";

// A single batch of folded leaves, shaded from each root to its tip. The
// storage box, soil and foliage share the existing planter collision volume.
export function planting(boxes,seed,quality){
  const pos=[],colors=[];
  for(const {id,x,y,z,rx,ry,rz} of boxes){
    const rng=random(seed*59+id*23),style=Math.floor(rng()*3);
    const h0=y+ry*.13,plants=Math.ceil(rx*rz*[11,18,23][quality]);
    const bloom=[0xeeb366,0xdb7662,0xf8e7cb,0xb191d7][id%4];
    function vertex(p,c,light){
      pos.push(clamp(p[0],x-rx+.02,x+rx-.02),clamp(p[1],y-ry,y+ry-.01),clamp(p[2],z-rz+.02,z+rz-.02));
      colors.push(c.r*light,c.g*light,c.b*light);
    }
    for(let j=0;j<plants;j++){
      const cx=x+(rng()-.5)*1.8*rx,cz=z+(rng()-.5)*1.44*rz;
      const base=[cx,h0,cz],height=ry*(.4+rng()*.41);
      const leaf=new T.Color().setHSL(.184+.13*rng(),.31+.36*rng(),.28+.15*rng(),T.SRGBColorSpace);
      for(let i=0;i<7+style*3;i++){
        const angle=(i+rng()*.64)*2.399,a=Math.cos(angle),b=Math.sin(angle);
        const length=(.1+.18*rng())*(style===2?1.14:.86);
        const wide=style===2?.02:.044;
        const edge=(t,d,h)=>[cx+a*t*length-b*d*wide,h0+h*height,cz+b*t*length+a*d*wide];
        const tip=edge(1,0,.24+rng()*.74);
        const mid=edge(.55,0,.84);
        for(const side of [-1,1]){
          const wing=edge(.56,side,.72);
          vertex(base,leaf,.33);vertex(wing,leaf,.75);vertex(mid,leaf,.94);
          vertex(mid,leaf,.94);vertex(wing,leaf,.75);vertex(tip,leaf,1.32);
        }
      }
      if((style===1||j%4===0)&&rng()<.8){
        const bud=new T.Color(bloom),top=h0+.76*ry;
        for(let i=0;i<6;i++){
          const a=i*Math.PI/3,ux=Math.cos(a),uz=Math.sin(a);
          const petal=(l,w,h)=>[cx+ux*l-uz*w,top+h,cz+uz*l+ux*w];
          vertex(petal(0,0,-.014),bud,.52);
          vertex(petal(.041,-.019,.02),bud,1.33);vertex(petal(.045,.019,.023),bud,1.4);
        }
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}
