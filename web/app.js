"use strict";

const $ = (id) => document.getElementById(id);
const names = {goal: "目标直指", route: "全局路线跟随", route_mpc: "路线引导预测控制", ppo: "PPO 策略", ppo_filter: "PPO + 安全过滤", ppo_guided: "PPO + 路线引导"};
const reasons = {ready: "初始状态", flying: "飞行中", goal_reached: "已到达", collision: "障碍碰撞", out_of_bounds: "越界", timeout: "超时"};
const colors = ["#087f73", "#b74f40"];
const state = {availability: null, session: null, study: null, index: 0, playing: false, busy: false, lastTime: null, progress: 0};
const number = (value, digits = 1) => typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("zh-CN", {maximumFractionDigits: digits, minimumFractionDigits: digits}) : "—";
const percent = (value) => typeof value === "number" ? `${number(value * 100)}%` : "—";

function notice(message = "", error = false) {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
  $("notice").hidden = !message;
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `请求失败 (${response.status})`);
  return payload;
}

function tableRow(parent, values) {
  const row = document.createElement("tr");
  for (const value of values) {
    const cell = document.createElement("td");
    cell.textContent = value;
    row.append(cell);
  }
  parent.append(row);
  return row;
}

function modelAvailable(mode, seed) {
  return state.availability?.available_models.some((model) => model.mode === mode && model.training_seed === Number(seed) && model.available);
}

function updateController(side) {
  const select = $(`controller-${side}`);
  const mode = $(`mode-${side}`).value;
  const seed = $(`training-seed-${side}`);
  const available = state.availability.available_models.filter((model) => model.mode === mode && model.available);
  for (const option of seed.options) option.disabled = !modelAvailable(mode, option.value);
  if (!modelAvailable(mode, seed.value) && available.length) seed.value = String(available[0].training_seed);
  for (const option of select.options) {
    option.disabled = option.value.startsWith("ppo") && !modelAvailable(mode, seed.value);
    option.textContent = names[option.value] + (option.disabled ? "（模型不可用）" : "");
  }
  if (select.selectedOptions[0]?.disabled) select.value = "route_mpc";
  seed.disabled = !select.value.startsWith("ppo");
}

function choice(side) {
  return {controller: $(`controller-${side}`).value, mode: $(`mode-${side}`).value, training_seed: Number($(`training-seed-${side}`).value)};
}

async function simulate(compare) {
  if (state.busy || !$("scenario-form").reportValidity()) return;
  const seed = Number($("seed").value);
  if (!Number.isSafeInteger(seed) || seed < 0) return notice("请输入有效的非负整数场景种子", true);
  let custom = null;
  if ($("custom-map-enabled").checked) {
    try { custom = JSON.parse($("custom-map").value); }
    catch { return notice("自定义地图 JSON 格式错误", true); }
  }
  const request = {seed, custom_map: custom};
  if (compare) request.controllers = [choice("a"), choice("b")];
  else Object.assign(request, choice("a"));
  state.busy = true;
  $("simulate").disabled = $("compare").disabled = true;
  notice(compare ? "正在运行两组同场景仿真…" : "正在运行新场景仿真…");
  try {
    const result = await api(compare ? "/api/compare" : "/api/simulate", request);
    loadSession(result, true);
    notice(`仿真已完成 · 种子 ${seed} · 会话 ${result.id.slice(0, 8)}`);
    await loadHistory();
  } catch (error) { notice(error.message, true); }
  finally { state.busy = false; $("simulate").disabled = $("compare").disabled = false; }
}

function showView(name) {
  for (const tab of ["planning", "history", "study"]) {
    $(`${tab}-view`).hidden = name !== tab;
    $(`tab-${tab}`).classList.toggle("active", name === tab);
    $(`tab-${tab}`).setAttribute("aria-selected", String(name === tab));
  }
  if (name !== "planning") setPlaying(false);
  else requestAnimationFrame(draw);
}

function maxIndex() {
  return state.session ? Math.max(...state.session.runs.map((run) => run.replay.frames.length - 1)) : 0;
}

