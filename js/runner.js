// F1: the runner — a three-lane flight, used by the 'broom' station mode.
// The player flies at a constant speed and only changes lanes (← → / A D, one press = one lane, always as seen on screen).
// Rows of objects come at the rider; flying through an object's lane collects it.
// The look (background, fog, light, scenery) and the camera presets ("views", F1b) come from a theme in
// js/runner-themes.js: the engine knows nothing about skies, roads or seas.
//
// One rule for every view: a row has a distance s along its path (s < 0 before the rider, 0 at the rider).
// Lanes, rows, collecting and the result only use s; the view says how s maps to the world and where the camera is.
//
// It is a station mode: {start(opts, done), stop(), update(dt), render()} — see js/stations.js.
// While it runs, the island is paused and this module draws its own scene with the shared renderer.
//
// ctx: THREE, renderer, say(text), tone(f,d,type,v,when) (may be a no-op), getters: gfx (0..2), view ('behind'|'flee'|'charge'),
// theme ('sky'|'skyTale', V1).
// opts.T (from stations) gives the texts: run_total(n), run_say(n), run_next, run_left, run_right.

import {RUNNER_THEMES} from './runner-themes.js?v=dev';
import {HEROES} from './runner-hero.js?v=dev';
import {goldMat} from './runner-toon.js?v=dev';
import {createBackdrop,loadOverrides,artSource} from './runner-backdrop.js?v=dev';

/* Every gameplay number in one place. Distances are metres along a row's path. Speed and row gap may be
   overridden by a view (see VIEWS in runner-themes.js). */
export const RUNNER_CFG={
  speed:16,          // m/s, constant for the whole round
  rowGap:13,         // metres between rows (0.8 s at speed)
  // A row counts as visible once it is on screen and the fog hides less than VIS of it; from there to the
  // rider takes lead() seconds. Must stay ≥ minLead (a console warning otherwise).
  minLead:3,
  round:60,          // seconds of flight
  lanes:3,laneW:3,   // lane count and width, m
  laneTime:.2,       // seconds for one lane change
  hitHalf:.55,       // an object is collected when the rider is within hitHalf·laneW of its lane centre
  objY:1.25,         // object height (the rider's chest)
  starsPerRow:.5,    // stars per row on average (F1b: one star every two rows)
  twoStars:.05,      // share of rows with two stars; one star: starsPerRow − 2·twoStars; the rest are empty
  endAuto:8,         // the result screen goes back to the island by itself after this many seconds
  view:'behind',     // the default view
};
const VIS=.9;
// V1: bloom (glow) from the three.js r128 examples, vendored next to three.min.js; loaded on first use
const BLOOM_FILES=['shaders/CopyShader','shaders/LuminosityHighPassShader','postprocessing/EffectComposer','postprocessing/ShaderPass','postprocessing/RenderPass','postprocessing/UnrealBloomPass'];

/* Object kinds a row slot can hold. F2 adds letters, F3 hazards. make() is called once per slot. */
function makeKinds(THREE){
  // a five-pointed star, extruded, shared by every star
  const sh=new THREE.Shape();
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?.3:.72;const x=Math.sin(a)*r,y=Math.cos(a)*r;i?sh.lineTo(x,y):sh.moveTo(x,y)}
  const starGeo=new THREE.ExtrudeGeometry(sh,{depth:.16,bevelEnabled:true,bevelThickness:.05,bevelSize:.05,bevelSegments:1});
  starGeo.center();
  const starMat=new THREE.MeshLambertMaterial({color:0xffcc2a,emissive:0x8a5a00});
  // V1: a dark outline (inverted hull), shown with gold themes so stars read on white clouds
  const olMat=new THREE.MeshBasicMaterial({color:0x5a2e08,side:THREE.BackSide});
  const all=[];
  return {
    /* gold: true — toon gold with an outline (skyTale), false — the F1 star */
    style(gold){for(const m of all){m.material=gold?goldMat(THREE):starMat;m.children[0].visible=gold}},
    star:{
      make:()=>{
        const m=new THREE.Mesh(starGeo,starMat),o=new THREE.Mesh(starGeo,olMat);
        o.scale.set(1.14,1.14,1.6);o.visible=false;o.raycast=()=>{};o.userData.outline=true;o.name='outline';m.add(o);
        all.push(m);return m;
      },
      spin:2.4,
      onHit:R=>{R.stars++;R.sfx('star');R.feel('joy')},
    },
  };
}

