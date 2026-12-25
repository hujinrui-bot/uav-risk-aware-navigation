// Static labels are captured before the renderer replaces icons or counters.
const labels={
  "航迹":"RiskNav","三维导航":"UAV simulation","选择场景":"Scene","林地与街道":"Forest and streets",
  "黄鹤楼 · 林地":"Yellow Crane Forest","楚河汉街 · 滨水":"Han Street waterfront","光谷广场 · 环岛":"Optics Valley Square",
  "光谷天地 · 商街":"Optics Valley shops","住宅区穿梭":"Residential flights","武昌街坊 · 楼群":"Wuchang blocks",
  "错落里弄 · 支巷":"Side streets","高密住宅 · 穿巷":"Narrow alleys","密集住宅 · 房屋穿梭":"Residential maze",
  "蛇山北 · 地图巷道":"Snake Hill lanes","切换场景":"Change scene","切换导航控制器":"Change controller",
  "导航控制器":"Navigation controller","街区专项 PPO":"Specialist PPO","专项 PPO 全保护":"PPO 4L + guard",
  "专项 PPO 引导":"PPO 4L + guide","原版 PPO 与对照":"Original PPO and baselines","PPO 全保护":"PPO + guide + guard",
  "裸 PPO":"PPO only","PPO + 引导":"PPO + guide","PPO + 过滤":"PPO + filter","PPO 无历史":"PPO w/o history",
  "几何导航":"Geometric","独立测试与复跑":"Independent trials","复跑实验":"Trials","画质":"Quality",
  "流畅":"Low","均衡":"Balanced","精细":"High","研究说明":"About the study","三维第一视角":"Drone camera",
  "正在加载":"Loading","第一视角":"FPV","航速":"Speed","离地":"Height","目标距离":"To target","当前净空":"Clearance",
  "全屏":"Full screen","初始化三维环境":"Initialising simulation","重新加载":"Retry","目标地图":"Target map",
  "缩小":"Zoom out","放大":"Zoom in","定位无人机":"Centre on drone","显示全图":"Fit map",
  "点选导航目标":"Select a flight target","切换任务布局，重新开始":"Restart with another layout",
  "切换任务布局":"Layout","换一组障碍并重新开始":"Shuffle layout and restart","切换施工围挡":"Toggle road closure",
  "封闭中街":"Close road","本机":"Drone","目标":"Target","动态障碍":"Moving","规划":"Route",
  "当前任务":"Mission","待命":"Standby","尚未设置目标":"No target","速度上限":"Speed limit","限速":"Limit",
  "历史最小净空":"Min. clearance","过滤器改写次数 / 总决策数":"Commands changed by the filter / total decisions",
  "自动干预 / 决策":"Overrides / decisions","碰撞次数":"Collisions","策略版本":"Policy","几何基线":"Geometric",
  "飞行详情":"Flight details","开始飞行":"Start flight","重置本次任务":"Reset flight",
  "随机可用目标":"Choose a random valid target","随机目标":"Random target","连续巡航":"Auto cruise",
  "连续录像":"Recordings","二维对照":"2D trials","飞行记录":"Telemetry","源代码":"Source code",
  "实验详情":"Details","关闭":"Close","自动过滤":"Safety filter","每个决策周期最多记一次":"At most one override per decision",
  "净空记录":"Clearance","· 米 ·":" · metres · ","橙色为干预":"Overrides in orange",
  "逐次决策与传感器":"Decisions and sensors","前一段干预":"Previous override","决策时刻":"Decision time",
  "后一段干预":"Next override","网络动作":"Policy action","请求 X Y Z":"Request X Y Z","执行 X Y Z":"Issued X Y Z",
  "预测净空":"Forecast","当时净空":"Clearance","速度单位 m/s · 预测接触不等于实际碰撞":"Speed in m/s · Predicted contact is not an actual collision",
  "三层测距":"Range sensors","子目标为前方 · 越亮越近":"Forward faces the waypoint · Brighter is closer",
  "三层、每层 16 个扇区的局部障碍观测":"Three layers of 16 obstacle sectors","任务与干预":"Mission log",
  "导出观测、决策与轨迹":"Export flight data (JSON)","比较范围":"Compare","所选场景":"Scene",
  "场景与限速":"Scene + limit","全部街区":"All districts","控制器":"Controller","回合":"Runs","到达率":"Arrival",
  "碰撞率":"Crash","干预率":"Override","复跑任务":"Recompute a trial","案例":"Example","自选任务":"Custom trial",
  "街坊楼间穿行":"Between buildings","光谷天地 · 飞行中封路":"Street closure in flight","汉街 · 往返水岸":"Waterfront return",
  "光谷广场 · 跨岛改点":"Retarget across the roundabout","林间动态交会":"Forest encounter","街道碰撞 · 仅过滤":"Street collision · filter only",
  "绕楼超时 · 仅过滤":"Block timeout · filter only","试验场":"Scene","地图编号":"Map","任务":"Task","限速 (m/s)":"Limit (m/s)",
  "训练种子":"Training seed","重新计算并起飞":"Run trial","仿真范围":"Simulation scope","连续录像与净空记录":"Recordings",
  "只读飞行记录":"Read-only telemetry","任务判据":"Arrival criteria","控制与证据":"Control and evidence",
  "© OpenStreetMap 贡献者":"© OpenStreetMap contributors","代码与实验协议":"Code and protocol","参考与许可":"References and licences",
  "测试数据与曲线":"Results and plots","旋翼声":"Rotor sound"
};
const notes=[
  "The 200 × 120 m scenes are synthetic. The Snake Hill map uses 104 building footprints and selected streets from open map data. Heights, façades, vegetation and traffic are simulated. Free flights are separate from evaluation trials.",
  "Arrival requires a 3D distance of at most 1.6 m and speed at most 2.5 m/s. Map coordinates use metres, with X increasing right and Z down. Selected targets are 3.25 m above ground.",
  "Dashed green boxes mark passages under buildings. Orange dots are pedestrians and orange arrows are moving vehicles or drones. The shopping street has a switchable road closure.",
  "Physics runs at 60 Hz and control at 10 Hz. The policy uses the goal, velocity, attitude, three layers of simulated range readings and moving obstacle history. It requests three-axis velocities. Camera frames are for display only.",
  "In guarded navigation, A* supplies waypoints, PPO requests velocities and a predictor may replace unsafe or ineffective commands. The geometric baseline uses the same guidance and filter. PPO only and PPO without history use neither. Arrival is not guaranteed.",
  "PPO 4L was fine-tuned for local navigation in five environments, with extra housing and forest training. Its two variants share weights; only the guarded variant enables filtering. PPO 4 is the original policy.",
  "Overrides are automatic changes to a velocity request, not manual interventions. Ten consecutive changes in one second count as ten overrides in one segment. Forecast contact does not mean a crash was prevented."
];

