import {mkdirSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {gzipSync,gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {housingMap,housingTask,housingScore,housingTotals} from "./ahead-trials.mjs";
import {denseCourts} from "./courts-plus.mjs";
import {aheadPolicy} from "./ahead-model.mjs";
import {localPolicy} from "./local-model.mjs";
import {readSelection,chosen,report,root,dir,weights,json,checksum} from "./models.mjs";
import {snapshot} from "./session.mjs";
import cfg from "./dense-protocol.json" with {type:"json"};

const smoke=process.argv.includes("--smoke"),resume=process.argv.includes("--resume");
const maps=smoke?cfg.maps.slice(0,2):cfg.maps;
const folder=resolve(root,smoke?"runs/fpv/dense/pilot2":"runs/fpv/dense/evaluation");
const output=resolve(report,"dense");
const methods=[{name:"geo",mode:"geo",actor:null}];
for(const seed of cfg.seeds){
  const local=localPolicy(seed),ahead=aheadPolicy(seed),ppo=chosen(readSelection(),"ppo",seed);
  methods.push({name:"ppo",mode:"ppo",actor:ppo});
  methods.push({name:"local-guided",mode:"guided",actor:local});
  methods.push({name:"local-guard",mode:"guard",actor:local});
  methods.push({name:"ahead-guided",mode:"guided",actor:ahead});
  methods.push({name:"ahead-guard",mode:"guard",actor:ahead});
}
const sourceFiles=["dense-protocol.json","dense-eval.mjs","courts-plus.mjs","courts.mjs","ahead-trials.mjs",
  "ahead-model.mjs","ahead.mjs","ahead.json","ahead-validate.mjs","ahead-worker.mjs","ahead.py","local-model.mjs",
  "specialist.mjs","local.json","district-trials.mjs","district-protocol.json","districts.mjs","subgoal.mjs",
  "alleys.mjs","navigator.mjs","scene.mjs","dynamics.mjs","session.mjs","../world.mjs"];
const manifest={config:checksum(resolve(dir,"dense-protocol.json")),
  ahead:checksum(resolve(report,"ahead/selection.json")),local:checksum(resolve(report,"local/selection.json")),
  ppo:checksum(resolve(weights,"selection.json")),
  sources:Object.fromEntries(sourceFiles.map(f=>[f,checksum(resolve(dir,f))])),
  maps,scenes:cfg.scenes,checks:cfg.checks,caps:cfg.caps,
  methods:methods.map(({name,mode,actor})=>({name,mode,seed:actor?.seed??0,
    version:actor?.version??"none",steps:actor?.steps??0}))};
const lock=resolve(folder,"manifest.json"),signature=JSON.stringify(manifest);
mkdirSync(folder,{recursive:true});
if(existsSync(lock))assert.equal(JSON.stringify(JSON.parse(readFileSync(lock))),signature,"Resume manifest mismatch");
else json(lock,manifest);
const fileFor=key=>resolve(folder,key+".json.gz"),records=[];
for(const map of maps){
  const base=housingMap("courts",map);
  const sceneWorlds={courts:base,dense:denseCourts(map)};
  for(const scene of cfg.scenes)for(const name of cfg.checks)for(const cap of cfg.caps){
    const task=housingTask(base,name,cap);
    for(const m of methods){
      const key=[scene,map,name,cap,m.name,m.actor?.seed??0].join(".");
      const file=fileFor(key);
      let row;
      if(resume&&existsSync(file))row=JSON.parse(gunzipSync(readFileSync(file)));
      else{
        const w=sceneWorlds[scene];
        const {run,result}=housingScore(w,task,m.mode,m.actor,true,false);
        const info=snapshot(run);
        assert.equal(info.logs.length,info.decisions);
        assert.equal(result.invalid,1);
        assert.ok(result.decisions>0||result.status==="unreachable");
        row={...result,method:m.name,scene,map,layout:w.seed,buildings:w.buildings.length,
          baseBuildings:base.buildings.length,addedBuildings:w.addedBuildings??0,
          passages:w.passages.length,key};
        assert.ok(row.changed<=(name==="switch"?3:0));
        if(row.status==="arrived")assert.equal(row.changed,name==="switch"?3:0);
        const trace={...info,scene,profile:w.profile,layoutType:w.layoutType??"baseline",record:row,
          logs:info.logs.map(({inferenceMs,...d})=>d)};
        const packed=gzipSync(JSON.stringify(trace),{level:1});
        mkdirSync(resolve(folder,"traces"),{recursive:true});
        writeFileSync(resolve(folder,"traces",key+".json.gz.tmp"),packed);
        writeFileSync(resolve(folder,"traces",key+".json.gz"),packed);
        writeFileSync(file,gzipSync(JSON.stringify(row),{level:1}));
        const sample=resolve(folder,"examples",scene+"-"+m.name+"-"+result.status+".json.gz");
        if(!existsSync(sample)){
          mkdirSync(resolve(folder,"examples"),{recursive:true});
          writeFileSync(sample,gzipSync(JSON.stringify(trace),{level:6}));
        }
      }
      records.push(row);
    }
  }
  console.log(smoke?"smoke":"test",map,records.length);
}
const expected=maps.length*cfg.scenes.length*cfg.checks.length*cfg.caps.length*methods.length;
assert.equal(records.length,expected);
const names=[...new Set(methods.map(m=>m.name))];
const rollup=rows=>Object.fromEntries(names.map(name=>{
  const group=rows.filter(r=>r.method===name);
  return [name,group.length?{...housingTotals(group),seeds:[...new Set(group.map(r=>r.seed).filter(Boolean))]}:null];
}));
const groups=Object.fromEntries(cfg.scenes.map(scene=>[scene,rollup(records.filter(r=>r.scene===scene))]));
const byCap=Object.fromEntries(cfg.scenes.flatMap(scene=>cfg.caps.map(cap=>[
  scene+"."+cap,rollup(records.filter(r=>r.scene===scene&&r.cap===cap))
])));
const byCase=Object.fromEntries(cfg.scenes.flatMap(scene=>cfg.checks.map(name=>[
  scene+"."+name,rollup(records.filter(r=>r.scene===scene&&r.name===name))
])));
const paired={};
for(const name of names){
  const pairedMaps=maps.map(map=>{
    const rows=records.filter(r=>r.map===map&&r.method===name);
    const base=rows.filter(r=>r.scene==="courts"),dense=rows.filter(r=>r.scene==="dense");
    assert.equal(base.length,dense.length);
    return {base,dense};
  });
  const success=rows=>rows.filter(r=>r.status==="arrived").length/Math.max(1,rows.length);
  const a=records.filter(r=>r.scene==="courts"&&r.method===name);
  const b=records.filter(r=>r.scene==="dense"&&r.method===name);
  const difference=success(b)-success(a);
  let state=cfg.seed>>>0;
  const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296};
  const sample=[];
  for(let i=0;i<10000;i++){
    const draw=[];
    for(let j=0;j<pairedMaps.length;j++)draw.push(pairedMaps[Math.floor(random()*pairedMaps.length)]);
    sample.push(success(draw.flatMap(x=>x.dense))-success(draw.flatMap(x=>x.base)));
  }
  sample.sort((x,y)=>x-y);
  paired[name]={base:success(a),dense:success(b),difference,CI95MapBootstrap:[sample[249],sample[9749]]};
}
const results={n:records.length,mapCount:maps.length,tasksPerScene:maps.length*cfg.checks.length*cfg.caps.length,
  methods:groups,byCap,byCase,paired};
const csv=["scene,map,case,cap,method,seed,steps,status,seconds,distance_m,mean_speed_mps,peak_mps,min_clearance_m,edits,decisions,passages,collisions",
  ...records.map(r=>[r.scene,r.map,r.name,r.cap,r.method,r.seed??0,r.steps??0,r.status,r.seconds,r.metres,
    r.meanSpeed,r.peak,r.free,r.edits,r.decisions,r.portals,r.collisions??0].join(","))].join("\n")+"\n";
if(!smoke){
  mkdirSync(output,{recursive:true});
  json(resolve(output,"results.json"),results);
  writeFileSync(resolve(output,"episodes.csv"),csv);
  manifest.outputs={results:checksum(resolve(output,"results.json")),episodes:checksum(resolve(output,"episodes.csv"))};
  json(resolve(output,"manifest.json"),manifest);
  const lines=["# 高密住宅对照（独立测试）","","| 方法 | 基础到达 | 高密到达 | 高密碰撞 | 高密改写率 | 高密均速 | 成功回合净空 |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...names.map(name=>{
      const a=groups.courts[name],b=groups.dense[name];
      return "| "+name+" | "+a.arrived+"/"+a.n+" | "+b.arrived+"/"+b.n+" | "+b.collision+
        " | "+(100*b.editRate).toFixed(2)+"% | "+(b.meanSpeed??0).toFixed(2)+" m/s | "+
        (b.successfulMinimum??0).toFixed(2)+" m |";
    }),"","地图配对成功率差（高密减基准）：",
    ...names.map(n=>"- "+n+"："+(100*paired[n].difference).toFixed(2)+" 个百分点；地图 bootstrap 95% 区间 "+
      (100*paired[n].CI95MapBootstrap[0]).toFixed(2)+" 至 "+(100*paired[n].CI95MapBootstrap[1]).toFixed(2)+"。"),
    "","每组 "+maps.length+" 张地图 × 4 类任务 × 3 档速度。两种街区共享地图种子和挑战生成规则；每个 PPO 方法使用 3 个固定训练种子。过滤器与路线搜索配置不变。以地图为单位配对抽样 10,000 次，不把同一地图内多个回合视为独立地图。完整回合表、随机种子、权重清单与源码哈希在本目录。",
    "","这只检验同一程序化街区生成器中增加巷间通道的变化，不代表泛化到武汉真实街区。"];
  writeFileSync(resolve(output,"README.md"),lines.join("\n")+"\n");
}
console.log(JSON.stringify(groups,null,2));
