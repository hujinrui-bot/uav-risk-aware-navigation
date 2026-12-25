import {projection} from "./projection.mjs";
import {moving,valid,atGround} from "./scene.mjs";
import {bank} from "./districts.mjs";
import {clamp} from "../world.mjs";

export function drawMap(canvas,get,onGoal) {
  const ctx=canvas.getContext("2d");
  const base=document.createElement("canvas");
  let zoom=1,cx=0,cz=0,p,drag,prior,hover,keyboard=false;
  const setup=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const pixel=Math.min(devicePixelRatio,2);
    const ratio=pixel;
    if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
      canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
      base.width=canvas.width;base.height=canvas.height;prior=null;
    }
    p=projection(w,h,zoom,cx,cz);
    return ratio;
  };
  const staticMap=(w,ratio)=>{
    const c=base.getContext("2d"),{scale,u,v}=p;
    c.setTransform(ratio*scale,0,0,ratio*scale,u*ratio,v*ratio);
    c.fillStyle="#11191c";c.fillRect(-500,-400,1000,800);
    c.fillStyle=w.kind==="forest"?"#273933":"#243238";
    c.fillRect(-100,-60,200,120);
    c.save();c.beginPath();c.rect(-100,-60,200,120);c.clip();
    if(w.lines){
      c.lineJoin="round";
      for(const {path,width} of w.lines){
        c.lineWidth=width;c.strokeStyle="#565657";c.beginPath();
        for(const [x,z] of path)c.lineTo(x,z);
        c.stroke();
      }
      for(const o of w.buildings){
        c.beginPath();
        for(const r of o.rings){
          c.moveTo(...r[0]);
          for(const p of r.slice(1))c.lineTo(...p);
          c.closePath();
        }
        c.fillStyle=["#916d55","#859199","#757f7e","#656d72"][o.design];c.fill("evenodd");
        c.strokeStyle="#cecdc9";c.lineWidth=.4;c.stroke();
      }
    }
    for(const r of w.roads){
      const x=Math.max(-100,r.x-r.rx),z=Math.max(-60,r.z-r.rz);
      c.fillStyle=r.walk?"#515052":"#121d23";c.fillRect(x,z,Math.min(100,r.x+r.rx)-x,Math.min(60,r.z+r.rz)-z);
      if(!r.walk){
        c.strokeStyle="#a1acab";c.lineWidth=.24;c.setLineDash([2,3]);
        c.beginPath();c.moveTo(x,z);
        if(r.rx>r.rz){c.moveTo(x,r.z);c.lineTo(r.x+r.rx,r.z)}else{c.moveTo(r.x,z);c.lineTo(r.x,r.z+r.rz)}
        c.stroke();c.setLineDash([]);
      }
    }
    if(w.island){
      if(w.island.outer){
        c.fillStyle="#172328";c.beginPath();c.arc(0,0,w.island.outer,0,2*Math.PI);c.fill();
        c.setLineDash([2.5,2]);c.strokeStyle="#a5a8a9";c.lineWidth=.38;
        c.beginPath();c.arc(0,0,w.island.r+5,0,2*Math.PI);c.stroke();c.setLineDash([]);
      }
      c.fillStyle="#354e3c";c.beginPath();c.arc(w.island.x,w.island.z,w.island.r,0,2*Math.PI);c.fill();
      c.strokeStyle="#d9d9ca";c.lineWidth=.48;c.stroke();
    }
    if(w.river){
      c.fillStyle="#255263";c.beginPath();c.moveTo(-100,-60);
      for(let x=-100;x<=100;x++)c.lineTo(x,bank(w,x));
      c.lineTo(100,-60);c.closePath();c.fill();
      c.strokeStyle="#477483";c.lineWidth=.25;
      for(let i=-86;i<97;i+=22)for(let k=0;k<2;k++){
        const z=-53+k*1.7;
        c.beginPath();c.moveTo(i,z);c.bezierCurveTo(i+1.7,z+1.3,i+3,z-1.2,i+5,z);c.stroke();
      }
    }
    if(w.gate&&!w.closed){
      const {x,z,width,depth}=w.gate;
      c.lineWidth=.44;c.setLineDash([1,1]);c.strokeStyle="#febc62";
      c.strokeRect(x-width/2,z-depth/2,width,depth);c.setLineDash([]);
    }
    c.strokeStyle="#e5fbff10";c.lineWidth=.36;
    c.beginPath();for(let i=-100;i<=100;i+=20){c.moveTo(i,-60);c.lineTo(i,60)}
    for(let j=-60;j<=60;j+=20){c.moveTo(-100,j);c.lineTo(100,j)}
    c.stroke();
    c.strokeStyle="#78908d";c.lineWidth=.5;
    c.strokeRect(-100,-60,200,120);
    for(const o of w.solids) {
      if(o.kind==="tree"||o.footprint!==undefined)continue;
      if(o.kind==="atrium"){
        c.fillStyle="#5a8c9b";c.strokeStyle="#c0d3dc";c.lineWidth=.76;
        c.beginPath();c.arc(o.x,o.z,o.r,0,Math.PI*2);c.fill();c.stroke();
        c.beginPath();c.arc(o.x,o.z,o.r*.72,0,Math.PI*2);c.stroke();
      }else if(["bridge","arch","portal"].includes(o.kind)){
        c.fillStyle="#64dab12d";c.fillRect(o.x-o.rx,o.z-o.rz,o.rx*2,o.rz*2);
        c.strokeStyle="#96dbc0";c.lineWidth=.55;c.setLineDash([1.1,.8]);
        c.strokeRect(o.x-o.rx,o.z-o.rz,o.rx*2,o.rz*2);c.setLineDash([]);
      }else if(o.kind==="log"||o.kind==="boulder"||o.kind==="stump"){
        if(o.kind==="log"){
          if(!o.ends)continue;
          const [a,b]=o.ends;
          for(const [r,c1] of [[1.35,"#282824"],[.79,"#cba375"]]){
            c.beginPath();c.moveTo(a[0],a[2]);c.lineTo(b[0],b[2]);c.lineWidth=r;c.strokeStyle=c1;c.stroke();
          }
        }else{
          c.beginPath();c.ellipse(o.x,o.z,o.rx,o.rz,0,0,Math.PI*2);
          c.fillStyle=o.kind==="boulder"?"#aca890":"#886f4f";c.fill();
        }
      }else if(o.type==="box"){
        const colors={closure:"#ed7046",building:"#65727b",car:"#c0bbac",awning:"#b3926f",rail:"#8eadb6",
          planter:"#68876a",kiosk:"#b77959",shelter:"#79a3b6",pier:"#a58263",directory:"#ffda8e",fixture:"#e5c996"};
        c.fillStyle=colors[o.kind]||"#bbc3c8";
        c.fillRect(o.x-o.rx,o.z-o.rz,o.rx*2,o.rz*2);
        if(o.kind==="closure"){
          c.lineWidth=.75;c.strokeStyle="#ffe2bc";
          for(let j=-6;j<=7;j+=3){c.beginPath();c.moveTo(o.x-o.rx,o.z+j);c.lineTo(o.x+o.rx,o.z+j-2);c.stroke()}
        }
        if(o.kind==="building"){
          c.strokeStyle="#b7c2c4";c.lineWidth=.42;
          c.strokeRect(o.x-o.rx,o.z-o.rz,o.rx*2,o.rz*2);
          c.fillStyle=w.profile==="homes"?"#c39b78":o.rowHouse&&!o.flat?"#bb987e":"#78858d";
          c.fillRect(o.x-o.rx+.72,o.z-o.rz+.72,o.rx*2-1.44,.75);
        }
      }else{
        c.fillStyle="#ffe4a0";c.beginPath();c.arc(o.x,o.z,.75,0,Math.PI*2);c.fill();
      }
    }
    for(const tree of w.trees){
      c.fillStyle=tree.seed%2?"#4f8766":"#608a69";
      c.strokeStyle="#84ab7a";c.lineWidth=.25;
      for(const o of tree.parts)if(o.type==="crown"){
        c.beginPath();c.arc(o.x,o.z,o.rx,0,Math.PI*2);c.fill();c.stroke();
      }
      c.fillStyle="#182f29";c.beginPath();c.arc(tree.x,tree.z,Math.max(.63,tree.radius),0,Math.PI*2);c.fill();
    }
    for(const o of w.movers) {
      c.strokeStyle="#ec956371";c.lineWidth=.37;c.setLineDash([1.5,1]);
      c.beginPath();c.moveTo(...o.a);c.lineTo(...o.b);c.stroke();c.setLineDash([]);
    }
    c.restore();
  };
  function paint(){
    const {s,trail}=get();
    if(!s||!canvas.clientWidth)return;
    const ratio=setup(),{w}=s;
    const key=[w.id,w.seed,w.profile,w.closed,p.scale,p.u,p.v].join("/");
    if(key!==prior){staticMap(w,ratio);prior=key}
    ctx.setTransform(1,0,0,1,0,0);
    ctx.drawImage(base,0,0);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const marker=(pos,r,col,outline)=>{
      ctx.beginPath();ctx.arc(pos[0],pos[1],r,0,2*Math.PI);
      if(col){ctx.fillStyle=col;ctx.fill()}
      if(outline){ctx.lineWidth=2;ctx.strokeStyle=outline;ctx.stroke()}
    };
    const trace=(pts,col,width,dashed=false)=>{
      ctx.beginPath();
      for(let i=0;i<pts.length;i++) {
        const q=p.toMap(pts[i][0],pts[i][2]);
        if(!i)ctx.moveTo(...q);else ctx.lineTo(...q);
      }
      ctx.lineJoin="round";ctx.lineCap="round";ctx.lineWidth=width;ctx.strokeStyle=col;
      ctx.setLineDash(dashed?[4,4]:[]);ctx.stroke();ctx.setLineDash([]);
    };
    if(s.pathId===s.goalId&&s.path?.length)trace([s.p,...s.path.slice(s.pointer+1)],"#f4cf87d9",1.6,true);
    trace(trail,"#0c151e",4);trace(trail,"#7ff2df",2.5);
    for(const a of w.movers){
      const o=moving(w,a,s.time),q=p.toMap(o.x,o.z);
      if(o.kind==="pedestrian"){
        marker(q,Math.max(3.8,p.scale*o.rx),"#ff9768","#1a1c21");
        marker(q,1.22,"#452d20");continue;
      }
      ctx.save();ctx.translate(...q);ctx.rotate(Math.atan2(o.vz,o.vx));
      ctx.fillStyle="#ff895b";ctx.strokeStyle="#171e25";ctx.lineWidth=1.1;
      const r=Math.max(4.5,p.scale*Math.max(o.rx,o.rz));
      ctx.beginPath();ctx.moveTo(r+2,0);ctx.lineTo(r/2,-r*.6);ctx.lineTo(-r,-r*.6);ctx.lineTo(-r,r*.6);ctx.lineTo(r/2,r*.6);
      ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    }
    const goal=p.toMap(s.goal[0],s.goal[2]);
    marker(goal,10,"#ffb94939","#ffca62");marker(goal,4,"#ffca62","#342c1b");
    if(hover&&!drag){
      const [x,z]=p.toWorld(...hover);
      const clear=valid(w,atGround(w,x,z),s.time)&&s.status!=="collision";
      const tint=clear?"#aaffd7":"#ff926d";
      marker(hover,7,"#0b141a66",tint);
      const en=document.documentElement.lang==="en-GB";
      const label=s.status==="collision"?(en?"Reset first":"需重置"):clear?
        (en?"Set target":"设为目标")+" · X "+x.toFixed(1)+"  Z "+z.toFixed(1)+" m":(en?"Blocked":"不可选");
      ctx.font="12px Consolas, Microsoft YaHei";
      const width=ctx.measureText(label).width+14;
      const left=clamp(hover[0]+13,5,canvas.clientWidth-width-5);
      const top=hover[1]<35?hover[1]+14:hover[1]-35;
      ctx.fillStyle="#0b1519ef";ctx.fillRect(left,top,width,23);
      ctx.fillStyle=tint;ctx.fillText(label,left+7,top+16);
    }
    const drone=p.toMap(s.p[0],s.p[2]);
    ctx.save();ctx.translate(...drone);ctx.rotate(s.yaw);
    ctx.fillStyle="#4dd8cf33";ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,37,-.68,.68);ctx.fill();
    ctx.fillStyle="#5febd5";ctx.strokeStyle="#0f2723";ctx.lineWidth=2.4;
    ctx.beginPath();ctx.moveTo(13,0);ctx.lineTo(-9,-8);ctx.lineTo(-5,0);ctx.lineTo(-9,8);ctx.closePath();ctx.stroke();ctx.fill();
    ctx.restore();
    if(s.collision)marker(drone,18,null,"#ff855b");
    const m=zoom<2?20:10,y=canvas.clientHeight-15;
    ctx.fillStyle="#e6f4ef";ctx.font="11px system-ui";ctx.fillText(m+" m",14,y-6);ctx.fillRect(14,y,m*p.scale,1.6);
    if(w.profile==="survey"){
      ctx.font="10px system-ui";
      const label=document.documentElement.lang==="en-GB"?"© OpenStreetMap contributors":"© OpenStreetMap 贡献者";
      const left=canvas.clientWidth-ctx.measureText(label).width-15;
      ctx.fillStyle="#11191cd9";ctx.fillRect(left-6,y-12,canvas.clientWidth-left+6,21);
      ctx.fillStyle="#cef2ec";ctx.fillText(label,left,y+3);
    }
  }
  const local=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
  function magnify(f,screen) {
    if(!p)return;
    const old=screen?p.toWorld(...screen):null;
    zoom=clamp(zoom*f,1,6);
    if(old){
      const next=projection(canvas.clientWidth,canvas.clientHeight,zoom,cx,cz).toWorld(...screen);
      cx+=old[0]-next[0];cz+=old[1]-next[1];
    }
    if(zoom===1)cx=cz=0;
    paint();cx=p.cx;cz=p.cz;
  }
  canvas.addEventListener("wheel",e=>{e.preventDefault();magnify(e.deltaY>0?.83:1.21,local(e))},{passive:false});
  canvas.onpointerdown=e=>{
    if(!p||e.button!==0)return;
    keyboard=false;
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,z:e.clientY,cx:p.cx,cz:p.cz,moved:false};
  };
  canvas.onpointermove=e=>{
    keyboard=false;
    hover=local(e);
    if(drag){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.z;
      if(Math.hypot(dx,dy)>5)drag.moved=true;
      if(drag.moved){cx=drag.cx-dx/p.scale;cz=drag.cz-dy/p.scale;hover=null}
    }
    paint();
  };
  canvas.onpointerleave=()=>{hover=null;paint()};
  canvas.onpointercancel=()=>{drag=null};
  canvas.onpointerup=e=>{
    if(!drag)return;
    if(!drag.moved)onGoal(...p.toWorld(...local(e)));
    drag=null;hover=null;paint();
  };
  canvas.onkeydown=e=>{
    if(!p)return;
    const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(e.key==="Escape"){keyboard=false;hover=null;paint();return}
    if(!direction&&e.key!=="Enter")return;
    e.preventDefault();keyboard=true;
    hover??=[canvas.clientWidth/2,canvas.clientHeight/2];
    if(e.key==="Enter"){onGoal(...p.toWorld(...hover));return}
    for(let i=0;i<2;i++)hover[i]=clamp(hover[i]+direction[i]*p.scale*(e.shiftKey?5:.5),0,i?canvas.clientHeight:canvas.clientWidth);
    paint();
  };
  canvas.onblur=()=>{if(keyboard){keyboard=false;hover=null;paint()}};
  return {paint,magnify,reset(){zoom=1;cx=cz=0;prior=null;hover=null;paint()},
    center(){const {s}=get();if(s){cx=s.p[0];cz=s.p[2];paint()}}};
}
