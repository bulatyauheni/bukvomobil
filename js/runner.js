// F1: the runner — a three-lane forward flight, used by the 'broom' station mode.
// The player flies forward at a constant speed and only changes lanes (← → / A D, one press = one lane).
// Rows of objects come out of the fog; flying through an object's lane collects it.
// The look (background, fog, light, scenery) comes from a theme in js/runner-themes.js:
// the engine knows nothing about skies, roads or seas.
//
// It is a station mode: {start(opts, done), stop(), update(dt), render()} — see js/stations.js.
// While it runs, the island is paused and this module draws its own scene with the shared renderer.
//
// ctx: THREE, renderer, say(text), tone(f,d,type,v,when) (may be a no-op), getters: gfx (0..2).
// opts.T (from stations) gives the texts: run_total(n), run_say(n), run_next, run_left, run_right.

import {RUNNER_THEMES} from './runner-themes.js?v=dev';

/* Every gameplay number in one place. Distances are metres along the flight (forward = −z). */
export const RUNNER_CFG={
  speed:16,          // m/s, constant for the whole round
  rowGap:13,         // metres between rows (0.8 s at speed)
  spawnAhead:76,     // a row is (re)spawned this far ahead of the rider; beyond fog.far from the camera, so it fades in
  // A row counts as visible once the fog hides less than VIS of it; from there to the rider takes
  // leadTime() = (fog.near + VIS·(fog.far − fog.near) − cam.back) / speed seconds. Must stay ≥ minLead.
  minLead:3,
  round:60,          // seconds of flight
  lanes:3,laneW:3,   // lane count and width, m
  laneTime:.2,       // seconds for one lane change
  hitHalf:.55,       // an object is collected when the rider is within hitHalf·laneW of its lane centre
  objY:1.25,         // object height (the rider's chest)
  emptyRow:.2,       // share of rows with nothing in them
  endAuto:8,         // the result screen goes back to the island by itself after this many seconds
  cam:{back:8,up:5.4,lookAhead:18,lookY:0,fov:58,follow:.4},   // follow: share of the rider's sideways move the camera repeats
};
const VIS=.9;

/* Object kinds a row slot can hold. F2 adds letters, F3 hazards. make() is called once per slot. */
function makeKinds(THREE){
  // a five-pointed star, extruded, shared by every star
  const sh=new THREE.Shape();
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?.3:.72;const x=Math.sin(a)*r,y=Math.cos(a)*r;i?sh.lineTo(x,y):sh.moveTo(x,y)}
  const starGeo=new THREE.ExtrudeGeometry(sh,{depth:.16,bevelEnabled:true,bevelThickness:.05,bevelSize:.05,bevelSegments:1});
  starGeo.center();
  const starMat=new THREE.MeshLambertMaterial({color:0xffcc2a,emissive:0x8a5a00});
  return {
    star:{
      make:()=>new THREE.Mesh(starGeo,starMat),
      spin:2.4,
      onHit:R=>{R.stars++;R.sfx('star')},
    },
  };
}

