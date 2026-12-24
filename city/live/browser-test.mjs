import {chromium} from "playwright-core";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import assert from "node:assert/strict";
import {valid,atGround} from "./scene.mjs";
import {district,initialSeed} from "./districts.mjs";
import {projection} from "./projection.mjs";

const dir=fileURLToPath(new URL("../../runs/live/",import.meta.url));
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",
  args:["--enable-gpu","--ignore-gpu-blocklist","--use-angle=d3d11","--force-high-performance-gpu"]});
const results=[];
try{
  for(const [width,height] of [[1440,900],[1366,768],[1920,1080],[390,844],[320,740]]){
    const page=await browser.newPage({viewport:{width,height},acceptDownloads:true});
    const errors=[];
    page.on("pageerror",e=>{errors.push(e.message);console.log(e)});
    page.on("console",m=>{if(m.type()==="error"){errors.push(m.text());console.log(m.text().slice(0,1150))}});
    await page.goto(process.env.APP_URL||new URL("../../docs/index.html",import.meta.url).href);
    await page.locator("#loading").waitFor({state:"hidden",timeout:40000});
    const shot=async label=>page.screenshot({path:join(dir,width+"-"+label+".jpg"),quality:92,fullPage:true});
    const overflow=await page.evaluate(()=>document.body.scrollWidth>innerWidth);
    assert.equal(overflow,false);
    assert.equal(await page.locator("#mode").inputValue(),"local-guard");
    assert.ok(await page.locator("#model").innerText().then(t=>t.includes("PPO")));
    await shot("forest");
    const pixels=async()=>page.locator("#fpv").evaluate(canvas=>{
      const gl=canvas.getContext("webgl2");
      const buf=new Uint8Array(4*canvas.width*canvas.height);
      return new Promise(resolve=>{
        requestAnimationFrame(()=>{
          gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,buf);
          let energy=0,vary=0;
          for(let i=0;i<buf.length;i+=400){energy+=buf[i];vary+=Math.abs(buf[i]-buf[i+1])}
          resolve({energy,vary});
        });
      });
    });
    await page.locator("#play").click();
    await page.waitForFunction(()=>parseFloat(document.querySelector("#speed").innerText)>1);
    const a=await pixels();
    await page.waitForFunction(()=>parseFloat(document.querySelector("#speed").innerText)>4);
    await page.waitForTimeout(240);
    const b=await pixels();
    assert.ok(a.energy>5000&&b.energy>5000&&a.vary>200&&b.vary>200);
    assert.notEqual(a.energy,b.energy);
    console.log("canvas",a,b);
    const map=page.locator("#map");
    const target=page.locator("#goal");
    const place=async(x,z)=>{
      const box=await map.boundingBox();
      const [a,b]=projection(Math.round(box.width),Math.round(box.height)).toMap(x,z);
      await map.click({position:{x:a,y:b}});
    };
    const goal=await target.innerText();
    await place(89,0);
    assert.notEqual(goal,await target.innerText());
    await page.waitForTimeout(260);
    await place(-89,0);
    assert.equal(await page.locator("#state").innerText(),"导航中");
    await page.waitForTimeout(350);
    await page.locator("#play").click();
    await shot("moving");
    const world=district("tower");
    const choice=world.trees.find(t=>valid(world,atGround(world,t.x+4,t.z),null,2.1));
    assert.ok(choice);
    await place(choice.x+4,choice.z);
    assert.equal(await page.locator("#state").innerText(),"已暂停");
    await page.locator("#zoomIn").click();
    await page.locator("#locate").click();
    await page.locator("#bounds").click();
    await page.locator("#play").click();
    await page.waitForTimeout(390);
    await page.locator("#details").click();
    await shot("details");
    await page.locator("#trace summary").click();
    await page.locator("#tickIndex").fill("0");
    assert.match(await page.locator("#instant").innerText(),/^0\.0 s · PPO/);
    await shot("trace");
    assert.ok(await page.locator("#panel").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const dl=page.waitForEvent("download");
    await page.locator("#download").click();
    const flight=JSON.parse(readFileSync(await (await dl).path(),"utf8"));
    assert.equal(flight.targets.length,4);
    assert.equal(flight.audit.edits,flight.interventions);
    assert.equal(flight.audit.retained+flight.audit.edits,flight.decisions);
    assert.ok(flight.logs.length>0&&flight.model.steps>0);
    assert.equal(flight.model.version,"fpv-4-local");
    assert.ok(flight.logs.every(d=>d.model.version==="fpv-4-local"));
    assert.ok(flight.logs.some(d=>d.obs.length===72&&d.action.length===3&&d.mode==="guard"&&d.model.steps===flight.model.steps));
    for(const goal of flight.targets.slice(1)){
      const applied=flight.logs.find(d=>d.goal===goal.number);
      assert.ok(applied&&applied.t>=goal.time&&applied.t-goal.time<=.101);
    }
    for(let j=1;j<flight.logs.length;j++){
      const a=flight.logs[j-1],b=flight.logs[j];
      assert.ok(Math.hypot(...a.x.map((x,i)=>x-b.x[i]))<1.26);
    }
    await page.locator("#close").click();
    await page.locator("#scene").selectOption("han");
    await page.locator("#loading").waitFor({state:"hidden",timeout:30000});
    await shot("street");
    assert.equal(await page.locator("#layout option").count(),13);
    const previous=await target.innerText();
    const building=district("han").buildings[0];
    await place(building.x,building.z);
    assert.equal(await target.innerText(),previous);
    assert.match(await page.locator("#notice").innerText(),/原目标保留/);
    await page.locator("#mode").selectOption("geo");
    assert.match(await page.locator("#model").innerText(),/几何/);
    await page.locator("#mode").selectOption("guard");
    await page.locator("[data-v='8']").click();
    assert.equal(await page.locator("[data-v='8']").getAttribute("aria-pressed"),"true");
    await page.locator("#play").click();
    await page.waitForFunction(()=>parseFloat(document.querySelector("#speed").innerText)>2);
    await page.locator("#reset").click();
    await page.locator("#loading").waitFor({state:"hidden"});
    assert.equal(await page.locator("#clock").innerText(),"00:00");
    if(width===1440){
      await page.locator("#study").click();
      await page.locator("#examples").selectOption("hit");
      assert.match(await page.locator("#expected").textContent(),/碰撞/);
      await shot("experiment");
      await page.locator("#launchTest").click();
      await page.waitForFunction(()=>document.querySelector("#state").innerText==="发生碰撞");
      assert.match(await page.locator("#trialState").textContent(),/与归档一致/);
      await shot("failure");
      await page.locator("#details").click();
      await page.locator("#trace summary").click();
      await page.locator("#prevEdit").click();
      assert.match(await page.locator("#instant").innerText(),/^0\.5 s · PPO · 359 · 净空/);
      assert.match(await page.locator("#prediction").innerText(),/0\.59 → 0\.31/);
      await shot("choice");
      await page.locator("#close").click();
      await page.locator("#study").click();
      await page.locator("#testMode").selectOption("guard");
      await page.locator("#launchTest").click();
      await page.waitForFunction(()=>document.querySelector("#state").innerText==="导航中");
      await place(85,0);
      await page.locator("#trialState").waitFor({state:"hidden"});
      assert.match(await page.locator("#notice").textContent(),/目标已更新/);
      await page.locator("[data-v='11']").click();
      await page.locator("#reset").click();
      await page.locator("#loading").waitFor({state:"hidden"});
      assert.equal(await page.locator("#trialState").isVisible(),false);
      assert.equal(await page.locator("#layout").inputValue(),"0");
      await page.locator("#mode").selectOption("local-guard");
      for(const key of ["plaza","tiandi","lanes"]){
        await page.locator("#scene").selectOption(key);
        await page.locator("#loading").waitFor({state:"hidden",timeout:30000});
        await page.locator("#quality").selectOption(key==="tiandi"?"1":"2");
        await page.locator("#play").click();
        await page.waitForFunction(()=>parseFloat(document.querySelector("#speed").innerText)>3);
        const sample=await pixels();
        assert.ok(sample.energy>5000&&sample.vary>200);
        await shot(key);
        if(key==="tiandi"){
          const initial=await target.innerText();
          await page.locator("#gate").click();
          await page.waitForTimeout(400);
          assert.equal(await page.locator("#gate").getAttribute("aria-pressed"),"true");
          assert.equal(await target.innerText(),initial);
          await shot("closed");
          await page.locator("#gate").click();
          assert.equal(await page.locator("#gate").getAttribute("aria-pressed"),"false");
        }
        if(key==="lanes"){
          assert.equal(await page.locator("#layout option").count(),12);
          await page.waitForFunction(()=>document.getElementById("clock").textContent>="00:04");
          await shot("lanes-flight");
          await page.locator("#shuffle").click();
          await page.locator("#loading").waitFor({state:"hidden"});
          assert.notEqual(await page.locator("#layout").inputValue(),"0");
          assert.equal(await page.locator("#clock").innerText(),"00:00");
          await page.locator("#layout").selectOption("2");
          await page.locator("#loading").waitFor({state:"hidden"});
          const passage=district("lanes",initialSeed("lanes")+2).passages[4];
          await place(passage.x,passage.z);
          assert.equal(await page.locator("#state").innerText(),"导航中");
          await shot("lanes-alt");
        }
      }
      await page.locator("#scene").selectOption("han");
      await page.locator("#loading").waitFor({state:"hidden"});
      await place(-55,-49);
      await page.waitForFunction(()=>document.getElementById("clock").textContent>="00:05");
      await shot("quay");
      await page.locator("#layout").selectOption("-1");
      await page.locator("#loading").waitFor({state:"hidden"});
      assert.equal(await page.locator("#layout").inputValue(),"-1");
      await page.locator("#study").click();
      await page.locator("#examples").selectOption("housing");
      assert.equal(await page.locator("#testScene").inputValue(),"district_lanes");
      assert.equal(await page.locator("#testMode").inputValue(),"local-guard");
      assert.equal(await page.locator("#testTable tr").count(),8);
      assert.match(await page.locator("#testHeading").innerText(),/2,?640/);
      await page.locator("#scope").selectOption("speed");
      assert.match(await page.locator("#testHeading").innerText(),/880/);
      await page.locator("#scope").selectOption("all");
      assert.match(await page.locator("#testHeading").innerText(),/13,?200/);
      await page.locator("#scope").selectOption("scene");
      assert.ok(await page.locator("#launchTest").evaluate(button=>{
        const box=button.getBoundingClientRect(),panel=button.closest("dialog").getBoundingClientRect();
        return box.top>panel.top&&box.bottom<=panel.bottom&&box.bottom<=innerHeight;
      }));
      const archived=await page.locator("#expected").textContent();
      await page.locator("#testMode").selectOption("guard");
      assert.notEqual(await page.locator("#expected").textContent(),archived);
      await page.locator("#testMode").selectOption("local-guard");
      assert.equal(await page.locator("#expected").textContent(),archived);
      await shot("study-housing");
      await page.locator("#launchTest").click();
      await page.locator("#loading").waitFor({state:"hidden"});
      await page.waitForFunction(()=>document.querySelector("#trialState").textContent.includes("与归档"),null,{timeout:78000});
      assert.match(await page.locator("#trialState").innerText(),/与归档一致/);
      await shot("housing-verdict");
      await page.locator("#study").click();
      await page.locator("#examples").selectOption("diversion");
      await page.locator("#launchTest").click();
      await page.locator("#gate[aria-pressed=true]").waitFor({timeout:13500});
      assert.ok(await page.locator("#trialState").isVisible());
      const prior=await page.locator("#clock").innerText();
      await page.locator("#gate").click();
      assert.equal(await page.locator("#gate").getAttribute("aria-pressed"),"false");
      assert.equal(await page.locator("#trialState").isVisible(),false);
      assert.ok(await page.locator("#clock").innerText()>=prior);
      await page.locator("#mode").selectOption("local-guided");
      await page.locator("#details").click();
      const exportData=page.waitForEvent("download");
      await page.locator("#download").click();
      const info=JSON.parse(readFileSync(await (await exportData).path(),"utf8"));
      assert.equal(info.mode,"guided");
      assert.equal(info.model.version,"fpv-4-local");
      assert.ok(info.events.some(r=>r.label==="切换至自由任务"));
      assert.ok(info.events.some(r=>r.closed));
      assert.ok(info.events.some(r=>r.closed===false));
      await page.locator("#close").click();
      const permalink=new URL(page.url());
      permalink.search="?scene=lanes&layout=1";
      await page.goto(permalink.href);
      await page.locator("#loading").waitFor({state:"hidden",timeout:30000});
      assert.equal(await page.locator("#scene").inputValue(),"lanes");
      assert.equal(await page.locator("#layout").inputValue(),"1");
      assert.equal(await page.locator("#state").innerText(),"待起飞");
      await shot("permalink");
    }
    if(width===390){
      await page.locator("#scene").selectOption("tiandi");
      await page.locator("#loading").waitFor({state:"hidden"});
      await page.locator("#gate").click();
      await shot("mobile-closed");
      await page.locator("#study").click();
      await page.locator("#examples").selectOption("stuck");
      await shot("experiment");
      await page.locator("#close").click();
    }
    assert.deepEqual(errors,[]);
    results.push({width,height,overflow,a,b,goals:flight.targets.length,logs:flight.logs.length,model:flight.model,errors});
    await page.close();
    if(process.argv.includes("--quick"))break;
  }
  writeFileSync(join(dir,"browser.json"),JSON.stringify(results,null,2)+"\n");
}finally{await browser.close()}
