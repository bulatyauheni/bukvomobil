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
// ctx: THREE, renderer, say(id, params, opts) (js/phrases.js), hush() (drop what waits to be said), voiceLeft() (s until the voice is free), tone(f,d,type,v,when) (may be a no-op), getters: gfx (0..2),
// view, theme — overrides for ?dev and tests (null: none).
//
// W1: what the flight is comes from the location (js/locations.js) in start(opts): opts.theme, opts.view, opts.chaser
// ({make(THREE) → Object3D, at:[x,y,z]}: stands where the view keeps a chaser), opts.arsenal (a kit of
// js/runner-arsenal.js, or null), opts.ride ('broom': the only ride so far), opts.lesson (instead of ctx.lesson, e.g. a
// word, js/runner-word.js), opts.dress(hero) (puts on what is worn, js/wear.js; called whenever the hero is set).
// The engine itself knows no location, host or item.
// opts.T (from stations) gives the texts: run_total(n), run_stars(n), run_next, run_left, run_right,
// run_ask. What the voice says is in the catalogue (js/phrases.js), not in T.
// F2: ctx.lesson (optional) turns the flight into letter tasks — see js/runner-letters.js. Without it rows hold stars only.
// F3: with letter tasks an arsenal may join in (opts.arsenal; the hut's: pots, fly agarics, apples, feathers; hearts) — js/runner-arsenal.js.

import {RUNNER_THEMES} from './runner-themes.js?v=dev';
import {HEROES} from './runner-hero.js?v=dev';
import {goldMat} from './runner-toon.js?v=dev';
import {createBackdrop,loadOverrides,artSource,artTexture} from './runner-backdrop.js?v=dev';
import {letterMesh,dress,warm,GLYPH} from './runner-glyph.js?v=dev';
import {createLetterTasks,TASK_CFG} from './runner-letters.js?v=dev';
import {makeArsenalKinds,createArsenal,HAZARDS,ARSENAL_KITS} from './runner-arsenal.js?v=dev';

/* Every gameplay number in one place. Distances are metres along a row's path. Speed and row gap may be
   overridden by a view (see VIEWS in runner-themes.js). */
export const RUNNER_CFG={
  speed:16,          // m/s, constant for the whole round
  rowGap:13,         // metres between rows (0.8 s at speed)
  rowGapK:2,         // F2: rows twice as far apart (1.6 s): every 2nd row is kept empty for a task (S2.3: the voice sets the pace)
  // A row counts as visible once it is on screen and the fog hides less than VIS of it; from there to the
  // rider takes lead() seconds. Must stay ≥ minLead (a console warning otherwise).
  minLead:3,
  maxRound:240,      // F4a: no timer; a soft ceiling, s: then the host is tired ("Ох, устала я, внучок!") and the usual result
  wordEnd:3,         // F4a: s from a complete word to the result (the party, the host gives the item)
  lanes:3,laneW:3,   // lane count and width, m
  laneTime:.2,       // seconds for one lane change
  hitHalf:.55,       // an object is collected when the rider is within hitHalf·laneW of its lane centre
  objY:1.25,         // object height (the rider's chest)
  starsPerRow:.35,   // F2: bonus stars per row between task rows (F1b had .5 on every row)
  twoStars:0,        // share of rows with two stars; one star: starsPerRow − 2·twoStars; the rest are empty
  boost:.7,          // F2: seconds of the little dash after a right letter (the world rushes by, rows keep their speed)
  endAuto:8,         // the result screen goes back to the island by itself after this many seconds
  view:'behind',     // the default view
  // F3: the arsenal (js/runner-arsenal.js), in flights with letters whose location brings one (opts.arsenal)
  arsenal:{
    on:true,
    hearts:3,          // hearts at the start, and the most there can be
    from:0,            // F3b: no things until more than this many tasks were asked (0: never before the first task)
    every:[2,3],       // a hazard (pot or fly agaric) at most once every 2–3 tasks
    shroom:.4,         //   share of fly agarics among hazards
    bonusEvery:[2,3],  // a bonus at most once every 2–3 tasks: an apple when a heart is missing, else a feather…
    feather:.5,        //   …this often
    // F4a: the longer the flight, the more hazards and the fewer bonuses: every, bonusEvery and feather go from the values
    // above at 0 s to these at ramp.t s (straight), and stay
    // aim: how often a hazard is thrown into the rider's own lane (when that is not the right letter's), 0 at the start;
    // shroom: the fly agarics' share falls, so more of the hazards are pots. At most one hazard every 1–2 showings: one at
    // every showing made the flight choppy. Tuned on simulated players (F4a report): a fidgety one ≈ 3 min, a still one ≈ 1.5–2 min
    ramp:{t:120,every:[1,2],bonusEvery:[10,14],feather:.2,shroom:.2,aim:.6},
    shield:5,          // s of the feather's shield
    shroomFor:3,       // s of a fly agaric's spell
    bigHead:1.35,      //   the big head's scale
    shake:.35,         // s of the camera shake after a pot
    boomWait:1,        // "Boom!" is said only if the voice is free within this many s (the letters come first)
  },
};
const VIS=.9;
// V1: bloom (glow) from the three.js r128 examples, vendored next to three.min.js; loaded on first use
const BLOOM_FILES=['shaders/CopyShader','shaders/LuminosityHighPassShader','postprocessing/EffectComposer','postprocessing/ShaderPass','postprocessing/RenderPass','postprocessing/UnrealBloomPass'];