function setPlaying(value) {
  state.playing = value;
  $("activity").textContent = value ? "回放中" : state.index === maxIndex() ? "已结束" : "已暂停";
  state.lastTime = null;
  state.progress = 0;
  $("play-pause").textContent = value ? "Ⅱ" : "▶";
  $("play-pause").title = value ? "暂停" : "播放";
  $("play-pause").setAttribute("aria-label", value ? "暂停" : "播放");
}

function loadSession(session, autoplay = false, study = false) {
  setPlaying(false);
  state.session = session;
  state.index = 0;
  $("canvas-empty").hidden = true;
  $("scene-title").textContent = study ? "归档回放" : session.kind === "comparison" ? "本次对比" : "本次仿真";
  $("case-switch").value = String(state.study?.cases?.indexOf(session) ?? -1);
  const histories = session.runs.map(run => run.replay.frames);
  state.world = histories.reduce((a,b) => a.length >= b.length ? a : b);
  const firstEvents = histories.map(frames => frames.findIndex(f => f.intervened)).filter(i => i >= 0);
  state.firstEvent = firstEvents.length ? Math.min(...firstEvents) : -1;
  $("jump-intervention").disabled = state.firstEvent < 0;
  $("jump-close").disabled = false;
  state.clearance = session.runs.map(run => run.replay.frames.map(f => f.net_clearance ?? Math.min(
    f.x, f.y, run.replay.map_size-f.x, run.replay.map_size-f.y,
    ...f.obstacles.filter(o => o.kind.endsWith("nfz")).map(o => Math.hypot(o.x-f.x, o.y-f.y)-o.radius))));
  const closest = Math.min(...histories.map(frames => frames.at(-1).clearance));
  state.closest = Math.min(...histories.map(frames => frames.findIndex(f => f.clearance === closest)).filter(i => i >= 0));
  const replay = session.runs[0].replay;
  const scene = session.request?.custom_map;
  $("scene-meta").textContent = `种子 ${replay.seed} · ${scene ? scene.moving_circles?.length ? "自定义动态地图" : "自定义静态地图" : "随机动态场景"} · 20 × 20 千米`;
  $("export-json").hidden = !session.id;
  if (session.id) $("export-json").href = `/api/export/${session.id}`;
  $("scrubber").max = String(maxIndex());
  $("scrubber").value = "0";
  for (const id of ["play-pause", "step-back", "step-forward", "scrubber"]) $(id).disabled = false;
  $("metrics-body").replaceChildren();
  session.runs.forEach((run, index) => {
    const m = run.metrics;
    tableRow($("metrics-body"), [`${index ? "B" : "A"} · ${names[run.replay.controller] || run.replay.label}`, reasons[m.reason] || m.reason,
      number(m.steps, 0), number(m.path_length_m), number(m.minimum_swept_hard_clearance_m), percent(m.intervention_rate), percent(m.threat_fraction), number(m.reward)]);
  });
  showView("planning");
  updateFrame();
  setPlaying(autoplay);
}

function updateFrame() {
  $("scrubber").value = String(state.index);
  $("frame-time").textContent = `${state.index} / ${maxIndex()} s`;
  $("step-back").disabled = state.index === 0;
  $("step-forward").disabled = state.index === maxIndex();
  $("frame-readout").replaceChildren();
  state.session?.runs.forEach((run, index) => {
    const f = run.replay.frames[Math.min(state.index, run.replay.frames.length - 1)];
    const line = document.createElement("div");
    line.className = "frame-line";
    const title = document.createElement("strong");
    title.className = index ? "series-b" : "series-a";
    title.textContent = `${index ? "B" : "A"} · ${names[run.replay.controller] || run.replay.label}`;
    line.append(title);
    const currentClearance = f.net_clearance ?? Math.min(f.x, f.y, run.replay.map_size - f.x, run.replay.map_size - f.y,
      ...f.obstacles.filter((o) => o.kind.endsWith("nfz")).map((o) => Math.hypot(o.x - f.x, o.y - f.y) - o.radius));
    const fields = [["位置", `${number(f.x, 0)}, ${number(f.y, 0)} m`], ["提议动作", number(f.proposed, 3)],
      ["执行动作", number(f.executed, 3)], ["干预", f.intervened ? "是" : "否"], ["当前净间距", `${number(currentClearance)} m`],
      ["累计最小净间距", `${number(f.clearance)} m`], ["状态", reasons[f.state || (state.index >= run.replay.frames.length - 1 ? run.replay.reason : "flying")] || f.state]];
    for (const [label, value] of fields) {
      const item = document.createElement("span");
      item.append(`${label} `);
      const bold = document.createElement("b");
      bold.textContent = value;
      item.append(bold);
      line.append(item);
    }
    $("frame-readout").append(line);
  });
  draw();
}

