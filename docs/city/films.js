(()=>{
  "use strict";
  const data=window.flightArchive;
  const $=id=>document.getElementById(id),video=document.querySelector("video");
  const title={housing:"武昌街坊 · 楼群",dense:"高密住宅 · 楼间穿梭",homes:"密集住宅 · 房屋穿梭",woodland:"蛇山林地 · 穿林",waterfront:"楚河汉街 · 滨水",
    roundabout:"光谷广场 · 环岛",diversion:"光谷天地 · 封路",long:"蛇山林地 · 长测",survey:"蛇山北 · 地图巷道"};
  const base="https://github.com/hujinrui-bot/uav-risk-aware-navigation/blob/main/reports/fpv/";
  const pad=n=>String(Math.floor(n)).padStart(2,"0");
  const clock=t=>pad(t/60)+":"+pad(t%60);
  const graph=$("timeline"),staticLayer=document.createElement("canvas");
  let key,row,plotWidth,raf,drag=false;
  const buttons={};
  let trouble,delay;
  function clearStatus(){
    clearTimeout(trouble);clearTimeout(delay);
    $("error").hidden=true;
  }
  function report(message,failed=false,retry=false){
    $("message").textContent=message;
    $("error").toggleAttribute("data-error",failed);
    $("retry").hidden=!retry;
    $("error").hidden=false;
  }
  function wait(message){
    clearStatus();
    delay=setTimeout(()=>report(message),980);
    trouble=setTimeout(()=>report("缓冲较慢 · "+clock(video.currentTime||0),false,true),15000);
  }
  function plot(){
    if(!row)return;
    const ratio=Math.min(devicePixelRatio,2),width=graph.clientWidth,height=graph.clientHeight;
    graph.width=staticLayer.width=Math.round(width*ratio);
    graph.height=staticLayer.height=Math.round(height*ratio);
    const c=staticLayer.getContext("2d");
    c.setTransform(ratio,0,0,ratio,0,0);
    c.fillStyle="#172023";c.fillRect(0,0,width,height);
    const n=row.points.length,span=height-42;
    plotWidth=width-47;
    const time=i=>29+plotWidth*i/n;
    c.font="11px Consolas,monospace";
    for(const g of [0,2,4]){
      const y=11+span*(1-g/4);
      c.fillStyle="#364348";c.fillRect(28,y,plotWidth,.6);
      c.fillStyle="#b2c7c5";c.fillText(g,9,y+4);
    }
    const m=width<480?3:6;
    for(let i=0;i<=m;i++){
      c.fillStyle="#b2c7c5";c.fillText(clock(row.seconds*i/m),time(i*n/m)-15,height-5);
    }
    c.beginPath();
    for(const [i,[gap]] of row.points.entries())c.lineTo(time(i),11+span*(1-gap/4000));
    c.strokeStyle="#69ddc7";c.lineWidth=1.35;c.stroke();
    for(const [i,[,,edit]] of row.points.entries())if(edit){
      c.fillStyle=edit===1?"#ffa66e":"#ffdf91";c.fillRect(time(i),height-26,Math.max(1,plotWidth/n),5);
    }
    draw();
  }
  function draw(){
    if(!row)return;
    const c=graph.getContext("2d");
    c.drawImage(staticLayer,0,0);
    const t=Math.min(row.seconds,video.currentTime||0);
    const x=(29+plotWidth*t/row.seconds)*graph.width/graph.clientWidth;
    c.fillStyle="#fff";c.fillRect(x,0,1.6,graph.height*.84);
    const i=Math.min(row.points.length-1,Math.floor(t*10));
    const [gap,v,edit,goal]=row.points[i];
    const msg=clock(i/10)+"."+i%10+" · "+(gap/1000).toFixed(2)+" m · "+(v/100).toFixed(1)+" m/s · "+["原指令","净空改写","进展改写"][edit]+" · 目标 "+goal;
    if($("cursor").textContent!==msg){
      $("cursor").textContent=msg;$("cursor").classList.toggle("active",!!edit);
      graph.setAttribute("aria-valuenow",String(i/10));
      graph.setAttribute("aria-valuetext",msg);
    }
  }
  function loop(){
    cancelAnimationFrame(raf);
    draw();
    if(!video.paused&&!video.ended)raf=requestAnimationFrame(loop);
  }
  function select(id){
    if(!Object.hasOwn(data,id))id="housing";
    if(id===key)return;
    key=id;row=data[id];
    const file="videos/"+id;
    for(const [name,el] of Object.entries(buttons))el.setAttribute("aria-current",String(name===key));
    clearStatus();video.pause();
    video.poster=file+".jpg";
    video.src=file+".mp4";
    wait("载入录像 · "+clock(row.seconds));
    $("name").textContent=title[id];
    $("launch").href="index.html?scene="+row.scene;
    $("back").href=$("launch").href;
    $("save").href=file+".mp4";
    $("save").querySelector("span").textContent=(row.size/1e6).toFixed(1)+" MB";
    $("trace").href=base+"tours/"+id+"-"+row.seed+".json.gz";
    $("analysis").href=base+"films/"+id+".json";
    $("meta").textContent="PPO + 路线引导与过滤 · "+row.version+" / "+row.seed+" · "+row.height+"p60 · "+row.frames.toLocaleString("zh-CN")+" 帧";
    $("length").textContent=row.dist.toFixed(0)+" m";$("min").textContent=row.min.toFixed(2)+" m";
    $("hits").textContent=row.collisions;$("arrivals").textContent=row.arrivals;$("changes").textContent=row.changed;
    const event=row.portals?" · 通过 "+row.portals+" 个门洞":row.gates?" · 道路变更 "+row.gates+" 次":"";
    $("events").textContent="改写 "+row.interventions+" / "+row.points.length+" 次决策 · "+row.bursts+" 段"+event;
    graph.setAttribute("aria-valuemax",String(row.seconds));
    plot();
  }
  for(const [id,r] of Object.entries(data)){
    const b=buttons[id]=document.createElement("button"),img=document.createElement("img");
    b.dataset.key=id;img.alt="";img.decoding="async";img.fetchPriority="low";
    const box=document.createElement("span"),text=document.createElement("b"),detail=document.createElement("small");
    text.textContent=title[id];
    detail.textContent=clock(r.seconds)+" · "+(r.dist/1000).toFixed(2)+" km";
    box.append(text,detail);b.append(img,box);
    b.onclick=()=>{select(id);location.hash=id;if(innerWidth<951)scrollTo(0,0)};
    $("playlist").append(b);
  }
  const seek=e=>{
    const rect=graph.getBoundingClientRect();
    video.currentTime=row.seconds*Math.min(1,Math.max(0,(e.clientX-rect.left-29)/plotWidth));
    draw();
  };
  graph.onpointerdown=e=>{drag=true;graph.setPointerCapture(e.pointerId);seek(e)};
  graph.onpointermove=e=>{if(drag)seek(e)};
  graph.onpointerup=graph.onpointercancel=()=>{drag=false};
  graph.onkeydown=e=>{
    const t=video.currentTime;
    const value={ArrowRight:t+.1,ArrowLeft:t-.1,PageUp:t+10,PageDown:t-10,Home:0,End:row.seconds}[e.key];
    if(value!==undefined){e.preventDefault();video.currentTime=Math.max(0,Math.min(row.seconds,value));draw()}
  };
  video.onplay=loop;video.onpause=video.onseeked=video.ontimeupdate=draw;
  video.onwaiting=()=>wait("正在缓冲 · "+clock(video.currentTime));
  video.onplaying=video.oncanplay=video.onloadeddata=clearStatus;
  video.onerror=()=>{
    clearStatus();
    report(video.error?.code===3?"无法解码视频":"录像载入失败",true,true);
  };
  $("retry").onclick=()=>{
    const time=video.currentTime||0,play=!video.paused;
    video.load();
    video.currentTime=time;
    wait("重新连接 · "+clock(time));
    if(play)video.play().catch(()=>{});
  };
  window.onhashchange=()=>select(location.hash.slice(1));
  new ResizeObserver(plot).observe(graph);
  if(!data.housing)throw Error("缺少楼群录像索引");
  select(location.hash.slice(1));
  for(const [id,b] of Object.entries(buttons))b.querySelector("img").src="videos/"+id+".webp";
})();
