import * as T from "three";
import {pi,mesh,canvasTexture} from "./shapes.mjs";
import {textures} from "./surfaces.mjs";
import {contains,random} from "./world.mjs";

const names=[
  "汉口书局","云和茶事","东湖花房","江城影像","光谷天地","山水咖啡","暮色唱片","方寸器物",
  "楚河汉街","朝夕面包","汉上茶楼","木棉酒店","时光照相馆","江城美术馆","湖北特产","林间小馆",
  "三镇小吃","月下花店","武汉书城","江畔餐厅","风物商店","云上空间","小满食集","武昌里"
];
function signs(){
  const map=canvasTexture(3072,2048,(c)=>{
    const colors=["#1f2d2b","#883b27","#e4dad0","#262424","#1d393b","#3c3642"];
    for(let i=0;i<names.length;i++){
      const a=i%4*768,b=Math.floor(i/4)*320;
      c.fillStyle=colors[i%6];c.fillRect(a,b,768,320);
      c.strokeStyle="#bba37c";c.lineWidth=3;c.strokeRect(a+17,b+13,734,294);
      c.fillStyle=i%6===2?"#1d2527":"#ffe2a6";
      c.font="600 "+(names[i].length>4?109:126)+"px Microsoft YaHei, sans-serif";
      c.textAlign="center";c.textBaseline="middle";c.fillText(names[i],a+384,b+149);
      c.font="28px KaiTi, serif";c.fillText("武 汉     ·     "+(i<8?"江 城":"荆 楚"),a+384,b+259);
      // Synthetic unit numbers occupy the unused last row of the sign atlas.
      const left=i*128;
      c.fillStyle=i%4===2?"#235547":"#174877";c.fillRect(left,1920,128,128);
      c.strokeStyle="#ecedda";c.lineWidth=3;c.strokeRect(left+7,1927,114,114);
      c.fillStyle="#f5f2db";c.font="bold 71px Arial,sans-serif";c.fillText(String(i+1),left+64,1981);
    }
  });
  return map;
}

