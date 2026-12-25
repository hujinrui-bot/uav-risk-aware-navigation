import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {root} from "./models.mjs";
import assert from "node:assert/strict";

const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||"msedge",
  args:["--enable-gpu","--ignore-gpu-blocklist","--use-angle=d3d11","--force-high-performance-gpu"]});
const host="https://local.invalid";
try{
  const page=await browser.newPage({viewport:{width:1440,height:880}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  let scenario="drop",hits=0,launched=0;
  // Playwright intercepts all traffic. Only release assets are fulfilled;
  // HTTP exercises the same-origin policy and the browser's integrity check.
  await page.route("**/*",async route=>{
    const u=new URL(route.request().url());
    const file=u.pathname.slice(1);
    assert.equal(u.origin,host);
    if(file==="favicon.ico")return route.fulfill({status:204});
    assert.ok(/^(?:index\.html|city\/(?:flight\.js|site\.css|packs\/(program|data-\d+)\.js))$/.test(file),file);
    let body=readFileSync(resolve(root,"docs",file));
    if(file.endsWith("data-0.js")){
      hits++;
      if(scenario==="drop"&&hits===1)return route.abort("connectionreset");
      if(scenario==="damaged")body=Buffer.from("globalThis.tainted=true;");
    }
    if(file.endsWith("program.js"))launched++;
    return route.fulfill({contentType:file.endsWith(".css")?"text/css":file.endsWith(".js")?"text/javascript":"text/html",
      headers:{"Content-Security-Policy":"default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"},
      body});
  });
  const url=host+"/index.html?scene=survey";
  await page.goto(url);
  await page.locator("#loading").waitFor({state:"hidden",timeout:24000});
  assert.equal(hits,2);assert.equal(launched,1);
  assert.deepEqual(await page.evaluate(()=>["core","study","full","preview"].map(flightLoaded)),
    [true,false,false,true]);
  await page.locator("#play").click();
  await page.waitForFunction(()=>Number(document.getElementById("count").dataset.decisions)>8);
  assert.ok(await page.locator("#model").innerText().then(x=>x.includes("PPO")));
  await page.locator("#play").click();
  const state=await page.locator("#clock").getAttribute("data-frame");
  await page.locator("#quality").selectOption("2");
  await page.waitForFunction(()=>flightLoaded("full")&&!document.getElementById("quality").disabled);
  assert.equal(await page.locator("#quality").inputValue(),"2");
  assert.equal(await page.locator("#clock").getAttribute("data-frame"),state);
  await page.locator("#study").click();
  await page.locator("#experiment").waitFor({state:"visible"});
  assert.equal(await page.evaluate(()=>flightLoaded("study")),true);
  await page.locator("#close").click();
  scenario="damaged";hits=0;
  await page.goto(url);
  await page.locator("#retry").waitFor({state:"visible",timeout:10000});
  assert.equal(hits,3);
  assert.match(await page.locator("#phase").innerText(),/data-0\.js/);
  assert.equal(await page.evaluate(()=>window.tainted),undefined);
  assert.equal(await page.locator("#play").isDisabled(),true);
  // A browser may preload the renderer before data passes integrity checks.
  assert.equal(await page.evaluate(()=>flightLoaded("core")),false);
  scenario="healthy";
  await page.locator("#retry").click();
  await page.locator("#loading").waitFor({state:"hidden",timeout:24000});
  assert.ok(launched>=2);
  assert.equal(await page.locator("#scene").inputValue(),"survey");
  // A blocked audio device must not prevent policy execution.
  await page.evaluate(()=>{window.AudioContext=undefined});
  await page.locator("#play").click();
  await page.waitForFunction(()=>Number(document.getElementById("count").dataset.decisions)>8);
  assert.equal(await page.locator("#sound").isDisabled(),true);
  assert.equal(await page.locator("#sound").getAttribute("aria-pressed"),"false");
  assert.deepEqual(errors,[]);
  console.log("Recovered from dropped part; corrupt part rejected; manual reload and inference without audio OK.");
}finally{await browser.close()}
