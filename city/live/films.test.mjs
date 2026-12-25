import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {gunzipSync} from "node:zlib";
import {mkdirSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {root,report} from "./models.mjs";

const dir=resolve(root,"runs/live");mkdirSync(dir,{recursive:true});
const url=process.env.FILM_URL||new URL("../../docs/films.html",import.meta.url).href;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"msedge",headless:true});
try{
  for(const [width,height] of [[1440,900],[1280,720],[390,844],[320,740]]){
    const page=await browser.newPage({viewport:{width,height},acceptDownloads:true});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",e=>{if(e.type()==="error")errors.push(e.text())});
    await page.goto(url);
    await page.locator("#playlist button").first().waitFor({timeout:5000});
    const ids=await page.locator("#playlist button").evaluateAll(items=>items.map(o=>o.dataset.key));
    assert.ok(["housing","survey","homes","waterfront","diversion","roundabout","woodland","long"].every(id=>ids.includes(id)));
    for(const id of width===1440?ids:["housing","long"]){
      const q=JSON.parse(readFileSync(resolve(report,"films",id+".json")));
      await page.locator('button[data-key="'+id+'"]').click();
      await page.waitForFunction(id=>document.querySelector("video").currentSrc.endsWith("/"+id+".mp4")&&
        document.querySelector("video").readyState>=1,id,{timeout:16000});
      const video=page.locator("video");
      assert.equal(await video.evaluate(v=>v.duration),q.elapsed);
      await video.evaluate(v=>v.play());
      await page.waitForFunction(()=>document.querySelector("video").currentTime>.5);
      assert.equal(await page.locator("#error").isVisible(),false);
      assert.ok(await page.locator("#playlist img").evaluateAll(images=>images.every(i=>i.naturalWidth===256)));
      await video.evaluate(v=>v.pause());
      assert.ok(await video.evaluate(v=>v.videoWidth>850));
      const seek=page.locator("#timeline");
      const area=await seek.boundingBox();
      await seek.click({position:{x:29+(area.width-47)*.35,y:28}});
      await page.waitForFunction(t=>Math.abs(document.querySelector("video").currentTime-t)<t*.025&&!document.querySelector("video").seeking,q.elapsed*.35,{timeout:7000});
      assert.ok(await page.locator("#cursor").innerText().then(x=>x.includes("m/s")));
      const seconds=await video.evaluate(v=>v.currentTime);
      const log=JSON.parse(gunzipSync(readFileSync(resolve(report,"tours",id+"-"+q.model.seed+".json.gz"))));
      const point=log.logs[Math.floor(seconds*10)];
      const cursor=await page.locator("#cursor").innerText();
      assert.ok(cursor.includes((Math.round(point.clearance*1000)/1000).toFixed(2)+" m"));
      assert.ok(cursor.includes("目标 "+point.goal));
      assert.ok(cursor.includes(point.reason==="clearance"?"净空改写":point.reason?"进展改写":"原指令"));
      assert.ok(await page.locator("#events").innerText().then(t=>t.includes(String(q.interventions))));
      assert.ok(await page.locator("#launch").getAttribute("href").then(h=>h.includes(q.scene)));
      assert.equal(await page.evaluate(()=>document.body.scrollWidth>innerWidth),false);
      if(id==="housing"||id==="long"){
        await page.evaluate(()=>scrollTo(0,0));
        await page.screenshot({path:resolve(dir,width+"-film-"+id+".jpg"),quality:92,fullPage:true});
      }
    }
    assert.deepEqual(errors,[]);
    console.log(width,height,"playback and seek verified");
    await page.close();
  }
}finally{await browser.close()}