// Procedural shop interiors: project the eye ray onto the side / rear walls
// of virtual rooms behind each window. The glass itself remains at the facade.
const materialPars=`
  uniform sampler2D uBrick,uStone,uSky,uSigns;
  varying vec3 vBuilding;
  flat varying vec4 vPanel;
  varying vec2 vMeters;
  float hsh(vec2 uv){
    vec3 p=fract(uv.xyx*vec3(.113,.173,.097));
    p+=dot(p,p.yzx+21.7);
    return fract((p.x+p.y)*p.z);
  }
  float edge(float x,float w){
    float d=max(fwidth(x),.0004);
    return 1.-smoothstep(w-d,w+d,abs(x));
  }
  vec3 glass(vec3 p,vec3 face,float seed,vec2 tile,vec2 room,bool store) {
    vec3 ray=normalize(p-cameraPosition);
    vec3 reflecting=reflect(ray,face);
    vec2 skyUV=vec2(atan(reflecting.z,reflecting.x)*.15915494+.5,.5+asin(reflecting.y)*.31831);
    vec3 env=textureLod(uSky,skyUV,1.).rgb;
    float oblique=1.-abs(dot(ray,face));
    float a=atan(reflecting.z,reflecting.x)*7.;
    float skyline=.04+.22*hsh(vec2(floor(a),13.));
    float bd=step(reflecting.y,skyline);
    vec2 windows=vec2(a*5.,reflecting.y*61.);
    float grid=edge(fract(windows.x)-.93,.07)+edge(fract(windows.y)-.86,.14);
    env=mix(env,vec3(.12,.17,.19)*(.35+hsh(floor(windows))*.85+grid*.4),bd);
    vec3 inside=vec3(.043,.046,.041);
    vec3 tangent=vec3(face.z,0.,-face.x);
    vec3 dr=vec3(dot(ray,tangent),ray.y,max(.04,-dot(ray,face)));
    dr.xy/=vec2(5.4,3.8);dr.z/=4.;
    vec3 uv=vec3(room,0.);
    vec3 tx=(step(0.,dr)-uv)/(dr+vec3(.000001));
    float t=min(min(tx.x,tx.y),tx.z);
    vec3 q=uv+dr*t;
    vec2 wall=vec2(tx.x<t+.0001?q.z:q.x,q.y);
    vec2 tex=wall*vec2(34.,7.);
    float books=hsh(floor(tex)+seed);
    float trim=edge(fract(tex.y)-.5,.06);
    vec3 shelf=mix(vec3(.05,.028,.018),vec3(.41,.235,.09),books);
    if(tx.y<=t+.0001){
      inside=vec3(.085,.068,.055);
      if(dr.y>0.) {
        float tube=edge(fract(q.z*3.)-.5,.04)*step(abs(q.x-.5),.36);
        inside+=vec3(1.85,1.5,.91)*tube;
      }
    }else{
      inside=(.42+.48*step(.32,q.y))*mix(shelf,vec3(.015),trim);
      if(seed>.52)inside=mix(inside,vec3(.19,.142,.104),.6);
      inside+=vec3(.83,.52,.27)*edge(wall.y-.91,.015);
    }
    inside*=.58+.42*seed;
    vec3 grey=vec3(.05,.07,.085)*(.55+seed*.74);
    if(!store) {
      inside=mix(grey,inside,step(.79,seed));
      float blind=step(.58,seed)*step(.85-.42*seed,tile.y);
      float gather=sin(tile.x*71.+seed*119.)*.5+.5;
      float drape=step(abs(tile.x-.5),.16+.13*sin(seed*72.)+.026*sin(tile.y*7.));
      vec3 cloth=mix(vec3(.20,.22,.23),vec3(.40,.316,.213),step(.46,seed))*(.55+.43*gather);
      inside=mix(inside,cloth,(1.-drape)*step(.37,seed));
      inside=mix(inside,vec3(.23,.24,.225)*(.7+.22*edge(fract(tile.y*18.)-.5,.17)),blind*.79);
    }
    return mix(inside,env*vec3(.68,.79,.85),clamp(.23+pow(oblique,2.)*.69,.2,.94));
  }
`;
const paint=`
  vec2 uv=vMeters;
  float style=vPanel.x,variant=vPanel.y;
  bool roof=style<-.5;
  bool traditional=style>2.5&&style<3.5;
  bool glazed=style>1.5&&style<2.5;
  bool home=style>4.5;
  bool retail=style>.5 && uv.y<5.1 && !traditional && !home;
  float bay=retail?vPanel.w/max(1.,floor(vPanel.w/7.8+.5)):glazed?2.05:3.42;
  float floorH=glazed?3.48:3.7;
  float lower=style>.5&&!traditional&&!home?5.1:0.;
  if(home){
    bay=vPanel.w/max(1.,floor(vPanel.w/3.46+.5));
    floorH=3.55;
  }
  vec2 scale=vec2(uv.x/bay,(uv.y-lower)/floorH);
  vec2 tile=fract(scale);
  float pick=hsh(floor(scale)+floor(variant*163.));
  float top=vPanel.z-uv.y;
  float gutter=min(uv.x,vPanel.w-uv.x);
  vec3 brick=texture2D(uBrick,uv*vec2(.28,.37)).rgb;
  vec3 stone=texture2D(uStone,uv*.185).rgb;
  vec3 base=style>.5&&style<1.5?brick*mix(vec3(.60,.46,.38),vec3(.99,.81,.74),variant):stone;
  if(variant<.35 && style==1.)base=mix(stone,base,.22);
  if(variant>.72 && style==1.)base*=vec3(.70,.69,.63);
  if(glazed)base=vec3(.065,.082,.095);
  if(home){
    base=style<5.5?brick*vec3(.85,.67,.56):style<6.5?stone*vec3(.95,.88,.76):
      style<7.5?vec3(.49,.48,.415)*(.61+stone.r):vec3(.18,.187,.19)*(.58+brick.r*1.3);
    float stain=texture2D(uStone,uv*vec2(.135,.024)+variant).r;
    float moss=texture2D(uStone,uv*vec2(.29,.086)+variant*17.).b;
    float coat=texture2D(uBrick,uv*vec2(.27,.4)+variant*5.).r;
    base*=mix(vec3(.80,.88,.83),vec3(1.23,1.16,1.06),variant);
    base*=.78+stain*.31+coat*.30-.24*(1.-smoothstep(.3,1.35,uv.y));
    base=mix(base,base*vec3(.51,.59,.37),(1.-smoothstep(.0,1.15,moss*1.29+uv.y))*.65);
    float under=1.-smoothstep(.0,.31,abs(tile.y-.24));
    base*=1.-.23*under*step(tile.y,.24)*step(abs(tile.x-.5),.29)*(.74+stain);
    float run=texture2D(uStone,uv*vec2(1.4,.04)+variant*4.).r;
    float leaks=(1.-smoothstep(.0,.38,tile.y))*smoothstep(.25,.58,run);
    base*=1.-leaks*.50;
    if(style>6.5&&style<7.5){
      vec2 grout=uv*vec2(3.45,6.9);
      float seams=max(edge(fract(grout.x)-.5,.012),edge(fract(grout.y)-.5,.021));
      base*=.92+.14*hsh(floor(grout+.5))-.30*seams;
    }
    float plinth=1.-smoothstep(.0,.045,uv.y-.47-.14*variant);
    base=mix(base,stone*vec3(.48,.46,.42)*(.55+run),plinth);
  }
  if(traditional)base=mix(vec3(.19,.064,.023),stone,smoothstep(.82,1.,variant));
  base*=.76+.48*variant;
  vec2 aperture=glazed?vec2(.485,.456):traditional?vec2(.436,.378):vec2(.352,.326);
  if(home)aperture=vec2(.266,.235);
  vec2 d=abs(tile-.5)-aperture;
  float opening=max(d.x,d.y);
  vec2 room=tile;
  float windowMask=1.-smoothstep(-.012,.006,opening);
  float rim=edge(opening,.019);
  float mullion=edge(tile.x-.5,.012)+edge(tile.y-.71,.012);
  if(home){
    mullion=edge(tile.x-.50,.011)+edge(tile.y-.626,.009);
    if(style<5.5||style>7.5){
      mullion=edge(abs(tile.x-.50)-.098,.009)+edge(tile.y-.61,.009);
    }
    if(bay<1.85)windowMask=0.;
    if(pick<.09){
      windowMask=0.;
      base=mix(base,base*.51+vec3(.064,.069,.06),step(opening,0.));
    }
    if(tile.y<.15)base*=.93;
    if(uv.y<3.55 && style<8.5 && floor(scale.x)==floor(vPanel.w/bay*.5) && bay>2.12){
      float f=max(abs((tile.x-.5)*bay)-.77,abs(uv.y-1.34)-1.3);
      windowMask=0.;
      float slat=edge(fract(tile.x*10.)-.5,.056);
      vec3 door=mix(vec3(.032,.053,.047),vec3(.133,.064,.045),variant)*(.73+slat*.67);
      if(style>6.5&&variant>.52){
        float roll=edge(fract(uv.y*11.)-.5,.071);
        door=mix(vec3(.16,.174,.173),vec3(.071,.092,.103),variant)*(1.+roll-.24*stone.r);
      }else{
        float pad=max(abs(abs((tile.x-.5)*bay)-.366)-.277,abs(fract(uv.y*.795)-.5)-.372);
        door*=.70+.55*edge(pad,.017)+.22*step(pad,0.);
      }
      base=mix(base,door,1.-smoothstep(-.02,0.,f));
      base+=vec3(.17,.12,.08)*edge(f,.056);
      vec2 plate=vec2(((tile.x-.5)*bay-.99)/.297,(uv.y-2.14)/.23)+.5;
      if(all(greaterThan(plate,vec2(0.)))&&all(lessThan(plate,vec2(1.)))&&bay>2.35){
        float unit=floor(variant*23.99);
        vec3 enamel=texture2D(uSigns,vec2((unit+plate.x)/24.,plate.y/16.)).rgb;
        base=enamel*.72;
        totalEmissiveRadiance+=enamel*.22;
      }
      mullion=0.;rim=0.;
    }
  }
  if(traditional){
    mullion+=edge(fract(tile.x*8.)-.5,.065)+edge(fract(tile.y*6.)-.5,.052);
  }
  if(retail){
    room=vec2(tile.x,clamp((uv.y-.20)/3.47,.0,1.));
    opening=max(abs(tile.x-.5)-.454,abs((uv.y-1.9)/3.54)-.49);
    windowMask=1.-smoothstep(-.006,.002,opening);
    rim=edge(opening,.017);
    mullion=edge(fract(tile.x*6.)-.5,.021)+edge(uv.y-2.87,.028);
    base*=.78;
  }
  if(gutter<.18 || top<.37 || uv.y<.08 || roof)windowMask=0.;
  if(roof){
    base=texture2D(uStone,vBuilding.xz*.17).rgb*.47;
    if(variant>.76)base*=.56;
    if(style< -1.5){
      float ridge=abs(fract(vBuilding.x*5.5)-.5);
      base=vec3(.042,.049,.054)*(.68+edge(ridge-.19,.11)*.8);
    }
  }
  vec3 facadeNormal=normalize(cross(dFdx(vBuilding),dFdy(vBuilding)));
  vec3 reflected=glass(vBuilding,facadeNormal,pick,tile,room,retail);
  if(home){
    float voile=step(.76,pick)*step(tile.y,.58+.18*pick);
    vec3 tint=mix(vec3(.96,.84,.67),vec3(.66,.83,.92),variant);
    reflected*=tint*(.61+.47*pick);
    reflected=mix(reflected,tint*(.083+.035*sin(tile.x*111.)),voile*.46);
    if(pick>.933)reflected+=vec3(.245,.143,.058)*smoothstep(.24,.8,tile.y);
    if(bay<1.85){rim=0.;mullion=0.;}
  }
  vec3 frame=traditional?vec3(.23,.058,.018):vec3(.063,.067,.068);
  windowMask*=1.-clamp(mullion+rim,0.,1.);
  if(!roof){
    base=mix(base,frame,clamp(rim+mullion*step(opening,0.),0.,1.));
    base*=.73+.27*smoothstep(0.,.10,tile.y);
    base*=.57+.43*smoothstep(.0,.9,uv.y);
    float streak=texture2D(uStone,uv*vec2(.38,.031)).r;
    base*=1.-.27*smoothstep(.28,.67,streak)*(1.-smoothstep(.0,2.8,min(top,uv.y)));
    if(retail && uv.y>3.75 && uv.y<4.95 && gutter>.14 && bay>3.55){
      float sid=mod(floor(variant*22.)+floor(uv.x/bay)*7.,24.);
      if(sid==4. || sid==8.)sid+=2.;
      if(style>3.5 && mod(floor(uv.x/bay),5.)==0.)sid=4.;
      vec2 tc=vec2((mod(sid,4.)+clamp((tile.x-.5)*1.6+.5,.012,.988))/4.,
                   1.-(floor(sid/4.)+clamp(1.-(uv.y-3.75)/1.20,.01,.99))*(320./2048.));
      vec3 label=texture2D(uSigns,tc).rgb;
      totalEmissiveRadiance+=label*.83;
      base=label*.26;
    }
  }
  diffuseColor.rgb=base*(1.-windowMask);
  totalEmissiveRadiance+=reflected*windowMask;
`;

