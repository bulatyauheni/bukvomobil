// H1: stations — parking circles next to island places that launch a mode.
// The island is the hub: stand in a circle for ~2 s → fade → the station's mode runs;
// the mode calls done(result) → fade → the car stands next to the circle, outside it, facing away.
//
// A mode is an object registered with register(name, mode):
//   start(opts, done)  required. opts = {station, lang, T}. Call done(result) to go back to the island.
//   stop()             optional. Called once the screen is black on the way back: hide your screen here.
//   update(dt)         optional. While the station is busy, frame() calls it instead of the island update.
//   render()           optional. While the station is busy, frame() calls it instead of the island render.
// While busy the island is paused: no car, bots, shots or letters; without render() the canvas keeps
// the last island frame, so a mode without render() must cover the screen itself.
//
// ctx: THREE, scene, cam, gnd(x,z), padOf(id), say(id, params, opts) (js/phrases.js), DEV,
//      T() -> text dictionary of the current language,
//      placeCar(x,z,h) — put the car there, stopped, and snap the camera,
//      clearInput() — release every held key / button,
//      getters: time, car {x,z,v}, carDead, running, mode, net, lang.

/* W1: a station is one data row, added with add(row) — every location (js/locations.js) brings its own:
     {id, pad, at:[x,z], icon, label (T key), say (phrase id: the voice invites), mode (registered mode name), dev?}
   `at` is in the place's own frame (x right, z toward its road), so the circle stays in front of the place wherever the
   island generator put it. */

const R=3.5,          // circle radius, m (car centre inside = in the circle)
  HOLD=2,             // seconds to stand in the circle
  SLOW=5,             // the timer only runs below this speed, m/s: driving through never launches
  ASK_D=15,           // the voice invites once when the car comes this close
  ASK_RESET=40,       // ...and again only after driving this far away
  BACK_GAP=3,         // after a mode the car stands this far outside the circle edge
  FADE_MS=320,        // matches the #fade CSS transition
  ICON_Y=10,ICON_S=1.6; // the icon floats small at roof height, so it does not hide the place behind it

