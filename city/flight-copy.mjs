export const english=()=>document.documentElement.lang==="en-GB";
export const local=(zh,en)=>english()?en:zh;
const layouts={
  "蛇山林地":"Snake Hill","倒木与林隙":"Fallen trunks","山岩与林脊":"Rocky ridge","疏林坡地":"Open hillside",
  "楚河汉街":"Han Street","滨水集市":"Riverside market","沿河长廊":"Promenade","临街码头":"Pier",
  "光谷广场":"Optics Valley","环岛分流":"Roundabout","多向路口":"Junction","公交枢纽":"Bus station",
  "光谷天地":"Shopping district","街巷绕行":"Detour","连桥商区":"Skybridge","街角广场":"Corner plaza",
  "武昌街坊":"Wuchang","连廊里巷":"Arcade","天井与院落":"Courtyard","楼间穿行":"Building gaps",
  "斜巷与庭树":"Garden lanes","长街与支路":"Side roads","高层与窄巷":"High rises",
  "加密里弄":"Dense lanes","庭院支巷":"Courtyard alleys","窄巷折返":"Alley return",
  "密集里弄穿梭":"Dense housing","院落交错穿梭":"Staggered courts","窄巷连续穿梭":"Narrow passages",
  "穿过主巷":"Main alley","沿街转入支巷":"Side alley","跨区绕行":"Cross district","巷口折返":"Return flight"
};
const labels={
  ...layouts,"已到达":"Arrivals","途中改点":"Retargets","平均速度":"Mean speed","最高速度":"Peak speed",
  "干预率":"Override rate","异常目标":"Rejected targets","任务失败":"Failed tasks","最小净空":"Min. clearance",
  "总决策":"Decisions","训练步数":"Training steps","控制周期":"Control period","积分频率":"Physics","无":"None",
  "任务开始":"Mission started","控制器切换":"Controller changed","目标无效":"Invalid target",
  "安全干预 · 净空":"Override: clearance","安全干预 · 进展":"Override: progress","碰撞":"Collision","任务超时":"Timeout",
  "无法规划":"No route","中街封路":"Road closed","中街恢复通行":"Road reopened","切换至自由任务":"Manual mission",
  "切换限速":"Speed limit changed","连续巡航":"Auto cruise","复算与归档一致":"Matches archive","复算与归档不同":"Archive differs",
  "未找到可用新目标":"No new target available","当前任务不能变更通道":"Cannot change this road",
  "无人机距施工区过近，保持通行":"Drone too close to the works. Road left open.",
  "目标在施工区内，请先改点":"Select a target outside the works first.",
  "中街已封闭":"Road closed","路线更新":"Route updated","局部感知":"Local sensing",
  "建筑":"Building","树木":"Tree","路灯":"Lamp","动态车辆":"Vehicle","停放车辆":"Parked car","动态无人机":"Drone",
  "地面":"Ground","试验边界":"Boundary","行人":"Pedestrian","岩石":"Rock","树桩":"Stump","倒木":"Log",
  "门架":"Gate","灯具":"Light","支柱":"Column","街灯":"Street light","施工围挡":"Barrier","摊亭":"Kiosk",
  "雨棚":"Canopy","门楣":"Lintel","连桥":"Bridge","架空层":"Passage","路牌":"Sign","公交站":"Bus stop",
  "花池":"Planter","长椅":"Bench","护栏":"Railing","码头":"Pier","系缆柱":"Bollard","环岛展厅":"Pavilion","隔离墩":"Divider",
  "标准林地":"Forest","汉街街道":"Han Street","密林压力":"Dense forest","光谷环岛":"Roundabout","光谷商街":"Shopping street",
  "远目标":"Distant target","反向改点":"Reverse target","连续三次改点":"Three retargets","近障目标":"Near obstacle",
  "动态交会":"Encounter","移动通道":"Moving corridor","往返水岸":"Waterfront return","跨岛改点":"Cross island",
  "途中封路":"Road closure","楼群穿巷":"Housing","跨区":"Cross district","三次改点":"Three retargets",
  "主试验":"Primary trials","压力试验":"Stress tests","五类街区":"All districts","到达":"Arrived","超时":"Timeout","无路":"No route"
};
export function translate(value){
  if(!english()||typeof value!=="string")return value;
  if(Object.hasOwn(labels,value))return labels[value];
  return value.split(" · ").map(part=>labels[part]??part.replace("目标更新","Target updated").replace("误差","error")).join(" · ");
}

export function targetHint(s,paused,trial){
  if(!s)return ["loading",local("正在载入地图","Loading map")];
  if(s.status==="collision")return ["invalid",local("碰撞后请先重置任务","Collision. Reset to fly again.")];
  if(s.status==="arrived")return ["ready",local("已到达，点选空地开始下一程","Arrived. Select another target.")];
  if(s.status!=="flying")return ["invalid",local("请在地图上重新选点",s.status==="timeout"?"Timed out. Pick a new target.":"No route. Pick a new target.")];
  if(trial)return ["paused",local("点选空地将退出复跑，接管目标","Select a target to leave the trial.")];
  if(paused&&!s.frame)return ["ready",local("点选地图空地，设置目标并起飞","Click an open spot to set a target and fly.")];
  if(paused)return ["paused",local("已暂停，可改点后继续飞行","Paused. Pick a target, then resume.")];
  return ["flying",local("飞行中可随时点击空地更换目标","Click another open spot to retarget.")];
}
