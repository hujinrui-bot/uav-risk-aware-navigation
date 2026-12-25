import {chromium} from "playwright-core";
import {readFileSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {root} from "./models.mjs";
import {homeCourts} from "./courts-homes.mjs";
import {projection} from "./projection.mjs";
const out=resolve(root,"runs/live");
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",
  args:["--enable-gpu","--ignore-gpu-blocklist","--use-angle=d3d11","--force-high-performance-gpu"]});
const scene=homeCourts(81401);
const url=new URL("../../docs/index.html?scene=homes",import.meta.url);
try{
  for(const [width,height] of [[1440,900],[1366,768],[390,844],[320,740]]){
    const british=width===1440||width===390;
    const page=await browser.newPage({viewport:{width,height},locale:british?"en-GB":"zh-CN",hasTouch:width<500});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    const el=id=>page.locator("#"+id);
    const shot=name=>page.screenshot({path:resolve(out,width+"-visitor-"+name+".jpg"),quality:88});
    // Inspect the real output bus, including gain ramps, without a microphone.
    await page.addInitScript(()=>{
      window.drives=[];
      const connect=AudioNode.prototype.connect;
      AudioNode.prototype.connect=function(target,...args){
        if(target instanceof AudioDestinationNode){
          const meter=this.context.createAnalyser();
          connect.call(this,meter);
          window.level=()=>{
            const samples=new Float32Array(meter.fftSize);
            meter.getFloatTimeDomainData(samples);
            return Math.sqrt(samples.reduce((a,x)=>a+x*x,0)/samples.length);
          };
        }
        if(this instanceof OscillatorNode)drives.push(this.frequency);
        return connect.call(this,target,...args);
      };
    });
    await page.goto(url.href+(british?"":"&lang=en"));
    await el("loading").waitFor({state:"hidden",timeout:45000});
    await shot("ready");
    assert.equal(await page.evaluate(()=>document.documentElement.lang),"en-GB");
    assert.match(await el("guideText").innerText(),/set a target and fly/);
    assert.equal(await page.evaluate(()=>document.body.scrollWidth>innerWidth),false);
    assert.equal(await page.evaluate(()=>window.drives.length),0);
    const place=async({x,z})=>{
      const box=await el("map").boundingBox();
      const [left,top]=projection(Math.round(box.width),Math.round(box.height)).toMap(x,z);
      const point={position:{x:left,y:top}};
      if(width<500)await el("map").tap(point);
      else await el("map").click(point);
    };
    const initial=await el("goal").textContent();
    await place(scene.buildings[0]);
    assert.equal(await el("goal").textContent(),initial);
    assert.match(await el("guideText").innerText(),/Blocked/);
    await place(scene.passages.find(p=>p.x>45));
    assert.match(await el("guideText").innerText(),/retarget/);
    const target=await el("goal").innerText();
    assert.notEqual(target,initial);
    await page.waitForFunction(()=>window.level?.()>.001);
    const before=await page.evaluate(()=>drives.map(p=>p.value));
    assert.equal(before.length,4);
    await page.waitForFunction(()=>Number(document.getElementById("clock").dataset.frame)>70);
    const after=await page.evaluate(()=>drives.map(p=>p.value));
    assert.notDeepEqual(before,after);
    await place(scene.passages.find(p=>p.x< -45&&Math.abs(p.z)<30));
    assert.notEqual(await el("goal").innerText(),target);
    await shot("moving");
    await el("sound").click();
    await page.waitForFunction(()=>level()<.00001);
    assert.equal(await el("sound").getAttribute("aria-pressed"),"false");
    await el("sound").click();
    await page.waitForFunction(()=>level()>.001);
    await el("play").click();
    await page.waitForFunction(()=>level()<.00001);
    assert.match(await el("guideText").innerText(),/resume/);
    const frame=await el("clock").getAttribute("data-frame");
    const dest=await el("goal").innerText();
    await el("language").click();
    assert.equal(await el("state").innerText(),"已暂停");
    await el("language").click();
    assert.equal(await el("state").innerText(),"Paused");
    assert.equal(await el("clock").getAttribute("data-frame"),frame);
    assert.equal(await el("goal").innerText(),dest);
    await el("play").click();
    await page.waitForFunction(()=>level()>.001);
    await el("details").click();
    await page.waitForFunction(()=>level()<.00001);
    await el("trace").locator("summary").click();
    assert.equal(await el("panel").evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    const download=page.waitForEvent("download");
    await el("download").click();
    const record=JSON.parse(readFileSync(await (await download).path(),"utf8"));
    assert.equal(record.invalid,1);
    assert.equal(record.targets.length,3);
    assert.equal(record.changed,1);
    await el("close").click();
    await el("reset").click();
    await el("loading").waitFor({state:"hidden"});
    await page.waitForFunction(()=>level()<.00001);
    await el("study").click();
    await el("experiment").waitFor({state:"visible"});
    assert.match(await el("expected").innerText(),/Archived/);
    await shot("trial");
    await el("close").click();
    assert.deepEqual(errors,[]);
    console.log(width,"English, map, retarget, audio and archive OK",before[0],after[0]);
    await page.close();
  }
}finally{await browser.close()}