export function setupLanguage(){
  const toggle=document.getElementById("language");
  const translations=[];
  const paragraphs=[...document.querySelectorAll("#method p")].filter(p=>!p.children.length);
  paragraphs.forEach((p,i)=>{labels[p.textContent.trim()]=notes[i]});
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){
    const node=walk.currentNode,zh=node.data,key=zh.trim();
    if(Object.hasOwn(labels,key))translations.push(en=>{node.data=en?zh.replace(key,labels[key]):zh});
  }
  for(const attr of ["title","aria-label","label"]){
    for(const el of document.querySelectorAll("["+attr+"]")){
      const key=el.getAttribute(attr);
      if(Object.hasOwn(labels,key))translations.push(en=>el.setAttribute(attr,en?labels[key]:key));
    }
  }
  function set(en){
    document.documentElement.lang=en?"en-GB":"zh-CN";
    document.title=en?"RiskNav · UAV navigation simulator":"航迹 · 无人机三维导航实验室";
    for(const translate of translations)translate(en);
    toggle.textContent=en?"中文":"EN";
    toggle.title=en?"切换到中文":"Switch to English";
    toggle.setAttribute("aria-label",toggle.title);
  }
  const lang=new URLSearchParams(location.search).get("lang");
  let preference;
  try{preference=localStorage.getItem("risknav.language")}catch{}
  set((lang||preference||navigator.language).toLowerCase().split("-")[0]!=="zh");
  toggle.addEventListener("click",()=>{
    const en=document.documentElement.lang==="zh-CN";
    set(en);
    try{localStorage.setItem("risknav.language",en?"en":"zh")}catch{}
  });
}