export function createStations(ctx){
  const {THREE,scene,gnd}=ctx;
  const modes=new Map(),v3=new THREE.Vector3();
  const fadeEl=document.getElementById('fade');

  /* ---------- meshes ---------- */
  const discMat=new THREE.MeshBasicMaterial({color:0xfff09a,transparent:true,opacity:.45,depthWrite:false});
  const rimMat=new THREE.MeshBasicMaterial({color:0xfff3b0,transparent:true,opacity:.9,depthWrite:false});
  const fillMat=new THREE.MeshBasicMaterial({color:0xff7a1a,depthWrite:false});
  const SEG=64;
  const discGeo=new THREE.CircleGeometry(R,48),rimGeo=new THREE.RingGeometry(R-.18,R,SEG);
  function iconTex(emoji){
    const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');
    x.fillStyle='#fffdf6';x.beginPath();x.arc(64,64,60,0,7);x.fill();
    x.lineWidth=6;x.strokeStyle='#ff7a1a';x.stroke();
    x.font="72px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";x.textAlign='center';x.textBaseline='middle';x.fillText(emoji,64,70);
    const t=new THREE.CanvasTexture(c);return t;
  }

  const list=[];
  function add(row){
    if(list.some(q=>q.id===row.id))throw new Error('stations: "'+row.id+'" is already there');
    const P=ctx.padOf(row.pad);if(!P)throw new Error('stations: no place "'+row.pad+'"');
    const cs=Math.cos(P.rot),sn=Math.sin(P.rot),[lx,lz]=row.at;
    const x=P.x+lx*cs+lz*sn,z=P.z-lx*sn+lz*cs,y=gnd(x,z)+.06;
    // the car comes back on the far side of the circle from the place, nose away from it
    let ux=x-P.x,uz=z-P.z;const ul=Math.hypot(ux,uz)||1;ux/=ul;uz/=ul;
    const g=new THREE.Group();g.position.set(x,y,z);g.visible=false;scene.add(g);
    const flat=m=>{m.rotation.x=-Math.PI/2;m.renderOrder=2;g.add(m);return m};
    flat(new THREE.Mesh(discGeo,discMat));flat(new THREE.Mesh(rimGeo,rimMat));
    // fill ring: one geometry per station, grown with setDrawRange (6 indices per segment)
    const fill=flat(new THREE.Mesh(new THREE.RingGeometry(R+.05,R+.5,SEG,1,Math.PI/2,Math.PI*2),fillMat));
    fill.position.y=.02;fill.geometry.setDrawRange(0,0);
    const icon=new THREE.Sprite(new THREE.SpriteMaterial({map:iconTex(row.icon),transparent:true}));icon.scale.set(ICON_S,ICON_S,1);icon.position.y=ICON_Y;g.add(icon);
    const s={...row,x,z,r:R,ux,uz,g,fill,icon,visible:false,hold:0,armed:true,asked:false};
    list.push(s);return s;
  }

  /* ---------- state ---------- */
  let cur=null,        // station whose mode is open (or opening / closing)
    busy=false,        // the mode owns the frame
    phase='idle',      // idle | in (fading to the mode) | on | out (fading back)
    activeMode=null,timers=[];
  const setT=ctx.setTimeout||((f,ms)=>setTimeout(f,ms)),clearT=ctx.clearTimeout||(id=>clearTimeout(id));   // T1: the virtual clock in tests
  const later=(f,ms)=>{const id=setT(()=>{timers=timers.filter(t=>t!==id);f()},ms);timers.push(id)};
  const fade=on=>{if(fadeEl)fadeEl.classList.toggle('on',on)};
  const allowed=s=>ctx.running&&ctx.mode==='free'&&!ctx.net&&(!s.dev||ctx.DEV);

  function setFill(s,p){s.fill.geometry.setDrawRange(0,6*Math.ceil(SEG*Math.min(1,Math.max(0,p))))}

  // pick (optional, tests and the debug console): passed on to the mode as opts.pick (a location skips its window)
  function enter(id,pick){
    const s=list.find(q=>q.id===id);
    if(!s||phase!=='idle')return false;
    const m=modes.get(s.mode);if(!m)return false;
    cur=s;phase='in';s.hold=0;s.armed=false;setFill(s,0);ctx.clearInput();fade(true);
    later(()=>{
      busy=true;phase='on';activeMode=m;let closed=false;
      m.start({station:s.id,lang:ctx.lang,T:ctx.T(),pick},result=>{if(closed)return;closed=true;leave(result)});
      fade(false);
    },FADE_MS);
    return true;
  }
  function leave(){
    if(phase!=='on')return;
    phase='out';fade(true);
    later(()=>{
      const s=cur,m=activeMode;
      try{m&&m.stop&&m.stop()}catch(e){console.error(e)}
      const d=s.r+BACK_GAP;
      ctx.placeCar(s.x+s.ux*d,s.z+s.uz*d,Math.atan2(s.ux,s.uz));
      ctx.clearInput();
      busy=false;phase='idle';activeMode=null;cur=null;
      fade(false);
    },FADE_MS);
  }
  // back to the menu or a new game: close whatever is open, no fade
  function reset(){
    timers.forEach(id=>clearT(id));timers=[];
    if(activeMode){try{activeMode.stop&&activeMode.stop()}catch(e){console.error(e)}}
    busy=false;phase='idle';activeMode=null;cur=null;fade(false);
    for(const s of list){s.hold=0;s.armed=true;s.asked=false;setFill(s,0)}
  }

  /* ---------- every island frame ---------- */
  function update(dt){
    const car=ctx.car,t=ctx.time;
    for(const s of list){
      const on=allowed(s);s.visible=on;s.g.visible=on;
      if(!on){s.hold=0;setFill(s,0);continue}
      s.icon.position.y=ICON_Y+Math.sin(t*2)*.25;
      discMat.opacity=.42+Math.sin(t*3)*.1;
      // the icon fades out near the camera, so it never fills the screen (e.g. right after coming back)
      const dc=ctx.cam.position.distanceTo(s.icon.getWorldPosition(v3));s.icon.material.opacity=Math.min(1,Math.max(0,(dc-9)/5));
      const d=Math.hypot(car.x-s.x,car.z-s.z);
      if(d<ASK_D&&!s.asked&&phase==='idle'){s.asked=true;ctx.say(s.say)}
      else if(d>ASK_RESET)s.asked=false;
      const inside=d<s.r;
      if(!inside){s.armed=true;s.hold=0}
      else if(s.armed&&phase==='idle'&&!ctx.carDead&&Math.abs(car.v)<SLOW){
        s.hold+=dt;
        if(s.hold>=HOLD){setFill(s,1);enter(s.id);continue}
      }
      setFill(s,s.hold/HOLD);
    }
  }
  // the mode's own loop while busy: step(dt) moves it, draw() draws it; draw() returns false if the mode draws
  // nothing (canvas keeps the island). T1: separate, so the test's virtual clock can move it without drawing.
  function step(dt){const m=activeMode;if(m&&m.update)m.update(dt)}
  function draw(){const m=activeMode;if(m&&m.render){m.render();return true}return false}
  function frame(dt){step(dt);return draw()}
  function drawMap(x,w2m){
    for(const s of list){
      if(!s.visible)continue;
      const [mx,my]=w2m(s.x,s.z);
      x.save();x.fillStyle='#fffdf6';x.strokeStyle='#ff7a1a';x.lineWidth=2;
      x.beginPath();x.arc(mx,my,11,0,7);x.fill();x.stroke();
      x.font="14px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";x.textAlign='center';x.textBaseline='middle';
      x.fillText(s.icon,mx,my+1);x.restore();
    }
  }

  return {
    register(name,mode){modes.set(name,mode)},add,
    update,frame,step,draw,drawMap,enter,reset,
    get busy(){return busy},
    get phase(){return phase},
    get current(){return cur&&cur.id},
    get list(){return list.map(s=>({id:s.id,x:s.x,z:s.z,r:s.r,visible:s.visible,mode:s.mode,dev:!!s.dev}))},
    info(){const s=list[0];return {busy,phase,current:cur&&cur.id,hold:s?s.hold:0,armed:s?s.armed:true}},
  };
}

/* A placeholder mode: a screen with a line of text and a «Back» button (Enter, Esc or Space too).
   textKey is a key of the text dictionary. */
export function stubMode(textKey){
  const el=document.getElementById('stationStub'),txt=document.getElementById('stubTxt'),back=document.getElementById('stubBack');
  let done=null;
  const go=()=>{const d=done;done=null;if(d)d()};
  back.addEventListener('click',go);
  addEventListener('keydown',e=>{if(!done)return;if(e.code==='Enter'||e.code==='Escape'||e.code==='Space'){e.preventDefault();e.stopImmediatePropagation();go()}},true);
  return {
    start(opts,d){done=d;txt.textContent=opts.T[textKey];back.textContent=opts.T.back;el.hidden=false;try{back.focus({preventScroll:true})}catch(_){}},
    stop(){done=null;el.hidden=true},
  };
}