/* L1: what the task chip shows instead of the letter: late — until the hint time, hide — all along */
export const ASK_MARK={late:'?',hide:'👂'};
/* Object kinds a row slot can hold. F2 adds letters, F3 the arsenal's things (js/runner-arsenal.js). make() is called once per slot. */
function makeKinds(THREE){
  // a five-pointed star, extruded, shared by every star
  const sh=new THREE.Shape();
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?.3:.72;const x=Math.sin(a)*r,y=Math.cos(a)*r;i?sh.lineTo(x,y):sh.moveTo(x,y)}
  const starGeo=new THREE.ExtrudeGeometry(sh,{depth:.16,bevelEnabled:true,bevelThickness:.05,bevelSize:.05,bevelSegments:1});
  starGeo.center();
  const starMat=new THREE.MeshLambertMaterial({color:0xffcc2a,emissive:0x8a5a00});
  // V1: a dark outline (inverted hull), shown with gold themes so stars read on white clouds
  const olMat=new THREE.MeshBasicMaterial({color:0x3a1d05,side:THREE.BackSide});
  const all=[];let gold=false;
  const look=m=>{m.material=gold?goldMat(THREE):starMat;m.children[0].visible=gold};
  return {
    /* gold: true — toon gold with an outline (skyTale), false — the F1 star; stars made later get it too */
    style(g){gold=g;all.forEach(look)},
    star:{
      make:()=>{
        const m=new THREE.Mesh(starGeo,starMat),o=new THREE.Mesh(starGeo,olMat);
        o.scale.set(1.2,1.2,1.7);o.visible=false;o.raycast=()=>{};o.userData.outline=true;o.name='outline';m.add(o);
        all.push(m);look(m);return m;
      },
      spin:2.4,
      onHit:R=>{R.stars++;R.sfx('star');R.feel('joy');R.sparks('star')},
    },
    // F2: a 3D letter (js/runner-glyph.js); it faces the camera and does not spin, so it always reads
    letter:{
      make:()=>letterMesh(THREE),
      face:true,
      onHit:(R,s)=>R.letterHit(s),
    },
  };
}

