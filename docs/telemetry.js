(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const records = window.trajectoryWindows || [];
  const teal = "#087c72", amber = "#ca691a", red = "#be3c53";
  const fmt = (x, unit = "", n = 2) => Number.isFinite(x) ? x.toFixed(n) + unit : "—";
  const count = n => Number(n).toLocaleString("en-US");
  const clock = n => {
    const ticks = Math.round(n*10);
    return Math.floor(ticks/600) + ":" + ((ticks%600)/10).toFixed(1).padStart(4,"0");
  };
  const node = (name, content) => {
    const el = document.createElement(name);
    el.textContent = content;
    return el;
  };
  let data, frames, idx, minIndex, extent, values, low, high, track, animation = 0;
  let local, localName, originTime, startTime;
  const select = $("record"), slider = $("scrub");
  const disk = () => data.virtual_disk;
  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    $("play").title = "播放";
    $("play").setAttribute("aria-label", "播放");
    $("play").firstChild.src = "icons/play.svg";
  }
  function play() {
    if (animation) { stop(); return; }
    if (idx === frames.length - 1) seek(0);
    $("play").title = "暂停";
    $("play").setAttribute("aria-label","暂停");
    $("play").firstChild.src = "icons/pause.svg";
    originTime = frames[idx].t;
    startTime = performance.now();
    function tick(now) {
      const target = originTime + (now-startTime)*Number($("rate").value)/1000;
      let i = idx;
      while (i+1 < frames.length && frames[i+1].t <= target) i++;
      if (i !== idx) seek(i);
      if (i === frames.length - 1) stop();
      else animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  }

  function list(id, pairs) {
    $(id).replaceChildren(...pairs.map(([label,value]) => {
      const group = document.createElement("div");
      group.append(node("dt",label),node("dd",value));
      return group;
    }));
  }
  function view(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w*dpr; canvas.height = h*dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr,dpr);
    ctx.font = "11px system-ui"; ctx.lineJoin = "round"; ctx.lineCap = "round";
    return {ctx,w,h};
  }
  function line(c,x,y,a,b,color,thickness=1) {
    c.beginPath(); c.moveTo(x,y); c.lineTo(a,b);
    c.lineWidth=thickness; c.strokeStyle=color; c.stroke();
  }
  function base() {
    const {ctx:c,w,h} = view($("map"));
    const [x0,x1,y0,y1] = extent;
    const size = Math.max(x1-x0,y1-y0,.2);
    const scale = Math.min((w-95)/Math.max(x1-x0,.2),(h-120)/Math.max(y1-y0,.2));
    const X = x => w/2 + (x-(x0+x1)/2)*scale;
    const Y = y => h/2+10 - (y-(y0+y1)/2)*scale;
    const step = Math.max(.1,Math.pow(10,Math.floor(Math.log10(size/4))));
    const grid = [1,2,5,10].find(a => step*a>=size/6)*step;
    c.fillStyle="#637780";
    const digits = grid<1?1:0;
    for (let i=Math.floor(x0/grid);i<=Math.ceil(x1/grid);i++) {
      const x=X(i*grid); if(x<30||x>w-14) continue;
      line(c,x,40,x,h-23,"#dde6e8"); c.fillText((i*grid).toFixed(digits),x-6,h-8);
    }
    for (let i=Math.floor(y0/grid);i<=Math.ceil(y1/grid);i++) {
      const y=Y(i*grid); if(y<40||y>h-23) continue;
      line(c,30,y,w-14,y,"#dde6e8"); c.fillText((i*grid).toFixed(digits),5,y+3);
    }
    c.fillText("m",w-15,h-8);
    if (disk()) {
      c.beginPath(); c.arc(X(disk()[0]),Y(disk()[1]),disk()[2]*scale,0,2*Math.PI);
      c.fillStyle="#e8718328"; c.fill(); c.strokeStyle=red;
      c.setLineDash([4,3]); c.stroke(); c.setLineDash([]);
    }
    track = frames.map(f => [X(f.xyz[0]),Y(f.xyz[1])]);
    const route = (last,color,width) => {
      c.strokeStyle=color; c.lineWidth=width; c.beginPath();
      for (let i=0;i<=last;i++) {
        if (i===0 || frames[i].gap) c.moveTo(...track[i]);
        else c.lineTo(...track[i]);
      }
      c.stroke();
    };
    route(frames.length-1,"#abc6c6",1.6);
    route(idx,teal,2.1);
    const [x,y] = track[idx];
    const arrow = (angle, len, color) => {
      if (angle === null) return;
      const a=x+Math.cos(angle)*len, b=y-Math.sin(angle)*len;
      line(c,x,y,a,b,color,3);
      for (const d of [-.56,.56]) line(c,a,b,a-8*Math.cos(angle+d),b+8*Math.sin(angle+d),color,2.7);
    };
    arrow(frames[idx].axis,34,amber); arrow(frames[idx].course,26,teal);
    c.beginPath(); c.arc(x,y,5,0,Math.PI*2); c.strokeStyle="white"; c.fillStyle="#182f3c";
    c.lineWidth=2; c.fill(); c.stroke();
  }
  function curve() {
    const {ctx:c,w,h} = view($("curve"));
    const X = t => 42+(w-48)*t/frames[frames.length-1].t;
    const Y = y => 10+(h-20)*(high-y)/Math.max(.001,high-low);
    c.fillStyle="#647588";
    for(const y of [high,low]) {
      line(c,40,Y(y),w-6,Y(y),"#dde5e7"); c.fillText(fmt(y,"",1),1,Y(y)+4);
    }
    if (low<0 && high>0) line(c,40,Y(0),w-6,Y(0),red);
    c.strokeStyle=teal; c.lineWidth=1.6; c.beginPath();
    let connected=false;
    frames.forEach((f,i) => {
      if(values[i]==null) {connected=false;return;}
      if(!connected||f.gap) c.moveTo(X(f.t),Y(values[i]));
      else c.lineTo(X(f.t),Y(values[i]));
      connected=true;
    });
    c.stroke();
    const x=X(frames[idx].t);
    line(c,x,1,x,h-1,amber,2);
  }
  function seek(i) {
    idx = Math.min(frames.length-1,Math.max(0,i));
    const f=frames[idx];
    slider.value=idx;
    $("back").disabled=idx===0;
    $("next").disabled=idx===frames.length-1;
    $("clock").textContent=clock(f.t)+" / "+clock(data.metrics.duration_s);
    const angle = f.axis===null||f.course===null ? null :
      Math.acos(Math.cos(f.axis-f.course))*180/Math.PI;
    list("live",[["水平速度",fmt(f.speed," m/s")],["方向夹角",fmt(angle,"°",1)],
                 ["局部高度 Z",fmt(f.xyz[2]," m")],["虚拟区净空",fmt(f.clearance," m")]]);
    base(); curve();
  }
  function render() {
    stop();
    const personal = select.value==="local";
    data = personal ? local : records[Number(select.value)];
    frames=data.frames;
    const m=data.metrics, p=m.projection;
    $("error").hidden=true;
    $("origin").textContent=personal ? "本机记录 · 来源待核对" : "第三方实测 · EuRoC";
    $("source").textContent=personal ? "本地读取，未上传" : "参考轨迹 · 非本项目实飞";
    $("window").textContent=personal ? "原始采样" : "图形按 0.2 s 汇总";
    $("frame").textContent=data.frame;
    $("scope").textContent=(disk() ? "虚拟区为计算示例，不代表实地障碍或碰撞。" : "") +
      "统计基于原始采样，未执行避障策略。";
    $("virtual").hidden=!disk();
    $("jump").disabled=!disk();
    $("curve-title").textContent=disk() ? "虚拟区净空 / m" : "水平速度 / m/s";
    slider.max=frames.length-1;
    extent=[Infinity,-Infinity,Infinity,-Infinity];
    function include(x,y) {
      extent=[Math.min(extent[0],x),Math.max(extent[1],x),
              Math.min(extent[2],y),Math.max(extent[3],y)];
    }
    if(disk()) {
      const [x,y,r]=disk(); include(x-r,y-r);include(x+r,y+r);
    }
    low=Infinity;high=-Infinity;minIndex=0;
    values=frames.map((f,i)=>{
      include(...f.xyz);
      const v=disk()?f.clearance:f.speed;
      if (v!==null) {
        if (v<low) {low=v;minIndex=i;}
        high=Math.max(high,v);
      }
      return v;
    });
    if(!Number.isFinite(low)) {low=0;high=1;}
    if(low===high) high=low+1;
    list("stats",[["原始位姿",count(m.poses)],["水平航程",fmt(m.path_xy_m," m")],
                  ["数据断点",count(m.gap_count)],["夹角中位数",fmt(m.median_axis_course_deg,"°",1)]]);
    $("pairs").textContent=count(p.pairs)+" 对 · 共同预测窗口";
    $("errors").replaceChildren(...[["axis","传感器 +X 轴","amber"],["course","最近位移","teal"]].map(([k,label,cls])=>{
      const tr=document.createElement("tr"), th=node("th",label);
      th.className=cls;
      tr.append(th,node("td",fmt(p[k+"_median_error_m"]," m",3)),node("td",fmt(p[k+"_p95_error_m"]," m",3)));
      return tr;
    }));
    seek(personal?0:Math.floor(.37*frames.length));
  }
  function valid(d) {
    const n = x => Number.isFinite(x) && Math.abs(x) <= 1e12;
    const optional = x => x===null || n(x);
    const triple = a => Array.isArray(a)&&a.length===3&&a.every(n);
    return d?.schema==="risknav.trajectory.v1" && d.read_only===true &&
      typeof d.frame==="string" && d.frame.length<128 && d.metrics?.projection?.horizon_s===.5 &&
      n(d.metrics.duration_s) && d.metrics.duration_s>0 &&
      (d.virtual_disk===null || (triple(d.virtual_disk)&&d.virtual_disk[2]>0)) &&
      Array.isArray(d.frames) && d.frames.length>=2 && d.frames.length<=150000 &&
      d.frames.length===d.metrics.poses && d.frames[0].t===0 && d.frames[d.frames.length-1].t===d.metrics.duration_s &&
      d.frames.every((f,i,a) => n(f.t) && f.t>=0 && (!i||f.t>a[i-1].t) && triple(f.xyz) &&
        optional(f.axis)&&optional(f.course)&&optional(f.speed)&&
        (d.virtual_disk?n(f.clearance):f.clearance===null));
  }
  $("open").onclick=()=>$("file").click();
  $("file").onchange=async e=>{
    const file=e.target.files[0]; if(!file) return;
    try {
      if(file.size>40*1024*1024) throw new Error();
      const candidate=JSON.parse(await file.text());
      if(!valid(candidate)) throw new Error();
      local=candidate; localName=file.name;
      if(!select.querySelector('[value="local"]')) select.add(new Option(localName,"local"));
      select.querySelector('[value="local"]').textContent=localName;
      select.value="local"; render();
    } catch {
      $("error").textContent="记录无效。需要不超过 40 MB、15 万帧的 RiskNav 轨迹 JSON。";
      $("error").hidden=false;
    } finally {e.target.value="";}
  };
  $("save").onclick=()=>{
    const {frames,...report}=data;
    const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="risknav-summary.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $("play").onclick=play;
  $("back").onclick=()=>{stop();seek(idx-1);};
  $("next").onclick=()=>{stop();seek(idx+1);};
  $("jump").onclick=()=>{stop();seek(minIndex);};
  $("rate").onchange=()=>{if(animation){stop();play();}};
  $("curve").onclick=e=>{
    const target=(e.offsetX-42)/($("curve").clientWidth-48)*frames[frames.length-1].t;
    const i=frames.findIndex(f=>f.t>=target);
    stop();seek(i<0?frames.length-1:i);
  };
  slider.oninput=()=>{stop();seek(Number(slider.value));};
  select.onchange=render;
  records.forEach((r,i)=>select.add(new Option(r.source.sequence,String(i))));
  if (records.length) render();
  else { $("error").hidden=false; $("error").textContent="公开记录未加载"; }
  window.addEventListener("resize",()=>{if(data){base();curve();}});
})();