export function createRunner(ctx){
  const {THREE,renderer}=ctx,C=RUNNER_CFG;
  const rnd=Math.random;
  const $=id=>document.getElementById(id);
  const el=$('runner'),nEl=$('runN'),barEl=$('runBar'),endEl=$('runEnd'),endTxt=$('runEndTxt'),nextBtn=$('runNext'),lBtn=$('runL'),rBtn=$('runR');

  let built=false,lastLane=1,strips=[],stripGeo,stripMat,markGeo,markMat,trackY=0,scene,cam,theme,themeId,rider,headPivot,head,broom,KINDS;
  let rows=[],scenery=[],sceneryOn=0;
  // state
  let phase='off',       // off | fly | end
    done=null,T=null,t=0,stars=0,lane=0,x=0,fromX=0,lp=1,endT=0,dist=0;
  const size=new THREE.Vector2();

  /* ---------- building (once) ---------- */
  function buildRider(){
    const g=new THREE.Group(),up=new THREE.Vector3(0,1,0);
    const M={};const mat=c=>M[c]||(M[c]=new THREE.MeshLambertMaterial({color:c}));
    const mesh=(geo,c,x,y,z,p)=>{const m=new THREE.Mesh(geo,mat(c));m.position.set(x,y,z);(p||g).add(m);return m};
    const limb=(a,b,r,c,p)=>{const d=new THREE.Vector3().subVectors(b,a),m=mesh(new THREE.CylinderGeometry(r,r,d.length(),8),c,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,p);m.quaternion.setFromUnitVectors(up,d.normalize());return m};
    const ball=(r,c,x,y,z,p)=>mesh(new THREE.SphereGeometry(r,12,9),c,x,y,z,p);
    const V=(x,y,z)=>new THREE.Vector3(x,y,z);
    const SKIN=0xf2c29b,JACK=0xe8483a,PANTS=0x2f5fa8,BOOT=0x6b4226,HAT=0xf5b82e,STICK=0x8a5a2b,STRAW=0xc99a3e;
    /* the broom: a stick along z (nose at −z), a straw brush at the back */
    broom=new THREE.Group();g.add(broom);
    limb(V(0,0,-1.7),V(0,0,1.3),.07,STICK,broom);
    const brush=mesh(new THREE.ConeGeometry(.42,1.2,16,1,true),STRAW,0,0,1.85,broom);brush.rotation.x=-Math.PI/2;brush.material.side=THREE.DoubleSide;
    limb(V(0,0,1.22),V(0,0,1.36),.16,0xa3342a,broom);                          // binding
    /* the kid, sitting astride, leaning forward */
    const hip=V(0,.18,.15),neck=V(0,1.02,-.12);
    mesh(new THREE.CylinderGeometry(.26,.3,.8,10),JACK,0,.6,0).rotation.x=-.22;   // body
    for(const s of [-1,1]){
      const knee=V(s*.3,.12,-.42),foot=V(s*.3,-.42,-.28);
      limb(V(s*.14,hip.y,hip.z),knee,.11,PANTS);limb(knee,foot,.09,PANTS);
      mesh(new THREE.BoxGeometry(.2,.16,.32),BOOT,foot.x,foot.y-.04,foot.z-.06);
      const sh=V(s*.3,.92,-.1),el=V(s*.32,.55,-.45),hand=V(s*.1,.06,-.85);
      limb(sh,el,.085,JACK);limb(el,hand,.075,JACK);ball(.09,SKIN,hand.x,hand.y,hand.z);
    }
    /* the head sits on its own pivot at the neck: F6 turns it (back or sideways) to show the face to the camera */
    headPivot=new THREE.Group();headPivot.position.copy(neck);g.add(headPivot);
    head=ball(.34,SKIN,0,.32,0,headPivot);head.name='head';
    head.geometry=new THREE.SphereGeometry(.34,24,16);                        // smooth: F6 maps a video on it
    for(const s of [-1,1]){ball(.045,0x2a2a2a,s*.12,.38,-.31,headPivot);ball(.06,0xf29a9a,s*.2,.26,-.27,headPivot).scale.z=.4}
    const hat=mesh(new THREE.SphereGeometry(.37,16,8,0,Math.PI*2,0,Math.PI/2),HAT,0,.36,0,headPivot);hat.scale.y=.85;
    mesh(new THREE.TorusGeometry(.35,.06,6,18),0xe8483a,0,.37,0,headPivot).rotation.x=Math.PI/2;
    ball(.11,0xffffff,0,.72,.02,headPivot);
    g.traverse(o=>{o.castShadow=o.receiveShadow=false});
    return g;
  }
  function build(){
    built=true;
    scene=new THREE.Scene();
    cam=new THREE.PerspectiveCamera(C.cam.fov,1,.1,400);
    cam.position.set(0,C.cam.up,C.cam.back);cam.lookAt(0,C.cam.lookY,-C.cam.lookAhead);
    KINDS=makeKinds(THREE);
    // the track (lane strips and row marks); colours and height come from the theme
    const tm=o=>new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,...o});
    stripGeo=new THREE.PlaneGeometry(C.laneW*.8,C.spawnAhead+C.cam.back);stripMat=tm({});
    markGeo=new THREE.CircleGeometry(.35,12);markMat=tm({});
    rider=buildRider();scene.add(rider);
    // the row pool: rows every rowGap from behind the camera to at least spawnAhead in front
    const n=Math.ceil((C.spawnAhead+C.cam.back+3)/C.rowGap)+1;
    for(let i=0;i<n;i++){
      const r={z:0,slots:[]};
      for(let k=0;k<C.lanes;k++){
        const s={lane:k-(C.lanes-1)/2,kind:null,mesh:null,meshes:{},pop:0};
        s.mesh=slotMesh(s,'star');s.mesh.visible=false;s.kind=null;   // warm up the F1 kind
        s.mark=new THREE.Mesh(markGeo,markMat);s.mark.rotation.x=-Math.PI/2;scene.add(s.mark);
        r.slots.push(s);
      }
      rows.push(r);
    }
    for(let k=0;k<C.lanes;k++){const m=new THREE.Mesh(stripGeo,stripMat);m.rotation.x=-Math.PI/2;m.position.set((k-(C.lanes-1)/2)*C.laneW,0,-(C.spawnAhead-C.cam.back)/2);strips.push(m);scene.add(m)}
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
    if(themeId===id)return;
    themeId=id;theme=RUNNER_THEMES[id];
    const c=document.createElement('canvas');c.width=2;c.height=256;const x=c.getContext('2d');
    const gr=x.createLinearGradient(0,0,0,256);gr.addColorStop(0,theme.bgTop);gr.addColorStop(.75,theme.bgBottom);gr.addColorStop(1,theme.bgBottom);
    x.fillStyle=gr;x.fillRect(0,0,2,256);
    if(bgTex)bgTex.dispose();bgTex=new THREE.CanvasTexture(c);scene.background=bgTex;
    scene.fog=new THREE.Fog(theme.fog.color,theme.fog.near,theme.fog.far);
    const L=theme.light;
    if(hemi)scene.remove(hemi,sun);
    hemi=new THREE.HemisphereLight(L.sky,L.ground,L.hemi);sun=new THREE.DirectionalLight(L.sun,L.sunI);sun.position.set(...L.sunPos);
    scene.add(hemi,sun);
    for(const o of scenery)scene.remove(o);scenery=[];
    const K=theme.track;
    strips.forEach(m=>{m.visible=!!K});
    if(K){stripMat.color.setHex(K.color);stripMat.opacity=K.opacity;markMat.color.setHex(K.mark);markMat.opacity=K.markOpacity;trackY=K.y;strips.forEach(m=>{m.position.y=K.y})}
    for(const r of rows)for(const s of r.slots)s.mark.visible=!!K;
  }
  function setupScenery(){
    const S=theme.scenery,want=S.count[Math.max(0,Math.min(2,ctx.gfx|0))];
    while(scenery.length<want){const o=S.make(THREE,rnd);scene.add(o);scenery.push(o)}
    sceneryOn=want;
    // spread evenly from behind the camera to past the spawn line
    const far=C.spawnAhead+30,near=C.cam.back+10;
    scenery.forEach((o,i)=>{o.visible=i<want;if(o.visible)S.place(o,rnd,near-(far+near)*(i+rnd())/want)});
  }

  /* ---------- rows ---------- */
  /* F1 rows hold stars only: none, one (near the previous one, so the stars make a line, not a zigzag),
     or two (every lane but one). */
  function fillRow(r){
    const n=rnd()<C.emptyRow?0:rnd()<.35?2:1;
    let pick=-1,skip=-1;
    if(n===1){pick=Math.max(0,Math.min(C.lanes-1,lastLane+(rnd()<.5?0:rnd()<.5?-1:1)));lastLane=pick}
    if(n===2)skip=Math.floor(rnd()*C.lanes);
    r.slots.forEach((s,k)=>setSlot(s,(n===1&&k===pick)||(n===2&&k!==skip)?'star':null));
  }
  const clearRow=r=>r.slots.forEach(s=>setSlot(s,null));
  // the first row starts a little ahead so the first second is calm; the rest follow every rowGap
  function placeRows(){
    rows.forEach((r,i)=>{r.z=-C.rowGap*(2.5+i);fillRow(r)});
  }

  /* ---------- lanes ---------- */
  const half=(C.lanes-1)/2,laneX=l=>l*C.laneW;
  function move(dir){
    if(phase!=='fly')return false;
    const nl=Math.max(-half,Math.min(half,lane+dir));
    if(nl===lane)return false;          // already at the edge: nothing happens
    fromX=x;lane=nl;lp=0;
    return true;
  }
  const ease=p=>p*p*(3-2*p);

  /* ---------- input ---------- */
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

  /* ---------- sound ---------- */
  const R={get stars(){return stars},set stars(v){stars=v},
    sfx(k){try{if(k==='star'){ctx.tone(880,.09,'triangle',.07);ctx.tone(1320,.14,'triangle',.06,.06)}}catch(_){}}};

  /* ---------- round ---------- */
  function start(opts,d){
    if(!built)build();
    done=d;T=opts.T;
    applyTheme(opts.theme||'sky');setupScenery();
    t=0;stars=0;lane=0;x=0;fromX=0;lp=1;endT=0;dist=0;lastLane=1;
    placeRows();
    rider.position.set(0,1,0);rider.rotation.set(0,0,0);headPivot.rotation.set(0,0,0);
    nEl.textContent='0';barEl.style.width='100%';
    lBtn.setAttribute('aria-label',T.run_left);rBtn.setAttribute('aria-label',T.run_right);nextBtn.textContent=T.run_next;
    endEl.hidden=true;el.hidden=false;document.body.classList.add('flying');
    phase='fly';
  }
  function end(){
    phase='end';endT=0;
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
    const v=flying?C.speed:C.speed*.25,dz=v*dt;dist+=dz;
    /* rider: lane change and a bit of life */
    const px=x;
    if(lp<1){lp=Math.min(1,lp+dt/C.laneTime);x=fromX+(laneX(lane)-fromX)*ease(lp)}else x=laneX(lane);
    const vx=dt>0?(x-px)/dt:0;
    rider.position.x=x;rider.position.y=1+Math.sin(dist*.35)*.1;
    const clamp=(v,m)=>Math.max(-m,Math.min(m,v));
    rider.rotation.z+=(clamp(-vx*.02,.3)-rider.rotation.z)*Math.min(1,dt*14);     // bank into the turn
    rider.rotation.y+=(clamp(-vx*.008,.14)-rider.rotation.y)*Math.min(1,dt*14);
    broom.rotation.z=Math.sin(dist*.6)*.03;
    /* rows */
    const spin=t*KINDS.star.spin;
    let minZ=0;for(const r of rows)if(r.z<minZ)minZ=r.z;minZ+=dz;     // where the farthest row will be after this step
    for(const r of rows){
      const z0=r.z;r.z+=dz;
      if(flying&&z0<0&&r.z>=0){          // the row passes the rider: collect what is in the rider's lane
        for(const s of r.slots){
          if(s.kind&&!s.pop&&Math.abs(x-laneX(s.lane))<C.hitHalf*C.laneW){KINDS[s.kind].onHit(R,s);s.pop=.001;nEl.textContent=stars}
        }
      }
      for(const s of r.slots){
        s.mark.position.set(laneX(s.lane),trackY+.01,r.z);
        if(!s.mesh)continue;
        const m=s.mesh;
        if(s.pop){                         // collected: fly up, grow, then vanish
          s.pop+=dt;const p=s.pop/.3;
          if(p>=1){setSlot(s,null);continue}
          m.position.set(laneX(s.lane)*(1-p)+x*p,C.objY+p*1.6,r.z);m.scale.setScalar(1+p*.6);m.rotation.y=spin*3;
        }else if(r.z>1.5){setSlot(s,null)}    // missed: gone once past the rider, so it never fills the camera
        else{m.position.set(laneX(s.lane),C.objY+Math.sin(t*3+s.lane)*.08,r.z);m.rotation.y=spin}
      }
      if(r.z>C.cam.back+3){                // behind the camera: goes to the far end (≥ spawnAhead, inside the fog)
        r.z=minZ-C.rowGap;minZ=r.z;
        if(flying)fillRow(r);else clearRow(r);
      }
    }
    /* scenery */
    const S=theme.scenery,sdz=dz*S.speed,far2=C.spawnAhead+30;
    for(let i=0;i<sceneryOn;i++){const o=scenery[i];o.position.z+=sdz;if(o.position.z>C.cam.back+12)S.place(o,rnd,-far2-rnd()*20)}
    /* hud */
    barEl.style.width=(100*(1-t/C.round)).toFixed(1)+'%';
  }

  function render(){
    renderer.getSize(size);
    const cx=x*C.cam.follow;cam.position.x=cx;cam.lookAt(cx,C.cam.lookY,-C.cam.lookAhead);
    const a=size.x/Math.max(1,size.y);
    // all three lanes must fit across: widen the vertical fov on narrow (portrait) screens
    const needH=Math.atan((C.laneW*(half+.5)*(1+C.cam.follow)+.8)/C.cam.back);   // the far edge lane, with the camera shifted to the other side
    const fov=Math.max(C.cam.fov,2*Math.atan(Math.tan(needH)/a)*180/Math.PI);
    if(cam.aspect!==a||cam.fov!==fov){cam.aspect=a;cam.fov=fov;cam.updateProjectionMatrix()}
    renderer.render(scene,cam);
  }

  const leadTime=()=>{
    const f=(theme||RUNNER_THEMES.sky).fog,vis=Math.min(C.spawnAhead,f.near+VIS*(f.far-f.near)-C.cam.back);
    return vis/C.speed;
  };
  if(leadTime()<C.minLead)console.warn('runner: rows show up only',leadTime().toFixed(2),'s ahead');

  const objects=()=>{
    const out=[];
    for(const r of rows)for(const s of r.slots)if(s.kind&&!s.pop)out.push({kind:s.kind,lane:s.lane,z:+r.z.toFixed(2)});
    return out.sort((a,b)=>b.z-a.z);
  };

  return {
    start,stop,update,render,move,
    get head(){return head},get headPivot(){return headPivot},
    // test / debug hook (window.__g.runner)
    hook:{
      get active(){return phase==='fly'},get phase(){return phase},get lane(){return lane},get x(){return x},
      get t(){return t},get stars(){return stars},get objects(){return objects()},
      lead:leadTime,cfg:C,tick:dt=>update(dt),move,
    },
  };
}