export function createRunner(ctx){
  const {THREE,renderer}=ctx,C=RUNNER_CFG;
  const rnd=ctx.rnd||Math.random;   // T1: a seeded stream with ?debug&seed
  const $=id=>document.getElementById(id);
  const el=$('runner'),askEl=$('runAsk'),askT=$('runAskT'),askL=$('runAskL'),askP=$('runAskP'),hintEl=$('runHint'),endStars=$('runEndStars'),nEl=$('runN'),endEl=$('runEnd'),endTxt=$('runEndTxt'),heartsEl=$('runHearts'),restEl=$('runEndRest'),nextBtn=$('runNext'),lBtn=$('runL'),rBtn=$('runR');

  let built=false,lastLane=1,strips=[],stripGeo,stripMat,markGeo,markMat,trackY=0,trackOn=false,scene,cam,theme,themeId,KINDS;
  let rider,pose,headPivot,head,broom,face,hero,heroes={},backdrop=null,backdrops={},bloomWanted=false;
  let rows=[],nRows=0,scenery=[],sceneryOn=0,chasers=new Map(),chaser=null,O={};   // O: the opts of this flight (W1)
  let tasks=null,lesson=null,seq=0,boostT=9,recoilT=9,arsenal=null,shakeT=9,restDue=false;
  // the current view and what follows from it
  let V=null,viewId=null,speed=C.speed,gap=C.rowGap,spawn=76,flow=1;
  // state
  let endWhy=null;
  let phase='off',       // off | fly | end
    done=null,T=null,t=0,stars=0,caught=0,wrong=0,lane=0,x=0,fromX=0,lp=1,endT=0,dist=0,
    bankZ=0,bankY=0,hopT=1,hopH=0,glanceT=5,glanceA=-1,glanceDir=1,glanceK=1;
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
    if(O.dress)O.dress(hero);
  }
  function newRow(){
    const r={s:0,live:false,slots:[]};
    for(let k=0;k<C.lanes;k++){
      const s={lane:k-(C.lanes-1)/2,kind:null,mesh:null,meshes:{},pop:0,row:r,d:null,born:0,knock:0};
      s.mesh=slotMesh(s,'star');s.mesh.visible=false;s.mesh=null;   // warm up the F1 kind
      s.mark=new THREE.Mesh(markGeo,markMat);s.mark.rotation.x=-Math.PI/2;s.mark.visible=false;scene.add(s.mark);
      r.slots.push(s);
    }
    rows.push(r);return r;
  }
  function build(){
    built=true;
    scene=new THREE.Scene();
    cam=new THREE.PerspectiveCamera(58,1,.1,2000);   // V1: the skyTale ground reaches the horizon
    KINDS={...makeKinds(THREE),...makeArsenalKinds(THREE)};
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
  /* d: the alphabet entry a letter slot shows */
  function setSlot(s,kind,d){
    if(s.mesh)s.mesh.visible=false;
    s.kind=kind;s.pop=0;s.knock=0;s.d=kind==='letter'?d:null;s.born=t;s.mesh=kind?slotMesh(s,kind):null;
    if(s.mesh){s.mesh.visible=true;s.mesh.scale.setScalar(1);s.mesh.rotation.set(0,0,0)}
    if(kind==='letter'){dress(THREE,s.mesh,d[0]);sparks('flash',laneX(s.lane),C.objY,Z(s.row.s))}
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
    for(const c of chasers.values())scene.remove(c);chasers.clear();chaser=null;
    const K=theme.track;trackOn=!!K;
    strips.forEach(m=>{m.visible=trackOn});
    if(K){stripMat.color.setHex(K.color);stripMat.opacity=K.opacity;markMat.color.setHex(K.mark);markMat.opacity=K.markOpacity;trackY=K.y;strips.forEach(m=>{m.position.y=K.y})}
    // V1: a lane may be a painted ribbon (a soft cloud trail) that flows with the rows; glow > 1 makes it shine under HDR bloom
    const tex=K&&K.tex?artTexture(THREE,K.tex):null;
    if(stripMat.map!==tex){stripMat.map=tex;stripMat.needsUpdate=true}
    if(K&&K.glow)stripMat.color.setRGB(...K.glow);
    strips.forEach(m=>{m.scale.x=K&&K.width?K.width/(C.laneW*.8):1});
  }

  /* ---------- view (camera preset) ---------- */
  function applyView(id){
    const views=theme.views||{};
    viewId=views[id]?id:views[C.view]?C.view:Object.keys(views)[0];V=views[viewId];
    speed=V.speed||C.speed;gap=(V.rowGap||C.rowGap)*(lesson?C.rowGapK:1);flow=V.from==='bottom'?-1:1;
    spawn=V.spawn||0;
    // the rider faces away from the camera or towards it; the face cap is on the −z side of the head
    pose.rotation.set(0,V.faces==='camera'?Math.PI:0,0);
    rider.scale.setScalar(V.scale||1);
    // the pursuer: where the view keeps one, the location's (W1) or else the view's placeholder
    for(const c of chasers.values())c.visible=false;
    chaser=null;
    if(V.chaser){
      const C2=O.chaser||V.chaser;
      chaser=chasers.get(C2.make);if(!chaser){chaser=C2.make(THREE);chasers.set(C2.make,chaser)}
      if(!chaser.parent)scene.add(chaser);chaser.visible=true;chaser.position.set(...(C2.at||V.chaser.at));chaser.userData.at=C2.at||V.chaser.at;
    }
    setupCam();
    if(backdrop){const c=V.cam;backdrop.setView(c.pos[1],trackY,C.laneW*(half+.5)+.6,Math.abs(c.pos[0])+c.follow*C.laneW*half)}
    // the row pool: enough rows to cover the path from the spawn line to the tail
    nRows=Math.ceil((spawnMax()+V.tail)/gap)+2;
    while(rows.length<nRows)newRow();
    rows.forEach((r,i)=>{if(i>=nRows){r.live=false;clearRow(r);r.slots.forEach(s=>{s.mark.visible=false})}});
    // the strips cover the path from the spawn line to the tail
    const len=spawnMax()+V.tail;
    strips.forEach(m=>{m.scale.y=len;m.position.z=Z((V.tail-spawnMax())/2)});
    if(stripMat.map)stripMat.map.repeat.set(1,len/theme.track.tile);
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
    const fov=Math.max(c.fov,2*Math.atan(Math.tan(needH)/a)*180/Math.PI)+kick()*5;   // F2: the dash widens the view a little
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
  /* F2: every 2nd row (counted as rows come to life) flies in empty, for a task; the others may hold a bonus star.
     S2.3: which row gets the letters and when, the voice decides (runner-letters.js) */
  function fillRow(r){
    r.task=false;
    if(tasks&&seq++%2===0){tasks.row(r);return}
    if(arsenal&&arsenal.fill(r))return;      // F3: a thing of the arsenal, alone in its row
    const k=rollRow();r.slots.forEach((s,i)=>setSlot(s,k.includes(i)?'star':null));
  }
  const clearRow=r=>{r.slots.forEach(s=>setSlot(s,null));if(r.task&&tasks)tasks.drop(r);r.task=false;r.item=null};
  /* F3: is the way to a right letter in lane l (index) of row r free, for a rider in lane me? No hazard ahead in that
     lane, and none nearer than r in a lane the rider has to cross */
  function clearPath(r,l,me){
    const lo=Math.min(l,me),hi=Math.max(l,me);
    for(let i=0;i<nRows;i++){
      const q=rows[i];if(q===r||!q.live||!q.item||q.s>=0)continue;
      for(let k=0;k<C.lanes;k++){
        const s=q.slots[k];if(!s.kind||s.pop||!HAZARDS.includes(s.kind))continue;
        if(k===l||(q.s>r.s&&k>lo&&k<hi))return false;
      }
    }
    return true;
  }
  /* F3: the lane index of the right letter on its way, or null */
  function goalLane(){
    const a=tasks&&tasks.armed,d=tasks&&tasks.target;if(!a||!d||a.result)return null;
    const k=a.slots.findIndex(s=>s.d&&s.d[0]===d[0]);return k<0?null:k;
  }
  // the first row starts a little ahead so the first second is calm; the rest follow every gap
  function placeRows(){
    seq=0;
    for(let i=0;i<nRows;i++){const r=rows[i];r.s=-gap*(2.5+i);r.live=false;clearRow(r)}
    for(let i=0;i<nRows;i++){const r=rows[i];r.live=r.s>=-spawn;if(r.live)fillRow(r)}
    // without tasks the first row always has a star in the middle lane: something to fly at from the first second
    if(!tasks){rows[0].slots.forEach((s,k)=>setSlot(s,k===(C.lanes-1)/2?'star':null));lastLane=(C.lanes-1)/2}
  }

  /* ---------- lanes ---------- */
  function move(dir){
    if(phase!=='fly')return false;
    const nl=Math.max(-half,Math.min(half,lane+dir));
    if(nl===lane)return false;          // already at the edge: nothing happens
    fromX=x;lane=nl;lp=0;moves++;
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
    sfx(k){try{
      if(k==='star'){ctx.tone(880,.09,'triangle',.07);ctx.tone(1320,.14,'triangle',.06,.06)}
      else if(k==='right'){[660,880,1175].forEach((f,i)=>ctx.tone(f,.12,'triangle',.08,i*.07))}
      else if(k==='oops'){ctx.tone(330,.14,'sine',.09);ctx.tone(247,.2,'sine',.08,.1)}
      // F3: the arsenal — a round cheerful boom, a soft bonk off the shield, a boing, a hiccup, bonuses
      else if(k==='boom'){ctx.tone(150,.22,'triangle',.13);ctx.tone(95,.3,'sine',.12,.04);ctx.tone(440,.1,'triangle',.05,.16)}
      else if(k==='bonk'){ctx.tone(520,.08,'triangle',.07);ctx.tone(780,.1,'triangle',.05,.05)}
      else if(k==='shroom'){[300,450,620,450].forEach((f,i)=>ctx.tone(f,.09,'sine',.07,i*.07))}
      else if(k==='hic'){ctx.tone(940,.06,'sine',.06);ctx.tone(700,.05,'sine',.04,.05)}
      else if(k==='apple'){[523,784,1047].forEach((f,i)=>ctx.tone(f,.1,'triangle',.07,i*.06))}
      else if(k==='feather'){[880,1109,1319,1760].forEach((f,i)=>ctx.tone(f,.12,'triangle',.06,i*.06))}
    }catch(_){}},
    feel(name){const e=face.set(name);if(e&&e.hop){hopT=0;hopH=e.hop}},
    sparks:k=>sparks(k,x,C.objY+.3,0),
    letterHit(s){if(tasks)tasks.hit(s,s.row)},
    // F3: a thing of the arsenal: a hazard bounces off aside (like a wrong letter), a bonus flies up
    item(s){
      if(!arsenal)return;
      if(arsenal.hit(s.kind)){s.knock=x>=laneX(s.lane)?-1:1;if(Math.abs(x-laneX(s.lane))<.3)s.knock=s.lane>0?1:-1}
      else sparks('star',laneX(s.lane),C.objY,Z(s.row.s));
    }};

  /* ---------- F2: sparks (a small pool of glowing bits) ---------- */
  const SPARK_N=48,sparkGeo=new THREE.OctahedronGeometry(.09,0),sparkPool=[];
  const SPARK={star:{n:10,color:[1.3,1.05,.4],v:4},right:{n:22,color:[1.35,1.15,.5],v:6},flash:{n:6,color:[1.2,1.2,1.1],v:2.2},oops:{n:8,color:[.75,.85,1.2],v:3}};
  function sparks(k,px,py,pz){
    if(!built)return;
    const S=SPARK[k];
    if(!sparkPool.length)for(let i=0;i<SPARK_N;i++){
      const m=new THREE.Mesh(sparkGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false,fog:false}));
      m.visible=false;m.raycast=()=>{};m.userData={life:0,v:new THREE.Vector3()};scene.add(m);sparkPool.push(m);
    }
    for(let i=0;i<S.n;i++){
      const m=sparkPool.find(o=>!o.visible)||sparkPool[i%SPARK_N];
      m.visible=true;m.material.color.setRGB(...S.color);m.position.set(px,py,pz);
      const a=rnd()*Math.PI*2,u=rnd()*2-1,w=Math.sqrt(1-u*u);
      m.userData.v.set(Math.cos(a)*w,Math.abs(u)*.8+.4,Math.sin(a)*w).multiplyScalar(S.v*(.5+rnd()*.5));m.userData.life=1;
    }
  }
  function updSparks(dt){
    for(const m of sparkPool){
      if(!m.visible)continue;
      const u=m.userData;u.life-=dt/.6;if(u.life<=0){m.visible=false;continue}
      u.v.y-=9*dt;m.position.addScaledVector(u.v,dt);m.position.z+=flow*speed*dt*.3;
      m.scale.setScalar(.5+u.life);m.material.opacity=Math.min(1,u.life*1.6);m.rotation.y+=dt*8;
    }
  }
  /* F2: the little dash after a right letter; the soft bounce after a wrong one */
  const kick=()=>boostT<C.boost?Math.sin(Math.PI*boostT/C.boost):0;
  function onRight(s){
    caught++;s.pop=.001;R.sfx('right');R.feel('joy');sparks('right',laneX(s.lane),C.objY,Z(s.row.s));boostT=0;
  }
  function onWrong(s){
    wrong++;s.pop=.001;s.knock=x>=laneX(s.lane)?-1:1;if(Math.abs(x-laneX(s.lane))<.3)s.knock=s.lane>0?1:-1;
    R.sfx('oops');R.feel('oops');sparks('oops',laneX(s.lane),C.objY,Z(s.row.s));recoilT=0;
  }
  /* F2b: coaching — a blinking arrow beside the rider towards the right letter and the matching on-screen button lit */
  let coachShown=0;const hintV=new THREE.Vector3();
  function coachUI(dir){
    if(dir!==coachShown){
      coachShown=dir;if(hintEl)hintEl.hidden=!dir;
      lBtn.classList.toggle('coach',dir<0);rBtn.classList.toggle('coach',dir>0);
    }
    if(!dir||!hintEl)return;
    rider.getWorldPosition(hintV);hintV.y+=.3;hintV.project(cam);
    const w=el.clientWidth||innerWidth,h=el.clientHeight||innerHeight;
    const px=(hintV.x+1)/2*w+dir*Math.max(90,w*.11),py=(1-hintV.y)/2*h;
    hintEl.style.transform=`translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%) scaleX(${dir})`;
  }
  function showAsk(){
    const d=phase==='fly'&&tasks&&tasks.armed&&tasks.target;
    // W1: a lesson may show its own picture (a word: the item's), else the letter's anchor picture
    const pic=d&&(lesson&&lesson.pic?lesson.pic(d):null);
    // L1: the letter only when the task's level allows it (js/runner-letters.js ask): '?' until the hint time, or an ear
    const a=d&&(tasks.ask?tasks.ask():{level:'show',shown:true}),txt=d?(a.shown?d[0]:ASK_MARK[a.level]||'?'):'',pp=d?pic??d[3]??'':'';
    askEl.hidden=!d;
    if(d&&(askL.textContent!==txt||askP&&askP.textContent!==pp)){askL.textContent=txt;askL.classList.toggle('ask',!a.shown);askEl.dataset.level=a.shown?'show':a.level;if(askP)askP.textContent=pp}
  }

  /* ---------- round ---------- */
  function start(opts,d){
    if(!built)build();
    done=d;T=opts.T;O=opts;lesson=opts.lesson||ctx.lesson||null;
    if(opts.ride&&opts.ride!=='broom')console.warn('runner: no ride',opts.ride,'yet: flying a broom');
    applyTheme(ctx.theme||opts.theme||'sky');if(O.dress)O.dress(hero);
    applyView(ctx.view||opts.view||C.view);setupScenery();closeup=null;
    t=0;stars=0;caught=0;wrong=0;boostT=recoilT=9;lane=0;x=0;fromX=0;lp=1;endT=0;dist=0;lastLane=1;bankZ=bankY=0;hopT=1;glanceA=-1;glanceT=rndIn(V.glance&&V.glance.every);
    // F2: letter tasks while the lesson is on (the flight writes letter stats meanwhile)
    tasks=null;if(arsenal)arsenal.end();arsenal=null;shakeT=9;restDue=false;
    if(lesson){
      const before=lesson.begin();      // F2b: flights before this one (0: the child's first flight)
      // the lesson's tasks keep their state from flight to flight (coach, hints); a new lesson (a word, W1) gets its own
      tasks=tasksOf.get(lesson);
      if(!tasks){tasks=createLetterTasks({setSlot,lanes:C.lanes,rnd,speed:()=>speed,say:ctx.say,voiceLeft:ctx.voiceLeft||(()=>0),clear:clearPath,
        ahead:()=>rows.filter(r=>r.live&&r.s<0).sort((a,b)=>b.s-a.s),lane:()=>lane,moves:()=>moves,t:()=>t,onRight,onWrong},lesson);tasksOf.set(lesson,tasks)}
      tasks.reset({first:before===0});
      const kit=opts.arsenal&&ARSENAL_KITS[opts.arsenal];
      if(opts.arsenal&&!kit)console.warn('runner: no arsenal kit',opts.arsenal);
      if(kit)arsenal=arsenalFor||(arsenalFor=createArsenal({THREE,scene,get cfg(){return C.arsenal},rnd,t:()=>t,tasks:()=>tasks.count,asked:()=>tasks.asked,goal:goalLane,lane:()=>Math.round(lane+(C.lanes-1)/2),lanes:C.lanes,
        setSlot,hero:()=>hero,cam:()=>cam,say:ctx.say,voiceLeft:ctx.voiceLeft||(()=>0),sfx:k=>R.sfx(k),feel:k=>R.feel(k),hop:h=>{hopT=0;hopH=h},
        shake:()=>{shakeT=0},empty:()=>{restDue=true},hud:heartsUI}));
      try{warm(THREE,lesson.glyphs?lesson.glyphs():lesson.open().map(d=>d[0]))}catch(e){console.warn('runner: letters',e)}
    }
    if(arsenal)arsenal.reset();
    heartsUI(arsenal?arsenal.hearts:0);
    placeRows();
    const ld=leadTime();if(ld<C.minLead)console.warn('runner: in view',viewId,'rows show up only',ld.toFixed(2),'s ahead');
    rider.position.set(0,1,0);headPivot.rotation.set(V.headTilt||0,0,0);
    face.setBase('neutral',true);
    nEl.textContent='0';overAt=null;askT.textContent=T.run_ask||'';showAsk();
    lBtn.setAttribute('aria-label',T.run_left);rBtn.setAttribute('aria-label',T.run_right);nextBtn.textContent=T.run_next;
    el.dataset.cam=viewId;          // the HUD may place things per view (index.html CSS)
    endEl.hidden=true;el.hidden=false;document.body.classList.add('flying');
    phase='fly';
    update(0);
  }
  const rndIn=r=>r?r[0]+rnd()*(r[1]-r[0]):1e9;
  let tasksOf=new WeakMap(),arsenalFor=null,moves=0;   // tasksOf: lesson → its tasks
  /* F3: the hearts on screen: full ones, then the lost ones pale; hidden without the arsenal */
  let heartsShown=-1;
  function heartsUI(n){
    if(!heartsEl)return;heartsEl.hidden=!arsenal;
    if(n===heartsShown)return;heartsShown=n;
    const max=C.arsenal.hearts;
    heartsEl.innerHTML=Array.from({length:max},(_,i)=>`<i class="${i<n?'on':'off'}">${i<n?'❤️':'🤍'}</i>`).join('');
    heartsEl.dataset.n=n;
  }
  /* why (F4a): 'word' — the word is complete; 'rest' (F3) — no hearts left; 'tired' — the soft ceiling (maxRound).
     The same result every time, softly, never "you lost" */
  let overAt=null,overWhy=null;
  /* the round ends `after` s from now (W1/F4a: a complete word ends it once the party is over) */
  function over(why,after=why==='word'?C.wordEnd:0){if(phase==='fly'&&overAt===null){overAt=t+after;overWhy=why}}
  function end(why='tired'){
    phase='end';endT=0;
    face.setBase('proud');
    if(lesson)lesson.end();
    if(arsenal)arsenal.end();
    endWhy=why;if(restEl){restEl.hidden=why!=='rest'&&why!=='tired';restEl.textContent=T.run_rest||''}
    askEl.hidden=true;
    // F2: letters caught, then stars
    if(tasks){endTxt.textContent=T.run_total(caught);endStars.textContent=T.run_stars(stars);endStars.hidden=false}
    else{endTxt.textContent=T.run_stars(stars);endStars.hidden=true}
    endEl.hidden=false;
    try{nextBtn.focus({preventScroll:true})}catch(_){}
    if(why==='rest'){ctx.say('rest',{},{replace:true});ctx.say('end',{n:caught})}   // F3: "What a flight! Let's rest!", then the letters
    // F4a: the host's own line when it has one (O.tired, e.g. the hut's "Ох, устала я, внучок!"), else the usual rest
    else if(why==='tired'){ctx.say(O.tired||'rest',{},{replace:true});ctx.say('end',{n:caught})}
    else if(why==='word')ctx.say('end',{n:caught});   // the word's party and the host's gift are still being said
    else ctx.say('end',{n:caught},{replace:true});   // F2b: letters only; stars are on screen
  }
  function finish(){
    if(!done)return;
    const d=done;done=null;d({stars,letters:caught});
  }
  function stop(){
    if(lesson&&phase!=='off')lesson.end();
    if(phase!=='off')ctx.hush();      // what still waits is stale; the phrase being said ends by itself
    phase='off';done=null;coachUI(0);if(arsenal)arsenal.end();
    el.hidden=true;endEl.hidden=true;document.body.classList.remove('flying');
  }

  function update(dt){
    if(phase==='off')return;
    const flying=phase==='fly';
    if(flying){
      t+=dt;
      // F4a: the round ends when it is done (a word, no hearts) or at the soft ceiling — never by a timer
      if(overAt!==null&&t>=overAt)end(overWhy);
      else if(t>=C.maxRound){t=C.maxRound;end('tired')}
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
    if(boostT<C.boost)boostT+=dt;
    if(recoilT<.5)recoilT+=dt;
    const recoil=recoilT<.5?Math.sin(Math.PI*recoilT/.5):0;   // F2: a soft bounce back after a wrong letter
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
      // F2: lanes change often now; a glance begun in the middle that would turn the face edge-on in an outer lane eases back
      const away=Math.abs(x)>.5&&glanceDir===Math.sign(x);
      glanceK+=((away?0:1)-glanceK)*Math.min(1,dt*10);gl*=glanceK;
    }
    pose.rotation.set(-f*recoil*.35,(f<0?Math.PI:0)+f*bankY+gl*.15,f*bankZ+recoil*.25*Math.sin(recoilT*30));
    headPivot.rotation.set(V.headTilt||0,gl*.85,0);
    broom.rotation.z=Math.sin(dist*.6)*.03;
    if(hero.update)hero.update(dt,{dist,vx,speed,flying,now:ctx.now?ctx.now():performance.now()/1000});
    if(hero.wornUpdate)hero.wornUpdate(dt,ctx.now?ctx.now():performance.now()/1000);   // W1: what is worn moves a little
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
        if(r.task&&tasks)tasks.passed(r);     // F2: the task row went by: the next task, or the same one again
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
          if(s.knock){                     // F2: a wrong letter is knocked aside, tumbling, and shrinks away
            const q=Math.min(1,s.pop/.55);if(q>=1){setSlot(s,null);continue}
            const kz=V.faces==='camera'?z+(-1.8-z)*Math.min(1,q*4):z;   // facing us it goes behind the rider, never over the "oops!" face
            m.position.set(laneX(s.lane)+s.knock*q*3.2,C.objY+Math.sin(q*Math.PI)*1.4,kz);m.scale.setScalar(1-q*.7);
            if(KINDS[s.kind].face)m.quaternion.copy(cam.quaternion);m.rotateZ(-s.knock*q*2.5);
            continue;
          }
          if(KINDS[s.kind].face){          // F2: a caught letter never spins (a wide glyph turned sideways would reach the face); it shrinks away
            const lz=V.faces==='camera'?z+(-1.8-z)*Math.min(1,p*4):z;
            m.position.set(laneX(s.lane)*(1-p)+x*p,C.objY+p*(V.faces==='camera'?2.6:1.6),lz);m.scale.setScalar(1-p*.6);m.quaternion.copy(cam.quaternion);
            continue;
          }
          m.position.set(laneX(s.lane)*(1-p)+x*p,C.objY+p*(V.faces==='camera'?2.4:1.6),pz);m.scale.setScalar(1+p*.6);m.rotation.y=spin*3;
        }else if(r.s>V.past){setSlot(s,null)}    // missed: gone once past, so it never fills the camera
        else{
          let sc=1;
          if(V.grow)sc=Math.min(sc,Math.max(0,(r.s+spawn)/V.grow));     // thrown by the chaser: grows out of it
          if(V.past>3)sc=Math.min(sc,Math.max(0,(V.past-r.s)/2));      // flies past the rider and fades before the camera
          if(s.kind==='letter'){
            sc*=Math.min(1,(t-s.born)/.25+.05);   // F2: letters flash up with the task
            if(r.s>0)sc=Math.min(sc,Math.max(0,1-r.s/1.2));   // past the rider they melt at once (big letters must not hide the face)
          }
          m.scale.setScalar(sc);m.visible=sc>.001;   // a zero-scale mesh would still catch rays
          m.position.set(laneX(s.lane),C.objY+Math.sin(t*3+s.lane)*.08,z);
          // a letter faces the camera (never spins, so it always reads) and only rocks a little
          if(KINDS[s.kind].face){m.quaternion.copy(cam.quaternion);m.rotateZ(Math.sin(t*2.2+s.lane*1.7)*.1)}
          else m.rotation.y=spin;
        }
      }
      if(r.s>V.tail){                // past the tail: goes to the far end, before the spawn line
        r.s=minS-gap;minS=r.s;r.live=false;clearRow(r);
        for(const s of r.slots)s.mark.visible=false;
      }
    }
    /* scenery drifts along z (towards the camera, or away when the rider flies at us) */
    const rush=1+kick()*1.6;                 // F2: the dash — the world rushes by, rows keep their pace
    const S=theme.scenery,sdz=ds*rush*S.speed*V.world,{near,far}=sceneryRange();
    for(let i=0;i<sceneryOn;i++){
      const o=scenery[i];o.position.z+=sdz;
      if(V.world>0&&o.position.z>near){S.place(o,rnd,far-rnd()*20);keepClear(o)}
      else if(V.world<0&&o.position.z<far-20){S.place(o,rnd,near-rnd()*10);keepClear(o)}
    }
    if(backdrop)backdrop.update(ds*rush*V.world);
    if(stripMat.map){const o=stripMat.map.offset;o.y=(o.y+flow*ds*rush/theme.track.tile)%1}
    updSparks(dt);
    if(chaser){const at=chaser.userData.at;chaser.position.y=at[1]+Math.sin(dist*.05)*.6;chaser.position.x=at[0]+Math.sin(dist*.031)*2;if(chaser.userData.update)chaser.userData.update(dt,dist/speed)}
    /* hud */
    if(arsenal)arsenal.update(dt,flying,ctx.now?ctx.now():performance.now()/1000);
    if(shakeT<C.arsenal.shake)shakeT+=dt;
    if(flying&&restDue){restDue=false;end('rest')}
    if(phase==='fly'){showAsk();if(tasks)tasks.tick()}
    coachUI(flying&&tasks?tasks.coachDir():0);
  }

  /* V1: bloom on the Nice and Super levels (gfx ≥ 1) for themes that ask for it; the scripts load on first use
     and until then the frame is drawn without it. On WebGL2 the composer draws into a multisampled target,
     so the picture keeps its antialiasing. */
  let bloomLoad=null,composers={},composer=null,bloomPass=null,renderPass=null,bloomOn=false,hdrOn=false;
  function loadBloom(){
    if(bloomLoad)return bloomLoad;
    const one=f=>new Promise((ok,no)=>{const sc=document.createElement('script');sc.src='vendor/three-examples/'+f+'.js?v=dev';sc.onload=ok;sc.onerror=()=>no(new Error(f));document.head.appendChild(sc)});
    return bloomLoad=BLOOM_FILES.reduce((p,f)=>p.then(()=>one(f)),Promise.resolve()).then(()=>true,e=>{console.warn('runner: no bloom,',e.message);return false});
  }
  function bloomFrame(c){
    if(!THREE.UnrealBloomPass){loadBloom();return false}
    // Super: a multisampled target keeps the antialiasing; Nice: a plain one (≈ 25% cheaper, edges a bit rougher).
    // HDR (WebGL2 with float colour buffers): the scene renders into half floats, so only what is brighter than
    // white (glowing lanes, gold, lightning: colours above 1) passes the threshold 1 — clouds and haze never glow.
    const ms=ctx.gfx>=2&&renderer.capabilities.isWebGL2&&!!THREE.WebGLMultisampleRenderTarget;
    const pr=renderer.getPixelRatio();renderer.getSize(size);
    let C2=composers[ms];
    if(!C2){
      const gl=renderer.getContext(),hdr=renderer.capabilities.isWebGL2&&!!gl.getExtension('EXT_color_buffer_float');
      const P={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,format:THREE.RGBAFormat,type:hdr?THREE.HalfFloatType:THREE.UnsignedByteType};
      const rt=ms?new THREE.WebGLMultisampleRenderTarget(size.x*pr,size.y*pr,P):new THREE.WebGLRenderTarget(size.x*pr,size.y*pr,P);
      if(ms)rt.samples=4;
      hdrOn=hdr;
      const cp=new THREE.EffectComposer(renderer,rt),rp=new THREE.RenderPass(scene,c),bp=new THREE.UnrealBloomPass(new THREE.Vector2(size.x,size.y),1,0,1);
      cp.addPass(rp);cp.addPass(bp);
      C2=composers[ms]={cp,rp,bp,key:''};
    }
    composer=C2.cp;renderPass=C2.rp;bloomPass=C2.bp;
    const key=size.x+'x'+size.y+'@'+pr;
    if(key!==C2.key){C2.key=key;composer.setPixelRatio(pr);composer.setSize(size.x,size.y)}
    const B=theme.bloom;bloomPass.strength=B.strength;bloomPass.radius=B.radius;bloomPass.threshold=hdrOn?B.hdrThreshold||1:B.threshold;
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
      camC.position.set(p.x+13.5,p.y+18,p.z+51);camC.lookAt(p.x,p.y+10.5,p.z);
    }
    camC.updateMatrixWorld();
    return camC;
  }
  function render(){
    setupCam();
    // F3: a short shake after a pot: the camera only moves a little, nothing flashes
    if(shakeT<C.arsenal.shake){const k=1-shakeT/C.arsenal.shake,a=.22*k*k;cam.position.x+=Math.sin(shakeT*61)*a;cam.position.y+=Math.cos(shakeT*47)*a*.7;cam.updateMatrixWorld()}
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
  /* V1: contrast on the rendered frame (WCAG ratio of relative luminances). The frame is drawn and read back at
     once, before the browser clears it. */
  function frame(){
    render();
    const gl=renderer.getContext(),W=gl.drawingBufferWidth,H=gl.drawingBufferHeight,d=new Uint8Array(W*H*4);
    gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,d);
    const lin=c=>(c/=255)<=.04045?c/12.92:((c+.055)/1.055)**2.4;
    const L=(x,y)=>{x=Math.max(0,Math.min(W-1,Math.round(x)));y=Math.max(0,Math.min(H-1,Math.round(y)));const i=(y*W+x)*4;return .2126*lin(d[i])+.7152*lin(d[i+1])+.0722*lin(d[i+2])};
    const px=(x,y,z)=>{_p.set(x,y,z).project(cam);return {x:(_p.x+1)/2*W,y:(_p.y+1)/2*H,on:Math.abs(_p.x)<1&&Math.abs(_p.y)<1&&_p.z<1}};
    return {W,H,L,px};
  }
  const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  const avg=(F,p,r)=>{let s=0,n=0;for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){s+=F.L(p.x+i,p.y+j);n++}return s/n};
  const med=a=>{const b=[...a].sort((x,y)=>x-y);return b[b.length>>1]};
  /* each lane ribbon against the ground beside the track, at a few depths ahead of the rider:
     returns the worst lane's median ratio, and every sample */
  function laneContrast(){
    // only the ribbons and what lies around them: the rider and the row objects are hidden for the shot
    const hide=[rider,...sparkPool.filter(m=>m.visible)];rows.forEach(r=>r.slots.forEach(s=>{if(s.mesh&&s.mesh.visible)hide.push(s.mesh)}));
    hide.forEach(o=>{o.visible=false});
    scene.updateMatrixWorld();setupCam();
    const F=frame(),out=[],side=C.laneW*(half+.5)+3;
    hide.forEach(o=>{o.visible=true});
    for(let l=-half;l<=half;l++){
      const rs=[];
      for(const s of [-10,-15,-20]){
        const z=Z(s),c=F.px(laneX(l),trackY,z),a=F.px(-side,trackY,z),b=F.px(side,trackY,z);
        if(!c.on)continue;
        const bg=[a,b].filter(p=>p.on).map(p=>avg(F,p,2));if(!bg.length)continue;
        rs.push(+ratio(avg(F,c,2),bg.reduce((x,y)=>x+y)/bg.length).toFixed(2));
      }
      out.push({lane:l,ratios:rs,med:rs.length?med(rs):0});
    }
    return {min:Math.min(...out.map(o=>o.med)),lanes:out};
  }
  /* a star (F2: or a letter) in the middle lane on its way from where rows appear to the rider (the rider is
     hidden, so only the background is behind it): the darkest and the brightest pixel inside it (its outline,
     its body) against the ring of background around it. Returns the worst ratio and every sample with the
     object's radius in pixels. */
  function objContrast(kind,n=8,ch){
    scene.updateMatrixWorld();setupCam();
    const r=rows[0],keep=r.s,slot=r.slots[(C.lanes-1)/2],kx=rider.visible;rider.visible=false;
    const was=r.slots.map(s=>({k:s.kind,d:s.d})),sp=sparkPool.map(m=>m.visible);
    r.slots.forEach(s=>setSlot(s,null));
    setSlot(slot,kind,kind==='letter'?[ch||(lesson&&lesson.open()[0]||['М'])[0]]:null);
    sparkPool.forEach(m=>{m.visible=false});
    const half=kind==='letter'?GLYPH.height/2:.72;
    const from=-spawn+(V.grow||0),to=-4,out=[];
    for(let i=0;i<n;i++){
      r.s=from+(to-from)*i/(n-1);
      const z=Z(r.s),m=slot.mesh;
      m.scale.setScalar(1);m.position.set(laneX(slot.lane),C.objY,z);m.rotation.set(0,0,0);
      if(KINDS[kind].face)m.quaternion.copy(cam.quaternion);
      scene.updateMatrixWorld();
      const F=frame(),c=F.px(laneX(slot.lane),C.objY,z),e=F.px(laneX(slot.lane),C.objY+half,z),rad=Math.max(1,Math.hypot(e.x-c.x,e.y-c.y));
      if(!c.on)continue;
      // it reads if its dark outline or its light (gold) body stands out: the better of the two against the background;
      // the outline sits outside the body (the star's is 1.2× its size), so sample just past the radius too
      let lo=1,hi=0;for(let a=0;a<24;a++)for(const f of [0,.3,.6,.85,1.05]){const v=F.L(c.x+Math.cos(a/24*6.283)*rad*f,c.y+Math.sin(a/24*6.283)*rad*f);lo=Math.min(lo,v);hi=Math.max(hi,v)}
      const ring=[];for(let a=0;a<24;a++)ring.push(F.L(c.x+Math.cos(a/24*6.283)*rad*1.9,c.y+Math.sin(a/24*6.283)*rad*1.9));
      const bg=med(ring);
      out.push({s:+r.s.toFixed(1),px:+rad.toFixed(1),ratio:+Math.max(ratio(lo,bg),ratio(hi,bg)).toFixed(2)});
    }
    r.s=keep;r.slots.forEach((s,i)=>{setSlot(s,null);s.kind=was[i].k;s.d=was[i].d;if(s.kind){s.mesh=slotMesh(s,s.kind);s.mesh.visible=true;s.mesh.scale.setScalar(1);if(s.d)dress(THREE,s.mesh,s.d[0])}});
    sparkPool.forEach((m,i)=>{m.visible=sp[i]});rider.visible=kx;update(0);
    return {min:out.length?Math.min(...out.map(o=>o.ratio)):0,samples:out};
  }
  const starContrast=n=>objContrast('star',n),letterContrast=(n,ch)=>objContrast('letter',n,ch);
  function rowStats(n){
    const keep=lastLane;let st=0,two=0,empty=0;
    for(let i=0;i<n;i++){const k=rollRow().length;st+=k;if(k===2)two++;if(!k)empty++}
    lastLane=keep;
    return {perRow:st/n,two:two/n,empty:empty/n};
  }

  const objects=()=>{
    const out=[];
    for(let i=0;i<nRows;i++){const r=rows[i];for(const s of r.slots)if(s.kind&&!s.pop)out.push({kind:s.kind,lane:s.lane,s:+r.s.toFixed(2),z:+Z(r.s).toFixed(2),
      ...(s.d?{ch:s.d[0],ok:!!(tasks&&tasks.armed===r&&tasks.target&&tasks.target[0]===s.d[0])}:{})})}
    return out.sort((a,b)=>b.s-a.s);
  };

  return {
    start,stop,update,render,move,
    // F2: seconds since the current letter task first showed (the progress time while flying)
    get taskSec(){return tasks?tasks.taskSec():0},
    get head(){return head},get headPivot(){return headPivot},get face(){return face},
    get hero(){return hero},get phase(){return phase},get el(){return el},get top(){return $('runTop')},over,
    // test / debug hook (window.__g.runner)
    hook:{
      get active(){return phase==='fly'},get phase(){return phase},get lane(){return lane},get x(){return x},
      get t(){return t},get stars(){return stars},get objects(){return objects()},get endWhy(){return endWhy},over,
      get view(){return viewId},get speed(){return speed},get spawn(){return spawn},get emotion(){return face&&face.emotion},
      get views(){return RUNNER_THEMES.sky.views},
      lead:leadTime,cfg:C,tick:dt=>update(dt),move,faceVisible,riderBox,cloudHits,rowStats,
      // V1
      get theme(){return themeId},occlusion,
      get bloom(){return {wanted:bloomWanted,on:bloomOn,loaded:!!THREE.UnrealBloomPass,hdr:hdrOn}},laneContrast,starContrast,
      // F2
      letterContrast,get letters(){return caught},get wrong(){return wrong},task:()=>tasks?tasks.info():null,taskCfg:TASK_CFG,
      coachUI:()=>({dir:coachShown,arrow:!!hintEl&&!hintEl.hidden&&getComputedStyle(hintEl).display!=='none',l:lBtn.classList.contains('coach'),r:rBtn.classList.contains('coach')}),get boost(){return kick()},
      layers:()=>backdrop?Object.fromEntries(backdrop.items.map(it=>[it.l.name,artSource()[it.l.name]])):null,
      art:artSource,
      closeup:k=>{closeup=k||null},
      get chaser(){return chaser},get hero(){return hero},
      // F3: the arsenal. put(kind, lane index, seconds ahead) puts a thing on the nearest free row that far (tests, shots)
      arsenal:()=>arsenal?{...arsenal.info(),endWhy,shake:shakeT<C.arsenal.shake}:null,
      get hearts(){return arsenal?arsenal.hearts:null},set hearts(v){if(arsenal)arsenal.hearts=v},
      cast:k=>arsenal&&arsenal.cast(k),
      put:(kind,l,sec)=>{
        if(!arsenal)return null;
        const want=sec*speed,free=rows.filter(r=>r.live&&r.s<-2&&!r.item&&r!==(tasks&&tasks.armed)&&!r.slots.some(s=>s.kind==='letter')).sort((a,b)=>Math.abs(-a.s-want)-Math.abs(-b.s-want));
        if(!free.length)return null;
        arsenal.put(free[0],kind,l);return +free[0].s.toFixed(2);
      },
    },
  };
}