export function createRunner(ctx){
  const {THREE,renderer}=ctx,C=RUNNER_CFG;
  const rnd=Math.random;
  const $=id=>document.getElementById(id);
  const el=$('runner'),nEl=$('runN'),barEl=$('runBar'),endEl=$('runEnd'),endTxt=$('runEndTxt'),nextBtn=$('runNext'),lBtn=$('runL'),rBtn=$('runR');

  let built=false,lastLane=1,strips=[],stripGeo,stripMat,markGeo,markMat,trackY=0,trackOn=false,scene,cam,theme,themeId,KINDS;
  let rider,pose,headPivot,head,broom,face,hero,heroes={},backdrop=null,backdrops={},bloomWanted=false;
  let rows=[],nRows=0,scenery=[],sceneryOn=0,chasers={},chaser=null;
  // the current view and what follows from it
  let V=null,viewId=null,speed=C.speed,gap=C.rowGap,spawn=76,flow=1;
  // state
  let phase='off',       // off | fly | end
    done=null,T=null,t=0,stars=0,lane=0,x=0,fromX=0,lp=1,endT=0,dist=0,
    bankZ=0,bankY=0,hopT=1,hopH=0,glanceT=5,glanceA=-1,glanceDir=1;
  const size=new THREE.Vector2();
  const Z=s=>flow*s;     // a row's world z from its distance along the path

  /* ---------- building (once) ---------- */
  /* the hero of the theme (js/runner-hero.js), built on first use and kept */
  function setHero(kind){
    kind=HEROES[kind]?kind:'classic';
    const h=heroes[kind]||(heroes[kind]=HEROES[kind](THREE));
    if(hero===h)return;
    if(rider)scene.remove(rider);
    hero=h;rider=h.group;pose=h.pose;headPivot=h.headPivot;head=h.head;broom=h.broom;face=h.face;
    rider.traverse(o=>{o.castShadow=o.receiveShadow=false});
    scene.add(rider);
  }
  function newRow(){
    const r={s:0,live:false,slots:[]};
    for(let k=0;k<C.lanes;k++){
      const s={lane:k-(C.lanes-1)/2,kind:null,mesh:null,meshes:{},pop:0};
      s.mesh=slotMesh(s,'star');s.mesh.visible=false;s.mesh=null;   // warm up the F1 kind
      s.mark=new THREE.Mesh(markGeo,markMat);s.mark.rotation.x=-Math.PI/2;s.mark.visible=false;scene.add(s.mark);
      r.slots.push(s);
    }
    rows.push(r);return r;
  }
  function build(){
    built=true;
    scene=new THREE.Scene();
    cam=new THREE.PerspectiveCamera(58,1,.1,400);
    KINDS=makeKinds(THREE);
    // the track (lane strips and row marks); colours and height come from the theme, length from the view
    const tm=o=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,...o});
    stripGeo=new THREE.PlaneGeometry(C.laneW*.8,1);stripMat=tm({});
    markGeo=new THREE.CircleGeometry(.35,12);markMat=tm({});
    setHero('classic');
    for(let k=0;k<C.lanes;k++){const m=new THREE.Mesh(stripGeo,stripMat);m.rotation.x=-Math.PI/2;m.position.x=(k-(C.lanes-1)/2)*C.laneW;strips.push(m);scene.add(m)}
  }
  function slotMesh(s,kind){
    let m=s.meshes[kind];
    if(!m){m=s.meshes[kind]=KINDS[kind].make();m.visible=false;scene.add(m)}
    return m;
  }
  function setSlot(s,kind){
    if(s.mesh)s.mesh.visible=false;
    s.kind=kind;s.pop=0;s.mesh=kind?slotMesh(s,kind):null;
    if(s.mesh){s.mesh.visible=true;s.mesh.scale.setScalar(1)}
  }

  /* ---------- theme ---------- */
  let bgTex=null,hemi=null,sun=null;
  function applyTheme(id){
    if(!RUNNER_THEMES[id])id='sky';
    if(themeId===id)return;
    themeId=id;theme=RUNNER_THEMES[id];
    const c=document.createElement('canvas');c.width=2;c.height=256;const x=c.getContext('2d');
    const gr=x.createLinearGradient(0,0,0,256);gr.addColorStop(0,theme.bgTop);gr.addColorStop(.75,theme.bgBottom);gr.addColorStop(1,theme.bgBottom);
    x.fillStyle=gr;x.fillRect(0,0,2,256);
    if(bgTex)bgTex.dispose();bgTex=new THREE.CanvasTexture(c);scene.background=bgTex;
    // V1: the layered backdrop (it sets its own sky as the background), the theme's hero, gold stars
    if(backdrop)backdrop.show(false);
    backdrop=null;
    if(theme.layers){backdrop=backdrops[id]||(backdrops[id]=createBackdrop(THREE,scene,theme.layers));backdrop.show(true);loadOverrides(THREE,theme.layers.dir)}
    setHero(theme.hero);
    KINDS.style(!!theme.gold);
    scene.fog=new THREE.Fog(theme.fog.color,theme.fog.near,theme.fog.far);
    const L=theme.light;
    if(hemi)scene.remove(hemi,sun);
    hemi=new THREE.HemisphereLight(L.sky,L.ground,L.hemi);sun=new THREE.DirectionalLight(L.sun,L.sunI);sun.position.set(...L.sunPos);
    scene.add(hemi,sun);
    for(const o of scenery)scene.remove(o);scenery=[];
    for(const k in chasers)scene.remove(chasers[k]);chasers={};chaser=null;
    const K=theme.track;trackOn=!!K;
    strips.forEach(m=>{m.visible=trackOn});
    if(K){stripMat.color.setHex(K.color);stripMat.opacity=K.opacity;markMat.color.setHex(K.mark);markMat.opacity=K.markOpacity;trackY=K.y;strips.forEach(m=>{m.position.y=K.y})}
  }

  /* ---------- view (camera preset) ---------- */
  function applyView(id){
    const views=theme.views||{};
    viewId=views[id]?id:views[C.view]?C.view:Object.keys(views)[0];V=views[viewId];
    speed=V.speed||C.speed;gap=V.rowGap||C.rowGap;flow=V.from==='bottom'?-1:1;
    spawn=V.spawn||0;
    // the rider faces away from the camera or towards it; the face cap is on the −z side of the head
    pose.rotation.set(0,V.faces==='camera'?Math.PI:0,0);
    rider.scale.setScalar(V.scale||1);
    // the pursuer placeholder
    for(const k in chasers)chasers[k].visible=false;
    chaser=null;
    if(V.chaser){chaser=chasers[viewId]||(chasers[viewId]=V.chaser.make(THREE));if(!chaser.parent)scene.add(chaser);chaser.visible=true;chaser.position.set(...V.chaser.at)}
    setupCam();
    if(backdrop){const c=V.cam;backdrop.setView(c.pos[1],trackY,C.laneW*(half+.5)+.6,Math.abs(c.pos[0])+c.follow*C.laneW*half)}
    // the row pool: enough rows to cover the path from the spawn line to the tail
    nRows=Math.ceil((spawnMax()+V.tail)/gap)+2;
    while(rows.length<nRows)newRow();
    rows.forEach((r,i)=>{if(i>=nRows){r.live=false;clearRow(r);r.slots.forEach(s=>{s.mark.visible=false})}});
    // the strips cover the path from the spawn line to the tail
    const len=spawnMax()+V.tail;
    strips.forEach(m=>{m.scale.y=len;m.position.z=Z((V.tail-spawnMax())/2)});
  }
  const spawnMax=()=>V.from==='bottom'?Math.max(spawn,30):spawn;
  const half=(C.lanes-1)/2,laneX=l=>l*C.laneW;
  const _v=new THREE.Vector3(),_rc=new THREE.Raycaster(),_n=new THREE.Vector2();
  function setupCam(){
    renderer.getSize(size);
    const a=size.x/Math.max(1,size.y),c=V.cam,cx=x*c.follow;
    cam.position.set(c.pos[0]+cx,c.pos[1],c.pos[2]);cam.lookAt(c.look[0]+cx,c.look[1],c.look[2]);
    // all three lanes must fit across at the rider: widen the vertical fov on narrow (portrait) screens
    const d=Math.hypot(c.pos[0],c.pos[1]-1.6,c.pos[2]);
    // fit: half-width (m) that must be on screen at the rider's depth; by default the lane edges plus the camera's follow shift
    const needH=Math.atan((c.fit||C.laneW*(half+.5)*(1+c.follow)+.8)/d);
    const fov=Math.max(c.fov,2*Math.atan(Math.tan(needH)/a)*180/Math.PI);
    if(cam.aspect!==a||cam.fov!==fov){cam.aspect=a;cam.fov=fov;cam.updateProjectionMatrix()}
    cam.updateMatrixWorld();
    if(V.from==='bottom'){
      // rows appear just past the bottom edge of the screen, at their own height
      _n.set(0,-1);_rc.setFromCamera(_n,cam);const o=_rc.ray.origin,dv=_rc.ray.direction;
      const z=dv.y<0?o.z+(C.objY+.8-o.y)/dv.y*dv.z:60;
      spawn=Math.max(5,Math.min(60,z+(V.spawnPad||0)));
    }
  }

  /* scenery: spread along the path; every item is kept clear of the lanes on screen */
  function sceneryRange(){return {near:V.cam.pos[2]+12,far:-(Math.max(spawnMax(),76)+30)}}
  function bounds(o){
    if(!o.userData.b){
      const q=o.rotation.y,s=o.scale.x,P=o.position.clone();o.rotation.y=0;o.scale.setScalar(1);o.position.set(0,0,0);o.updateMatrixWorld(true);
      const b=new THREE.Box3().setFromObject(o);
      o.userData.b={r:Math.max(-b.min.x,b.max.x,-b.min.z,b.max.z),lo:b.min.y,hi:b.max.y};
      o.rotation.y=q;o.scale.setScalar(s);o.position.copy(P);
    }
    return o.userData.b;
  }
  /* An item under the track shows through the lanes when a ray from the camera through a lane hits it.
     Seen from a camera at height h, a point at height y lands on the track plane at camX + (x − camX)·t,
     t = (h − trackY)/(h − y); the lowest point of the item lands closest to the middle. So it is clear of the
     lanes for any z (and any camera shift by follow) when |x| ≥ R + cx + (W + cx)/t. Items reaching above
     the track are pushed down first. */
  function keepClear(o){
    const b=bounds(o),s=o.scale.x,h=V.cam.pos[1],W=C.laneW*(half+.5)+.6,cx=Math.abs(V.cam.pos[0])+V.cam.follow*C.laneW*half;
    const R=b.r*s;
    if(o.position.y+b.hi*s>trackY-.3)o.position.y=trackY-.3-b.hi*s;
    const t=(h-trackY)/(h-(o.position.y+b.lo*s)),need=R+cx+(W+cx)/t;
    if(Math.abs(o.position.x)<need)o.position.x=(o.position.x<0?-1:1)*(need+rnd()*12);
  }
  function setupScenery(){
    const S=theme.scenery,want=S.count[Math.max(0,Math.min(2,ctx.gfx|0))];
    while(scenery.length<want){const o=S.make(THREE,rnd);scene.add(o);scenery.push(o)}
    sceneryOn=want;
    const {near,far}=sceneryRange();
    scenery.forEach((o,i)=>{o.visible=i<want;if(o.visible){S.place(o,rnd,near-(near-far)*(i+rnd())/want);keepClear(o)}});
  }

  /* ---------- rows ---------- */
  /* F1 rows hold stars only: none, one (near the previous one, so the stars make a line, not a zigzag),
     or two (every lane but one). On average starsPerRow stars a row. */
  function rollRow(){
    const u=rnd(),two=C.twoStars,one=C.starsPerRow-2*two;
    const n=u<two?2:u<two+one?1:0;
    const out=[];
    if(n===1){const pick=Math.max(0,Math.min(C.lanes-1,lastLane+(rnd()<.5?0:rnd()<.5?-1:1)));lastLane=pick;out.push(pick)}
    if(n===2){const skip=Math.floor(rnd()*C.lanes);for(let k=0;k<C.lanes;k++)if(k!==skip)out.push(k)}
    return out;
  }
  function fillRow(r){const k=rollRow();r.slots.forEach((s,i)=>setSlot(s,k.includes(i)?'star':null))}
  const clearRow=r=>r.slots.forEach(s=>setSlot(s,null));
  // the first row starts a little ahead so the first second is calm; the rest follow every gap
  function placeRows(){
    for(let i=0;i<nRows;i++){
      const r=rows[i];r.s=-gap*(2.5+i);r.live=r.s>=-spawn;
      if(r.live)fillRow(r);else clearRow(r);
    }
    // the first row always has a star in the middle lane: something to fly at from the first second
    rows[0].slots.forEach((s,k)=>setSlot(s,k===(C.lanes-1)/2?'star':null));lastLane=(C.lanes-1)/2;
  }

  /* ---------- lanes ---------- */
  function move(dir){
    if(phase!=='fly')return false;
    const nl=Math.max(-half,Math.min(half,lane+dir));
    if(nl===lane)return false;          // already at the edge: nothing happens
    fromX=x;lane=nl;lp=0;
    return true;
  }
  const ease=p=>p*p*(3-2*p);

  /* ---------- input ---------- */
  // every camera looks towards −z, so ← (left on screen) is always −x
  addEventListener('keydown',e=>{
    if(phase==='off')return;
    const c=e.code;
    if(phase==='fly'){
      if(c==='ArrowLeft'||c==='KeyA'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)move(-1)}
      else if(c==='ArrowRight'||c==='KeyD'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)move(1)}
      else if(c==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish()}
    }else if(phase==='end'&&(c==='Enter'||c==='Space'||c==='Escape')){e.preventDefault();e.stopImmediatePropagation();finish()}
  },true);
  const tap=(b,dir)=>b&&b.addEventListener('pointerdown',e=>{e.preventDefault();move(dir)});
  tap(lBtn,-1);tap(rBtn,1);
  if(nextBtn)nextBtn.addEventListener('click',()=>finish());

  /* ---------- sound and feelings ---------- */
  const R={get stars(){return stars},set stars(v){stars=v},
    sfx(k){try{if(k==='star'){ctx.tone(880,.09,'triangle',.07);ctx.tone(1320,.14,'triangle',.06,.06)}}catch(_){}},
    feel(name){const e=face.set(name);if(e&&e.hop){hopT=0;hopH=e.hop}}};

  /* ---------- round ---------- */
  function start(opts,d){
    if(!built)build();
    done=d;T=opts.T;
    applyTheme(opts.theme||ctx.theme||'sky');applyView(opts.view||ctx.view||C.view);setupScenery();closeup=null;
    t=0;stars=0;lane=0;x=0;fromX=0;lp=1;endT=0;dist=0;lastLane=1;bankZ=bankY=0;hopT=1;glanceA=-1;glanceT=rndIn(V.glance&&V.glance.every);
    placeRows();
    const ld=leadTime();if(ld<C.minLead)console.warn('runner: in view',viewId,'rows show up only',ld.toFixed(2),'s ahead');
    rider.position.set(0,1,0);headPivot.rotation.set(V.headTilt||0,0,0);
    face.setBase('neutral',true);
    nEl.textContent='0';barEl.style.width='100%';
    lBtn.setAttribute('aria-label',T.run_left);rBtn.setAttribute('aria-label',T.run_right);nextBtn.textContent=T.run_next;
    el.dataset.cam=viewId;          // the HUD may place things per view (index.html CSS)
    endEl.hidden=true;el.hidden=false;document.body.classList.add('flying');
    phase='fly';
    update(0);
  }
  const rndIn=r=>r?r[0]+rnd()*(r[1]-r[0]):1e9;
  function end(){
    phase='end';endT=0;
    face.setBase('proud');
    endTxt.textContent=T.run_total(stars);endEl.hidden=false;
    try{nextBtn.focus({preventScroll:true})}catch(_){}
    ctx.say(T.run_say(stars));
  }
  function finish(){
    if(!done)return;
    const d=done;done=null;d({stars});
  }
  function stop(){
    phase='off';done=null;
    el.hidden=true;endEl.hidden=true;document.body.classList.remove('flying');
  }

  function update(dt){
    if(phase==='off')return;
    const flying=phase==='fly';
    if(flying){
      t+=dt;
      if(t>=C.round){t=C.round;end()}
    }else{
      endT+=dt;
      if(endT>=C.endAuto)finish();
    }
    // the world slows to a gentle drift on the result screen
    const v=flying?speed:speed*.25,ds=v*dt;dist+=ds;
    /* rider: lane change and a bit of life */
    const px=x;
    if(lp<1){lp=Math.min(1,lp+dt/C.laneTime);x=fromX+(laneX(lane)-fromX)*ease(lp)}else x=laneX(lane);
    const vx=dt>0?(x-px)/dt:0;
    if(hopT<.45)hopT+=dt;
    const hop=hopT<.45?hopH*Math.sin(Math.PI*hopT/.45):0;
    rider.position.x=x;rider.position.y=1+Math.sin(dist*.35*16/speed)*.1+hop;
    const clamp=(v,m)=>Math.max(-m,Math.min(m,v)),k=Math.min(1,dt*14),f=V.faces==='camera'?-1:1;
    bankZ+=(clamp(-vx*.02,.3)-bankZ)*k;bankY+=(clamp(-vx*.008,.14)-bankY)*k;   // bank into the turn (mirrored when facing us)
    /* a glance over the shoulder now and then (only where the view asks for it); off the middle lane it turns
       towards the camera's side, so the face never turns edge-on */
    let gl=0;
    if(V.glance){
      if(glanceA<0){if((glanceT-=dt)<=0){glanceA=0;glanceDir=Math.abs(x)>.5?-Math.sign(x):rnd()<.5?-1:1}}
      else{glanceA+=dt;const p=glanceA/V.glance.dur;if(p>=1){glanceA=-1;glanceT=rndIn(V.glance.every)}else gl=glanceDir*V.glance.yaw*Math.sin(Math.PI*p)}
    }
    pose.rotation.set(0,(f<0?Math.PI:0)+f*bankY+gl*.15,f*bankZ);
    headPivot.rotation.set(V.headTilt||0,gl*.85,0);
    broom.rotation.z=Math.sin(dist*.6)*.03;
    if(hero.update)hero.update(dt,{dist,vx,speed,flying});
    face.update(dt);
    /* rows */
    const spin=t*KINDS.star.spin;
    let minS=0;for(let i=0;i<nRows;i++)if(rows[i].s<minS)minS=rows[i].s;minS+=ds;     // where the farthest row will be after this step
    for(let i=0;i<nRows;i++){
      const r=rows[i];
      const s0=r.s;r.s+=ds;
      if(!r.live&&r.s>=-spawn){r.live=true;if(flying)fillRow(r);else clearRow(r)}
      if(flying&&r.live&&s0<0&&r.s>=0){          // the row passes the rider: collect what is in the rider's lane
        for(const s of r.slots){
          if(s.kind&&!s.pop&&Math.abs(x-laneX(s.lane))<C.hitHalf*C.laneW){KINDS[s.kind].onHit(R,s);s.pop=.001;nEl.textContent=stars}
        }
      }
      const z=Z(r.s);
      for(const s of r.slots){
        s.mark.visible=trackOn&&r.live;
        s.mark.position.set(laneX(s.lane),trackY+.01,z);
        if(!s.mesh)continue;
        const m=s.mesh;
        if(s.pop){                         // collected: fly up, grow, then vanish
          s.pop+=dt;const p=s.pop/.3;
          if(p>=1){setSlot(s,null);continue}
          // facing us, it goes up behind the head, never between the face and the camera
          const pz=V.faces==='camera'?z+(-.9-z)*Math.min(1,p*4):z;
          m.position.set(laneX(s.lane)*(1-p)+x*p,C.objY+p*(V.faces==='camera'?2.4:1.6),pz);m.scale.setScalar(1+p*.6);m.rotation.y=spin*3;
        }else if(r.s>V.past){setSlot(s,null)}    // missed: gone once past, so it never fills the camera
        else{
          let sc=1;
          if(V.grow)sc=Math.min(sc,Math.max(0,(r.s+spawn)/V.grow));     // thrown by the chaser: grows out of it
          if(V.past>3)sc=Math.min(sc,Math.max(0,(V.past-r.s)/2));      // flies past the rider and fades before the camera
          m.scale.setScalar(sc);
          m.position.set(laneX(s.lane),C.objY+Math.sin(t*3+s.lane)*.08,z);m.rotation.y=spin;
        }
      }
      if(r.s>V.tail){                // past the tail: goes to the far end, before the spawn line
        r.s=minS-gap;minS=r.s;r.live=false;clearRow(r);
        for(const s of r.slots)s.mark.visible=false;
      }
    }
    /* scenery drifts along z (towards the camera, or away when the rider flies at us) */
    const S=theme.scenery,sdz=ds*S.speed*V.world,{near,far}=sceneryRange();
    for(let i=0;i<sceneryOn;i++){
      const o=scenery[i];o.position.z+=sdz;
      if(V.world>0&&o.position.z>near){S.place(o,rnd,far-rnd()*20);keepClear(o)}
      else if(V.world<0&&o.position.z<far-20){S.place(o,rnd,near-rnd()*10);keepClear(o)}
    }
    if(backdrop)backdrop.update(ds*V.world);
    if(chaser){chaser.position.y=V.chaser.at[1]+Math.sin(dist*.05)*.6;chaser.position.x=V.chaser.at[0]+Math.sin(dist*.031)*2;if(chaser.userData.update)chaser.userData.update(dt,dist/speed)}
    /* hud */
    barEl.style.width=(100*(1-t/C.round)).toFixed(1)+'%';
  }

  /* V1: bloom on the Nice and Super levels (gfx ≥ 1) for themes that ask for it; the scripts load on first use
     and until then the frame is drawn without it. On WebGL2 the composer draws into a multisampled target,
     so the picture keeps its antialiasing. */
  let bloomLoad=null,composers={},composer=null,bloomPass=null,renderPass=null,bloomOn=false;
  function loadBloom(){
    if(bloomLoad)return bloomLoad;
    const one=f=>new Promise((ok,no)=>{const sc=document.createElement('script');sc.src='vendor/three-examples/'+f+'.js?v=dev';sc.onload=ok;sc.onerror=()=>no(new Error(f));document.head.appendChild(sc)});
    return bloomLoad=BLOOM_FILES.reduce((p,f)=>p.then(()=>one(f)),Promise.resolve()).then(()=>true,e=>{console.warn('runner: no bloom,',e.message);return false});
  }
  function bloomFrame(c){
    if(!THREE.UnrealBloomPass){loadBloom();return false}
    // Super: a multisampled target keeps the antialiasing; Nice: a plain one (≈ 25% cheaper, edges a bit rougher)
    const ms=ctx.gfx>=2&&renderer.capabilities.isWebGL2&&!!THREE.WebGLMultisampleRenderTarget;
    const pr=renderer.getPixelRatio();renderer.getSize(size);
    let C2=composers[ms];
    if(!C2){
      let rt;
      if(ms){rt=new THREE.WebGLMultisampleRenderTarget(size.x*pr,size.y*pr,{minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat});rt.samples=4}
      const cp=new THREE.EffectComposer(renderer,rt),rp=new THREE.RenderPass(scene,c),bp=new THREE.UnrealBloomPass(new THREE.Vector2(size.x,size.y),1,0,1);
      cp.addPass(rp);cp.addPass(bp);
      C2=composers[ms]={cp,rp,bp,key:''};
    }
    composer=C2.cp;renderPass=C2.rp;bloomPass=C2.bp;
    const key=size.x+'x'+size.y+'@'+pr;
    if(key!==C2.key){C2.key=key;composer.setPixelRatio(pr);composer.setSize(size.x,size.y)}
    const B=theme.bloom;bloomPass.strength=B.strength;bloomPass.radius=B.radius;bloomPass.threshold=B.threshold;
    renderPass.camera=c;composer.render();
    return true;
  }
  /* a close-up camera for screenshots (?debug): 'hero' — the rider's face and scarf, 'chaser' — the pursuer */
  let closeup=null;const camC=new THREE.PerspectiveCamera(35,1,.1,600);
  function closeCam(){
    const a=size.x/Math.max(1,size.y);if(camC.aspect!==a){camC.aspect=a;camC.updateProjectionMatrix()}
    scene.updateMatrixWorld();
    if(closeup==='hero'){
      const h=new THREE.Vector3();head.getWorldPosition(h);
      const f=new THREE.Vector3(0,0,-1).transformDirection(head.matrixWorld);   // the way the face looks
      const side=new THREE.Vector3().crossVectors(f,new THREE.Vector3(0,1,0)).normalize();
      camC.position.copy(h).addScaledVector(f,4.6).addScaledVector(side,-1.6).add(new THREE.Vector3(0,.5,0));
      camC.lookAt(h.x,h.y-.75,h.z);
    }else if(chaser){
      const p=new THREE.Vector3();chaser.getWorldPosition(p);
      camC.position.set(p.x+9,p.y+12,p.z+34);camC.lookAt(p.x,p.y+7,p.z);
    }
    camC.updateMatrixWorld();
    return camC;
  }
  function render(){
    setupCam();
    const c=closeup?closeCam():cam;
    bloomWanted=!!(theme.bloom&&ctx.gfx>=1);
    bloomOn=bloomWanted&&bloomFrame(c);
    if(!bloomOn)renderer.render(scene,c);
  }

  /* lead(): seconds from the moment a row (middle lane) is on screen and out of the fog to the moment it reaches the rider */
  function leadTime(){
    if(!V)return 0;
    setupCam();
    const f=theme.fog;
    for(let s=-spawn+(V.grow||0)/2;s<0;s+=.25){
      _v.set(0,C.objY,Z(s)).applyMatrix4(cam.matrixWorldInverse);
      const depth=-_v.z;if(depth<=cam.near)continue;
      if((depth-f.near)/(f.far-f.near)>=VIS)continue;
      _v.applyMatrix4(cam.projectionMatrix);
      if(Math.abs(_v.x)<=1&&Math.abs(_v.y)<=1)return -s/speed;
    }
    return 0;
  }

  /* ---------- checks for the test (?debug) ---------- */
  const _p=new THREE.Vector3(),_d=new THREE.Vector3();
  const visibleMeshes=()=>{const out=[];scene.traverseVisible(o=>{if(o.isMesh)out.push(o)});return out};
  /* the face is seen when rays from the camera to five points of it hit the face first (nothing in front) */
  function faceVisible(){
    scene.updateMatrixWorld();setupCam();
    const r=hero.headR+.003,pts=[[0,-.06],[-.3,-.06],[.3,-.06],[0,.4],[0,.15]],all=visibleMeshes();
    let ok=0;const bad=[];
    for(const [a,b] of pts){
      const hr=r*Math.cos(b);
      _p.set(-hr*Math.sin(a),-r*Math.sin(b),-hr*Math.cos(a)).applyMatrix4(face.mesh.matrixWorld);
      _d.subVectors(_p,cam.position);const L=_d.length();_d.normalize();
      _rc.set(cam.position,_d);_rc.near=0;_rc.far=L+.5;
      const hit=_rc.intersectObjects(all,false)[0];
      const v=_p.clone().project(cam),on=Math.abs(v.x)<=1&&Math.abs(v.y)<=1;
      if(on&&hit&&hit.object===face.mesh&&Math.abs(hit.distance-L)<.06)ok++;else bad.push(hit?hit.object.name||hit.object.type:'none');
    }
    return {ok:ok===pts.length,n:ok,bad};
  }
  /* the rider on screen: ndc box of rider + broom, and the face height in pixels */
  function riderBox(){
    scene.updateMatrixWorld();setupCam();
    // every vertex of the rider projected: the real outline on screen (a world box would grow with the broom pointing at us)
    const o={x0:9,x1:-9,y0:9,y1:-9};
    rider.traverse(m=>{
      if(!m.isMesh||!m.visible)return;
      const P=m.geometry.attributes.position;
      for(let i=0;i<P.count;i++){_p.fromBufferAttribute(P,i).applyMatrix4(m.matrixWorld).project(cam);o.x0=Math.min(o.x0,_p.x);o.x1=Math.max(o.x1,_p.x);o.y0=Math.min(o.y0,_p.y);o.y1=Math.max(o.y1,_p.y)}
    });
    head.getWorldPosition(_p);const top=_p.clone().add(new THREE.Vector3(0,hero.headR,0)).project(cam),bot=_p.clone().add(new THREE.Vector3(0,-hero.headR,0)).project(cam);
    o.headY=_p.clone().project(cam).y;o.facePx=Math.abs(top.y-bot.y)/2*size.y;
    // the rider's own height on screen, from the pompom to the boots, in % of the screen height
    const hi=headPivot.localToWorld(new THREE.Vector3(...hero.top)).project(cam),lo=pose.localToWorld(new THREE.Vector3(...hero.bottom)).project(cam);
    o.heightPct=Math.abs(hi.y-lo.y)/2*100;
    for(const k in o)o[k]=+o[k].toFixed(3);
    return o;
  }
  /* how many rays from the camera through points of the lanes near the rider hit a scenery item (must be 0) */
  function cloudHits(){
    scene.updateMatrixWorld();setupCam();
    const items=[];for(let i=0;i<sceneryOn;i++)scenery[i].traverse(o=>{if(o.isMesh)items.push(o)});
    let n=0;_rc.camera=cam;     // sprites (skyTale clouds) need the camera to be hit
    for(let l=-half-.5;l<=half+.5;l+=.5)for(let s=-25;s<=2;s+=2.5){
      _p.set(laneX(l),trackY,Z(s));_d.subVectors(_p,cam.position).normalize();
      _rc.set(cam.position,_d);_rc.near=0;_rc.far=400;
      if(_rc.intersectObjects(items,false).length)n++;
      if(backdrop)n+=backdrop.rayHits(cam.position,_d);
    }
    return n;
  }
  /* V1: a row in the middle lane (the rider there too, at rest) must not hide behind the rider's body too early.
     From the moment it is on screen and out of the fog (as lead()), walk it towards the rider; it is hidden when
     the ray to its centre, or 3 of 5 rays (centre and 4 points of the star), hit the rider first.
     clear: seconds it stays seen; hiddenAt: seconds before the rider when it first hides (0 = never). */
  function occlusion(){
    if(!V)return null;
    const keep=[rider.position.x,rider.position.y];rider.position.set(0,1,0);
    scene.updateMatrixWorld();setupCam();
    const mine=[];rider.traverse(o=>{if(o.isMesh&&o.visible&&!o.userData.outline)mine.push(o)});
    const f=theme.fog,off=[[0,0],[-.45,0],[.45,0],[0,-.45],[0,.45]];
    let first=null,hidden=null;
    for(let s=-spawn+(V.grow||0)/2;s<0;s+=.25){
      const z=Z(s);
      if(first===null){
        _v.set(0,C.objY,z).applyMatrix4(cam.matrixWorldInverse);
        const depth=-_v.z;if(depth<=cam.near||(depth-f.near)/(f.far-f.near)>=VIS)continue;
        _v.applyMatrix4(cam.projectionMatrix);if(Math.abs(_v.x)>1||Math.abs(_v.y)>1)continue;
        first=s;
      }
      let blocked=0,centre=false;
      off.forEach(([dx,dy],i)=>{
        _p.set(dx,C.objY+dy,z);_d.subVectors(_p,cam.position);const L=_d.length();_d.normalize();
        _rc.set(cam.position,_d);_rc.near=0;_rc.far=L-.2;
        if(_rc.intersectObjects(mine,false).length){blocked++;if(!i)centre=true}
      });
      if(centre||blocked>=3){hidden=s;break}
    }
    rider.position.set(keep[0],keep[1]);scene.updateMatrixWorld();
    if(first===null)return {clear:0,hiddenAt:0,lead:0};
    const r=v=>+v.toFixed(2);
    return {clear:r(((hidden??0)-first)/speed),hiddenAt:r(-(hidden??0)/speed),lead:r(-first/speed)};
  }
  function rowStats(n){
    const keep=lastLane;let st=0,two=0,empty=0;
    for(let i=0;i<n;i++){const k=rollRow().length;st+=k;if(k===2)two++;if(!k)empty++}
    lastLane=keep;
    return {perRow:st/n,two:two/n,empty:empty/n};
  }

  const objects=()=>{
    const out=[];
    for(let i=0;i<nRows;i++){const r=rows[i];for(const s of r.slots)if(s.kind&&!s.pop)out.push({kind:s.kind,lane:s.lane,s:+r.s.toFixed(2),z:+Z(r.s).toFixed(2)})}
    return out.sort((a,b)=>b.s-a.s);
  };

  return {
    start,stop,update,render,move,
    get head(){return head},get headPivot(){return headPivot},get face(){return face},
    // test / debug hook (window.__g.runner)
    hook:{
      get active(){return phase==='fly'},get phase(){return phase},get lane(){return lane},get x(){return x},
      get t(){return t},get stars(){return stars},get objects(){return objects()},
      get view(){return viewId},get speed(){return speed},get spawn(){return spawn},get emotion(){return face&&face.emotion},
      get views(){return RUNNER_THEMES.sky.views},
      lead:leadTime,cfg:C,tick:dt=>update(dt),move,faceVisible,riderBox,cloudHits,rowStats,
      // V1
      get theme(){return themeId},occlusion,
      get bloom(){return {wanted:bloomWanted,on:bloomOn,loaded:!!THREE.UnrealBloomPass}},
      layers:()=>backdrop?Object.fromEntries(backdrop.items.map(it=>[it.l.name,artSource()[it.l.name]])):null,
      art:artSource,
      closeup:k=>{closeup=k||null},
      get chaser(){return chaser},get hero(){return hero},
    },
  };
}
