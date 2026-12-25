// Procedural propeller noise, not measured motor RPM or a flight recording.
export function rotorSound(button,icons,unavailable){
  let ctx,master,fan,noiseGain,rotors,active=false,enabled=true,failed=false,nextUpdate=0;
  const en=()=>document.documentElement.lang==="en-GB";
  function label(){
    const title=failed?(en()?"Sound unavailable":"声音不可用"):enabled?
      (en()?"Mute rotor sound":"关闭旋翼声"):(en()?"Enable rotor sound":"开启旋翼声");
    button.title=title;
    button.setAttribute("aria-label",title);
    button.setAttribute("aria-pressed",String(enabled));
    button.innerHTML=enabled?icons.volume:icons.muted;
    button.disabled=failed;
  }
  function init(){
    ctx=new AudioContext();
    master=ctx.createGain();
    master.gain.value=0;
    master.connect(ctx.destination);
    // Slight differences between the four blade-pass rates produce beating.
    const wave=ctx.createPeriodicWave(new Float32Array(10),new Float32Array([0,1,.54,.19,.24,.09,.12,.07,.04,.03]));
    rotors=[[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,z],i)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.setPeriodicWave(wave);
      osc.frequency.value=180+i;
      gain.gain.value=.15;
      osc.connect(gain).connect(master);
      osc.start();
      return {x,z,frequency:osc.frequency,base:178+i*2.1};
    });
    const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    const wind=ctx.createBufferSource();
    wind.buffer=buffer;wind.loop=true;
    fan=ctx.createBiquadFilter();fan.type="bandpass";fan.Q.value=.55;
    noiseGain=ctx.createGain();
    wind.connect(fan).connect(noiseGain).connect(master);
    wind.start();
  }
  function fail(){
    if(failed)return;
    enabled=false;failed=true;active=false;
    ctx?.close().catch(()=>{});
    label();unavailable();
  }
  // Creating/resuming an AudioContext requires an explicit browser gesture.
  function unlock(){
    if(!enabled||failed)return;
    try{
      if(!ctx)init();
      if(ctx.state!=="running")ctx.resume().catch(fail);
    }catch{fail()}
  }
  function update(s,flying){
    if(!master||failed)return;
    const on=!!(enabled&&flying&&s&&s.status==="flying"&&!document.hidden);
    const now=ctx.currentTime;
    if(!on){
      if(active)master.gain.setTargetAtTime(0,now,.015);
      active=false;return;
    }
    if(active&&now<nextUpdate)return;
    nextUpdate=now+.04;active=true;
    const speed=Math.min(1,Math.hypot(...s.v)/11);
    const thrust=Math.min(1.6,Math.sqrt(Math.hypot(s.a[0],9.81+s.a[1],s.a[2])/9.81));
    for(const r of rotors){
      const mix=r.x*s.roll+r.z*s.pitch+r.x*r.z*s.rate*.12;
      r.frequency.setTargetAtTime(r.base*(.72+.28*thrust+.23*speed+.055*mix),now,.05);
    }
    fan.frequency.setTargetAtTime(850+1450*speed,now,.09);
    noiseGain.gain.setTargetAtTime(.13+.3*speed,now,.08);
    master.gain.setTargetAtTime(.16+.05*speed+.055*thrust,now,.045);
  }
  button.onclick=()=>{
    enabled=!enabled;
    label();
    if(enabled)unlock();
    else update(null,false);
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden)update(null,false)});
  window.addEventListener("pagehide",()=>update(null,false));
  label();
  return {unlock,update,label};
}