function draw() {
  const canvas = $("map-canvas");
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const width = bounds.width, height = bounds.height;
  ctx.fillStyle = "#f7fafb";
  ctx.fillRect(0, 0, width, height);
  const size = state.session?.runs[0].replay.map_size || 20000;
  const edge = Math.max(50, Math.min(width - 66, height - 80));
  const scale = edge / size, left = (width - edge) / 2, top = (height - edge) / 2 + 9;
  const point = (x, y) => [left + x * scale, top + (size - y) * scale];
  ctx.font = '11px "Segoe UI", sans-serif';
  ctx.fillStyle = "#fff"; ctx.fillRect(left,top,edge,edge);
  ctx.strokeStyle = "#f1f4f7";
  for (let i=1; i<20; i++) {
    ctx.beginPath(); ctx.moveTo(left+i*edge/20, top); ctx.lineTo(left+i*edge/20,top+edge);
    ctx.moveTo(left,top+i*edge/20); ctx.lineTo(left+edge,top+i*edge/20); ctx.stroke();
  }
  for (let i = 0; i <= 4; i++) {
    const offset = edge * i / 4;
    ctx.strokeStyle = "#e9eeeb"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left + offset, top); ctx.lineTo(left + offset, top + edge); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(left, top + offset); ctx.lineTo(left + edge, top + offset); ctx.stroke();
    ctx.fillStyle = "#87998d"; ctx.textAlign = "center";
    ctx.fillText(String(size * i / 4000), left + offset, top + edge + 17);
    ctx.textAlign = "right"; ctx.fillText(String(size * (4 - i) / 4000), left - 8, top + offset + 3);
  }
  ctx.strokeStyle = "#b8c9be"; ctx.strokeRect(left, top, edge, edge);
  ctx.textAlign = "left"; ctx.fillText("km", left + edge + 8, top + edge + 17);
  if (!state.session) return;
  const first = state.session.runs[0].replay;
  const frame = state.world[state.index];
  drawClearance();
  ctx.save();
  ctx.beginPath(); ctx.moveTo(...point(...first.start)); ctx.lineTo(...point(...first.goal));
  ctx.strokeStyle = "#8696a8"; ctx.setLineDash([3,5]); ctx.stroke(); ctx.restore();
  for (const obstacle of frame.obstacles) {
    const [x, y] = point(obstacle.x, obstacle.y);
    const hard = obstacle.kind.endsWith("nfz");
    ctx.beginPath(); ctx.arc(x, y, obstacle.radius * scale, 0, Math.PI * 2);
    ctx.fillStyle = hard ? "#e77c7438" : "#f2c34e3b";
    ctx.strokeStyle = hard ? "#bf534d" : "#b38a21";
    ctx.lineWidth = 1.2; ctx.setLineDash(obstacle.kind.startsWith("dynamic") ? [5, 3] : []);
    ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    if (obstacle.kind.startsWith("dynamic")) {
      ctx.beginPath();
      for (let i = Math.max(0,state.index-22); i<=state.index; i++) {
        const past = state.world[i].obstacles.find(o => o.key === obstacle.key);
        if (past) ctx.lineTo(...point(past.x,past.y));
      }
      ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = hard ? "#9a605d" : "#9b8738";
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  state.session.runs.forEach((run, index) => {
    const replay = run.replay, end = Math.min(state.index, replay.frames.length - 1);
    ctx.beginPath();
    replay.frames.slice(0, end + 1).forEach((f, i) => {
      const [x, y] = point(f.x, f.y);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.strokeStyle = colors[index]; ctx.lineWidth = index ? 2.6 : 3.2;
    ctx.setLineDash(index ? [7,3] : []); ctx.stroke(); ctx.setLineDash([]);
    const current = replay.frames[end], [x, y] = point(current.x, current.y);
    ctx.save(); ctx.translate(x, y); ctx.rotate(-current.yaw);
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -5); ctx.lineTo(-3, 0); ctx.lineTo(-6, 5); ctx.closePath();
    ctx.fillStyle = colors[index]; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
    ctx.fillStyle = colors[index]; ctx.textAlign = "left"; ctx.fillText(index ? "B" : "A", x + 10, y + (index ? 13 : -8));
  });
  for (const [label, position, fill] of [["起点", first.start, "#64796a"], ["终点", first.goal, "#303e33"]]) {
    const [x, y] = point(...position);
    ctx.beginPath(); ctx.arc(x, y, label === "终点" ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = "#fff"; ctx.fill(); ctx.strokeStyle = fill; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = fill; ctx.textAlign = x > left + edge - 40 ? "right" : "left";
    ctx.fillText(label, x + (x > left + edge - 40 ? -9 : 9), y + 16);
  }
}

function drawClearance() {
  const canvas = $("clearance-plot");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || !state.clearance) return;
  const dpr = Math.min(window.devicePixelRatio || 1,2);
  canvas.width = w*dpr; canvas.height = h*dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr,dpr);
  const flat = state.clearance.flat(), bottom = Math.min(0,...flat), top = Math.max(150,...flat);
  const x = t => 35 + (w-40)*t/Math.max(1,maxIndex());
  const y = distance => 9 + (h-28)*(top-distance)/(top-bottom);
  ctx.font = "10px system-ui";
  ctx.textAlign = "right";
  for (const value of [top,0]) {
    ctx.strokeStyle = value === 0 ? "#ce9e92" : "#dfe7eb"; ctx.fillStyle="#667985";
    ctx.fillText(Math.round(value),30,y(value)+3);
    ctx.beginPath(); ctx.moveTo(35,y(value)); ctx.lineTo(w-5,y(value)); ctx.stroke();
  }
  state.clearance.forEach((series,i) => {
    ctx.strokeStyle=colors[i]; ctx.lineWidth=1.7; ctx.beginPath();
    series.forEach((value,t) => ctx.lineTo(x(t),y(value))); ctx.stroke();
  });
  ctx.strokeStyle="#243d55"; ctx.lineWidth=1; ctx.beginPath();
  ctx.moveTo(x(state.index),4); ctx.lineTo(x(state.index),h-15); ctx.stroke();
  ctx.fillText(maxIndex()+"秒",w-5,h-3);
  ctx.textAlign="left";ctx.fillText("0",35,h-3);
}

function seek(index) {
  if (!state.session || !Number.isFinite(index) || index < 0) return;
  state.index = Math.min(maxIndex(), Math.round(index)); setPlaying(false); updateFrame();
}

function chooseCase(index, autoplay) {
  const selected = state.study?.cases?.[index];
  if (!selected) return;
  $("seed").value = selected.request.seed;
  $("custom-map-enabled").checked = false;
  if (state.availability) selected.request.controllers.forEach((choice,i) => {
    const side = i ? "b" : "a";
    $(`controller-${side}`).value = choice.controller;
    $(`mode-${side}`).value = choice.mode;
    $(`training-seed-${side}`).value = String(choice.training_seed);
    updateController(side);
  });
  notice("");
  loadSession(selected, autoplay, true);
}

function renderComparisons(initial) {
  const cases = state.study?.cases || [];
  $("cases-field").hidden = !cases.length;
  $("case-switch").replaceChildren(new Option("选择归档轨迹…","-1"));
  $("case-switch").options[0].disabled=true;
  cases.forEach((item,i) => {
    const end = item.runs[1];
    $("case-switch").append(new Option(`${item.request.seed} · 模型 ${end.replay.training_seed} · 过滤后${reasons[end.metrics.reason]}`,String(i)));
  });
  $("paired-estimates").replaceChildren();
  for (const group of state.study.paired?.estimates || []) {
    const p = document.createElement("p");
    p.textContent = `${group.mode==="risk"?"风险":"基础"}状态 · 同模型开启过滤后，${group.rescued} 次失败转到达，${group.regressed} 次到达转失败。到达率差 ${number(100*group.difference,2)} 个百分点（按地图重采样的 95% 区间：${group.ci95.map(v => number(100*v,2)).join(" 至 ")}）。`;
    $("paired-estimates").append(p);
  }
  if (initial && !state.session && cases.length) {
    chooseCase(0, !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
}

$("case-switch").addEventListener("change", () => chooseCase(Number($("case-switch").value),true));
$("jump-intervention").addEventListener("click", () => seek(state.firstEvent));
$("jump-close").addEventListener("click", () => seek(state.closest));
$("clearance-plot").addEventListener("click", event => seek(maxIndex()*Math.max(0,(event.offsetX-35)/(event.currentTarget.clientWidth-40))));

function tick(timestamp) {
  if (state.playing && state.session) {
    if (state.lastTime !== null) state.progress += Math.min((timestamp - state.lastTime) / 1000, 0.25) * Number($("playback-speed").value);
    state.lastTime = timestamp;
    const advance = Math.floor(state.progress);
    if (advance > 0) {
      state.progress -= advance;
      state.index = Math.min(maxIndex(), state.index + advance);
      updateFrame();
      if (state.index === maxIndex()) setPlaying(false);
    }
  }
  requestAnimationFrame(tick);
}

async function loadHistory() {
  const history = await api("/api/history");
  $("history-body").replaceChildren();
  $("history-empty").hidden = history.sessions.length > 0;
  for (const session of history.sessions) {
    const row = tableRow($("history-body"), [new Date(session.created_at).toLocaleString("zh-CN"), String(session.seed), session.custom_map ? "自定义" : "随机动态",
      session.runs.map((run) => `${names[run.controller] || run.label} · ${reasons[run.reason] || run.reason}`).join(" / ")]);
    const cell = document.createElement("td"), actions = document.createElement("div");
    actions.className = "history-actions";
    const open = document.createElement("button"); open.type = "button"; open.textContent = "打开";
    open.addEventListener("click", async () => {
      try {
        const result = await api(`/api/sessions/${session.id}`);
        $("seed").value = result.request.seed;
        $("custom-map-enabled").checked = Boolean(result.request.custom_map);
        if (result.request.custom_map) $("custom-map").value = JSON.stringify(result.request.custom_map, null, 2);
        result.request.controllers.forEach((control, index) => {
          const side = index ? "b" : "a";
          $(`mode-${side}`).value = control.mode;
          $(`training-seed-${side}`).value = String(control.training_seed);
          $(`controller-${side}`).value = control.controller;
          updateController(side);
        });
        loadSession(result); notice("");
      } catch (error) { notice(error.message, true); }
    });
    const download = document.createElement("a"); download.href = `/api/export/${session.id}`; download.textContent = "JSON"; download.download = "";
    actions.append(open, download); cell.append(actions); row.append(cell);
  }
}

async function loadStudy(initial = false) {
  const response = window.researchArchive ? {available:true, viewer:window.researchArchive} : await api("/api/study");
  state.study = response.viewer;
  $("study-empty").hidden = response.available;
  $("study-content").hidden = !response.available;
  $("study-body").replaceChildren(); $("study-replay").replaceChildren();
  if (!response.available) { $("study-meta").textContent = "实时仿真可用"; return; }
  const groups = response.viewer.study.groups || [], replays = response.viewer.replays || [];
  $("study-meta").textContent = `${groups.reduce((sum, group) => sum + group.n, 0)} 个评估回合 · ${replays.length} 条研究轨迹`;
  for (const group of groups) tableRow($("study-body"), [names[group.controller] || group.label, group.mode === "risk" ? "风险状态" : "基础状态", group.n,
    group.success, group.collision, group.timeout, group.boundary, percent(group.mean_intervention_rate)]);
  replays.forEach((replay, index) => {
    const option = document.createElement("option"); option.value = String(index);
    option.textContent = `${names[replay.controller] || replay.label} · ${replay.mode === "risk" ? "风险状态" : "基础状态"} · 种子 ${replay.seed}`;
    $("study-replay").append(option);
  });
  $("load-study-replay").disabled = !replays.length;
  renderComparisons(initial);
  if (initial && !state.session && replays.length) openStudyReplay(replays.findIndex((replay) => replay.controller === "route_mpc"));
}

function openStudyReplay(index) {
  const replay = state.study?.replays[Math.max(0, index)];
  if (!replay?.frames?.length) return;
  const frames = replay.frames;
  const interventions = frames.reduce((sum, frame) => sum + Number(frame.intervened), 0);
  const distance = frames.slice(1).reduce((sum, frame, i) => sum + Math.hypot(frame.x - frames[i].x, frame.y - frames[i].y), 0);
  loadSession({kind: "study", runs: [{replay, metrics: replay.metrics || {reason: replay.reason, steps: frames.length - 1, path_length_m: distance,
    minimum_swept_hard_clearance_m: frames.at(-1).clearance, intervention_rate: interventions / Math.max(1, frames.length - 1)}}]}, false, true);
}

$("scenario-form").addEventListener("submit", (event) => { event.preventDefault(); simulate(false); });
$("compare").addEventListener("click", () => simulate(true));
for (const tab of ["planning", "history", "study"]) $(`tab-${tab}`).addEventListener("click", () => {
  showView(tab);
  if (tab === "history") loadHistory().catch((error) => notice(error.message, true));
});
$("play-pause").addEventListener("click", () => {
  if (!state.playing && state.index === maxIndex()) { state.index = 0; updateFrame(); }
  setPlaying(!state.playing);
});
for (const [id, direction] of [["step-back", -1], ["step-forward", 1]]) $(id).addEventListener("click", () => {
  seek(Math.max(0, state.index + direction));
});
$("scrubber").addEventListener("input", () => seek(Number($("scrubber").value)));
$("refresh-history").addEventListener("click", () => loadHistory().catch((error) => notice(error.message, true)));
$("refresh-study").addEventListener("click", () => loadStudy().catch((error) => notice(error.message, true)));
$("load-study-replay").addEventListener("click", () => openStudyReplay(Number($("study-replay").value)));
new ResizeObserver(draw).observe($("map-canvas"));

async function initialize() {
  try {
    if (window.researchArchive) {
      $("connection-status").textContent="固定模型 · 归档记录";
      $("model-status").textContent="原始评估 · 40 张地图 · 3 个训练种子";
      $("scenario-form").hidden = $("tab-history").hidden = true;
      $("tab-planning").textContent = "动态回放";
      await loadStudy(true);
      return;
    }
    state.availability = await api("/api/availability");
    for (const side of ["a", "b"]) {
      for (const [value, label] of Object.entries(names)) {
        const option = document.createElement("option"); option.value = value; option.textContent = label;
        $(`controller-${side}`).append(option);
      }
      $(`controller-${side}`).value = side === "a" ? "ppo" : "ppo_filter";
      for (const field of ["controller", "mode", "training-seed"]) $(`${field}-${side}`).addEventListener("change", () => updateController(side));
      updateController(side);
    }
    const count = state.availability.available_models.filter((model) => model.available).length;
    $("connection-status").textContent = "本机服务已连接";
    $("model-status").textContent = count ? `${count} 组模型摘要校验通过` : "几何控制器已就绪 · 暂无可用模型";
    const results = await Promise.allSettled([loadStudy(true), loadHistory()]);
    for (const result of results) if (result.status === "rejected") notice(result.reason.message, true);
  } catch (error) {
    $("connection-status").textContent = "本机服务连接失败";
    $("simulate").disabled = $("compare").disabled = true;
    notice(error.message, true);
  }
}
initialize();
requestAnimationFrame(tick);