function facadeMaterial(){
  const mat=new T.MeshLambertMaterial({side:T.DoubleSide}),atlas=signs();
  mat.userData.localMaps=[atlas];
  mat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{uBrick:{value:textures.brick},uStone:{value:textures.stone},
      uSigns:{value:atlas},uSky:{value:textures.sky}});
    s.vertexShader="attribute vec4 panel; varying vec3 vBuilding; flat varying vec4 vPanel; varying vec2 vMeters;\n"+
      s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvBuilding=position;vPanel=panel;vMeters=uv;");
    s.fragmentShader=materialPars+s.fragmentShader.replace("#include <map_fragment>",paint);
  };
  return mat;
}

export function architecture(w,k) {
  const positions=[],uvs=[],panels=[];
  const rng=random(2448);
  const near=(x,z,r)=>w.gates.some(g=>(g.x-x)**2+(g.z-z)**2<r*r);
  function vertex(x,y,z,u,v,style,seed,h,len) {
    positions.push(x,y,z);uvs.push(u,v);panels.push(style,seed,h,len);
  }
  for(const o of w.buildings) {
    const {x,z,top,y,low,h,variant,rings}=o;
    const style=o.portal?9:o.rowHouse?5+o.design:o.design!=null?[1,0,2][o.design]:o.mall?4:o.temple?3:w.site.id==="han"&&h<36?1:
      h>36||variant>.75?2:h>7&&variant>.24?1:0;
    const faces=rings.map((r,i)=>{
      const area=r.reduce((sum,[x,z],j)=>sum+x*r[(j+1)%r.length][1]-z*r[(j+1)%r.length][0],0);
      return (area>0)===(i===0)?r.slice().reverse():r;
    });
    for(const ring of faces)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [ax,az]=ring[j],[bx,bz]=ring[i];
      const len=Math.hypot(ax-bx,az-bz);
      if(len<.04)continue;
      const floor=style===3||o.portal?y:w.ground((ax+bx)/2,(az+bz)/2);
      const wall=top-floor;
      const corner=(u,v)=>vertex(u?bx:ax,v?top:low,u?bz:az,u?len:0,v?wall:low-floor,style,variant,wall,len);
      corner(0,1);corner(1,1);corner(0,0);
      corner(0,0);corner(1,1);corner(1,0);
      if(o.distant||len<1.2||!near((ax+bx)/2,(az+bz)/2,100+len/2))continue;
      const dx=(bx-ax)/len,dz=(bz-az)/len,angle=Math.atan2(-dz,dx);
      const edge=(u,dy,depth=0)=>[ax+u*dx-dz*depth,floor+dy,az+u*dz+dx*depth];
      const board=(u,dy,l,t,d,c)=>k.box(edge(u,dy),[l,t,d],c,angle);
      const trim=style===3?0x642513:style===1?0xd9c5aa:0x50585e;
      board(len/2,wall-.13,len+.25,.25,.44,trim);
      if(o.rowHouse){
        const count=Math.max(1,Math.round(len/3.46)),unit=len/count;
        const finish=variant<.34?0xc2b7a2:variant<.73?0x817b6f:0x464b4e;
        const shade=variant<.43?0x415351:variant<.71?0x675148:0x565b61;
        const face=(u,dy,depth,l,t,d,c)=>k.box(edge(u,dy,depth),[l,t,d],c,angle);
        if(!o.portal&&len>2.12&&variant<.78){
          const at=variant<.49?.20:len-.20;
          const pipe=variant>.29?0xa69e8c:0x656665;
          k.rod(edge(at,.36,.107),edge(at,wall,.107),.053,pipe);
          k.rod(edge(at,.36,.107),edge(at+.145,.15,.11),.055,pipe);
          for(let h=.65;h<Math.min(wall,12);h+=2.7)face(at,h,.095,.164,.048,.165,shade);
        }
        for(let h=3.55;h<wall-.48;h+=3.55)board(len/2,h,len,.084,.21,finish);
        if(!o.portal&&unit>1.85){
          const center=unit*(Math.floor(count*.5)+.5);
          if(unit>2.12){
            board(center,2.74,2.1,.113,.53,shade);
            board(center,.09,1.9,.17,.55,0x898276);
            for(const sign of [-1,1]){
              board(center+sign*.79,1.34,.071,2.68,.15,finish);
              if(style<7||variant<=.52)face(center+sign*.08,1.24,.074,.023,.34,.072,0x9d9079);
            }
            if(variant<.48){
              face(center-.97,1.62,.074,.254,.346,.124,shade);
              face(center-.97,1.68,.139,.172,.086,.012,0x282b2a);
              face(center-.97,1.80,.082,.292,.039,.175,finish);
            }
          }
          for(let u=0;u<count;u++){
            const mid=unit*(u+.5);
            for(let h=.91;h<wall-1.4;h+=3.55){
              if(h<1&&u===Math.floor(count*.5)&&unit>2.12)continue;
              board(mid,h,.59*unit,.092,.315,finish);
              if(h<6.3&&len>2.2){
                for(const sign of [-1,1])board(mid+sign*.265*unit,h+.877,.052,1.74,.116,shade);
                board(mid,h+1.74,.56*unit,.079,.165,shade);
              }
              if(h>4&&rng()<.25){
                const a=mid+unit*(variant<.53?.22:-.22);
                board(a,h-.389,.83,.56,.49,variant>.36?0xc6c3ae:0x959a90);
                for(let j=0;j<6;j++)face(a-.06,h-.553+.062*j,.246,.53,.024,.014,0x586264);
                face(a+.292,h-.235,.25,.11,.076,.013,0x415869);
                for(const sign of [-1,1])face(a+sign*.30,h-.69,.117,.053,.05,.258,shade);
              }else if(h>4&&h<10&&variant>.44&&rng()<.42){
                face(mid,h-.04,.116,unit*.64,.135,.29,finish);
                face(mid,h+.74,.222,unit*.626,.042,.048,shade);
                for(let s=-4;s<=4;s++)face(mid+unit*.073*s,h+.35,.222,.025,.77,.029,shade);
              }
              if(h<1&&rng()<.62){
                for(let j=0;j<8;j++)face(mid+(j-3.5)*.069*unit,1.77,.114,.018,1.75,.024,shade);
                for(const v of [1.24,2.32])face(mid,v,.12,.546*unit,.029,.034,shade);
              }
            }
          }
        }
        continue;
      }
      if(style!==0&&style!==3&&wall>5.5){
        for(const yy of [3.66,5.07])board(len/2,yy,len,.12,.5,0x242626);
        board(len/2,3.73,len,.042,.58,0xa68a5f);
        board(len/2,.12,len,.24,.54,0x827970);
        const bay=len/Math.max(1,Math.round(len/7.8));
        for(let u=0;u<len-.1;u+=bay){
          board(u,2.52,.34,5.08,.30,0x393532);
          if(bay<4.2)continue;
          for(let i=-2;i<=2;i++)board(u+.08*i,2.5,.036,4.97,.39,0x8f6c4b);
          for(const du of [-.11,.11])board(u+bay/2+du,1.5,.047,1.24,.19,0xb0a486);
          const shade=rng();
          if(shade<.36) {
            const cloth=shade<.13?0x742818:shade<.22?0x274234:0xdbcaad;
            board(u+bay*.5,3.49,bay-.33,.12,1.04,cloth);
            k.box(edge(u+bay*.5,3.37,.47),[bay-.32,.26,.065],cloth,angle);
          }
          for(let s=0;s<3;s++)board(u+bay/2,.04+s*.09,bay-.47,.105,1.84-.46*s,0x8b8377);
        }
        for(let level=5.1;level<wall-1;level+=style===2?3.48:3.7){
          board(len/2,level,len+.03,.115,.31,trim);
        }
      }
      if(style===1||style===3){
        for(let u=.28;u<len;u+=style===3?3.42:6.84){
          if(style===3)board(u,h*.5,.26,h,.36,trim);
          else if(wall>5.18)board(u,(wall+5.1)*.5,.24,wall-5.1,.33,trim);
          if(style===1&&u+1.8<len){
            for(let dy=5.65;dy<wall-1;dy+=3.7)board(u+1.53,dy,2.81,.16,.48,trim);
          }
        }
      }
      if(style===3){
        board(len*.5,h-.5,len+.38,.48,.82,0x333431);
        board(len*.5,h-.79,len+.28,.16,.63,0x95431d);
        for(let u=.2;u<len;u+=.21) k.rod(edge(u,h-.19,-.44),edge(u,h-.19,.44),.084,0x444947);
      }
    }
    const border=rings.map(r=>r.map(p=>new T.Vector2(...p)));
    const triangles=T.ShapeUtils.triangulateShape(border[0],border.slice(1)),flat=border.flat();
    for(const tri of triangles)for(const idx of tri){
      const p=flat[idx];
      vertex(p.x,top,p.y,p.x,p.y,o.temple?-2:-1,variant,h,1);
    }
    if(!o.distant&&near(x,z,100)&&contains(rings,x,z)&&!o.temple&&h>10){
      for(let j=0;j<3;j++) {
        const a=x+(rng()-.5)*7,b=z+(rng()-.5)*7;
        if(!contains(rings,a,b))continue;
        k.box([a,top+.15,b],[1.8,.3,1.2],0x91918c);
        k.post([a,top+.32,b],.48,.05,0x525354);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("uv",new T.Float32BufferAttribute(uvs,2));
  geo.setAttribute("panel",new T.Float32BufferAttribute(panels,4));
  geo.computeVertexNormals();
  mesh(k.group,geo,facadeMaterial());
}
