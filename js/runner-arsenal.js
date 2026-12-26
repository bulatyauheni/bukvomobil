// F3: Baba Yaga's arsenal — things that fly at the rider between the letter rows.
//   pot      (thrown by Yaga) a hazard: −1 heart, a cheerful "Boom!", a short camera shake (no flash)
//   shroom   (thrown by Yaga) a funny spell for RUNNER_CFG.arsenal.shroomFor s: spots, hiccups or a big head (one at random).
//            Spots (F3b): the hat turns into a fly agaric's cap — red with white dots; the face and head stay clean.
//            It never touches the lanes, the keys, the speed or the letters.
//   apple    the apple of youth: +1 heart (at most RUNNER_CFG.arsenal.hearts)
//   feather  the firebird's feather: a shield for RUNNER_CFG.arsenal.shield s — pots bounce off, shrooms do nothing
// The rider starts with 3 hearts; a wrong letter never takes one. At 0 hearts the round ends softly
// ("What a flight! Let's rest!") with the usual result.
//
// Where things go (runner.js asks fill(r) for every fresh row that is not kept for a task):
//   - none until more than `from` tasks were asked (F3b: 0 — never before the first task), then a hazard at most once every `every` showings, a bonus at most once
//     every `bonusEvery` showings (an apple only when a heart is missing, else a feather now and then). F4a: showings, not tasks — a task
//     shown again (a missed row, a wrong letter) counts too, so a child who does not move still meets things; and both ranges ramp with time;
//   - a row with a thing never gets letters (runner-letters.js skips rows with r.item);
//   - never in the lane of the right letter now on its way; and the letters of a new task are placed so that no hazard
//     ahead stands in the right letter's lane, nor (nearer than the letters) in a lane between the rider and it
//     (runner.js: clearPath, used by runner-letters.js dress()).
// So the way to the right letter is always free.
//
// The models are three.js primitives in the skyTale look (toon light, dark outline), made here: no files.
//
// makeArsenalKinds(THREE) → row slot kinds for runner.js (make, spin, hazard, onHit)
// createArsenal(eng): eng = {THREE, scene, cfg, rnd, t(), tasks() (tasks so far), goal() (lane index of the right letter
//   on its way, or null), lanes, hero() ({group, head, headPivot, hat}), say(id, params, opts), voiceLeft(), sfx(k), feel(k),
//   hop(h), shake(), empty() (no hearts left), hud(hearts)}

import {toonMat,addOutlines} from './runner-toon.js?v=dev';

export const HAZARDS=['pot','shroom'],BONUSES=['apple','feather'];
// W1: arsenal kits a location may name (js/locations/<id>.js, flight.arsenal). One so far: the hut's.
export const ARSENAL_KITS={yaga:{hazards:HAZARDS,bonuses:BONUSES}};
const SPELLS=['spots','hiccup','bighead'];

export function makeArsenalKinds(THREE){
  const T=(c,o)=>toonMat(THREE,c,o);
  const mesh=(geo,mat,x=0,y=0,z=0,p)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);if(p)p.add(m);return m};
  const done=g=>{addOutlines(g,{t:.035,color:0x2a1d1a});g.traverse(o=>{o.castShadow=o.receiveShadow=false});return g};
  /* a round iron pot with a rim, a handle, little legs and green bubbling brew */
  function pot(){
    const g=new THREE.Group();
    const body=mesh(new THREE.SphereGeometry(.55,18,12,0,Math.PI*2,Math.PI*.28,Math.PI*.72),T(0x3d4250),0,0,0,g);body.scale.y=.85;
    body.material.side=THREE.DoubleSide;
    mesh(new THREE.TorusGeometry(.47,.07,8,22),T(0x2b2f39),0,.4,0,g).rotation.x=Math.PI/2;
    mesh(new THREE.CircleGeometry(.45,20),T(0x7fd54a,{emissive:0x2f7a12,emissiveIntensity:.5}),0,.37,0,g).rotation.x=-Math.PI/2;
    const handle=mesh(new THREE.TorusGeometry(.42,.035,6,16,Math.PI),T(0x2b2f39),0,.42,0,g);handle.rotation.y=Math.PI/2;
    for(let i=0;i<3;i++){const a=i/3*Math.PI*2;mesh(new THREE.CylinderGeometry(.06,.04,.2,6),T(0x2b2f39),Math.cos(a)*.3,-.52,Math.sin(a)*.3,g)}
    const brew=T(0x9be86a,{emissive:0x3d8f1c,emissiveIntensity:.6});
    [[-.12,.52,.05,.12],[.14,.6,-.06,.1],[.02,.74,.02,.08]].forEach(([x,y,z,r])=>mesh(new THREE.SphereGeometry(r,8,6),brew,x,y,z,g));
    return done(g);
  }
  /* a fly agaric: a red cap with white dots on a pale stem */
  function shroom(){
    const g=new THREE.Group();
    mesh(new THREE.CylinderGeometry(.16,.22,.55,10),T(0xf3ead6),0,-.2,0,g);
    const cap=mesh(new THREE.SphereGeometry(.5,18,10,0,Math.PI*2,0,Math.PI/2),T(0xe0352b),0,.04,0,g);cap.scale.y=.75;
    mesh(new THREE.CircleGeometry(.5,18),T(0xf3ead6),0,.04,0,g).rotation.x=Math.PI/2;
    const dot=T(0xfffaf0),dg=new THREE.SphereGeometry(.07,8,6);
    [[0,1],[.75,.6],[2.2,.55],[3.6,.62],[5,.58],[1.4,.3],[4.3,.28]].forEach(([a,u])=>{
      const r=.5*Math.sin(Math.acos(u)),d=mesh(dg,dot,Math.cos(a)*r,.04+.375*u,Math.sin(a)*r,g);d.scale.y=.45;
      d.lookAt(d.position.x*2,.04+(d.position.y-.04)*2,d.position.z*2);d.userData.noOutline=true;
    });
    return done(g);
  }
  /* the apple of youth: rosy gold, a stem and a leaf */
  function apple(){
    const g=new THREE.Group();
    const a=mesh(new THREE.SphereGeometry(.45,18,12),T(0xf0563a,{emissive:0xb8580a,emissiveIntensity:.35}),0,0,0,g);a.scale.set(1,.92,1);
    mesh(new THREE.CylinderGeometry(.035,.045,.22,6),T(0x6b4226),0,.47,0,g).rotation.z=.2;
    const leaf=mesh(new THREE.SphereGeometry(.15,8,6),T(0x4fb548),.13,.5,0,g);leaf.scale.set(1,.3,.55);leaf.rotation.z=-.5;
    mesh(new THREE.SphereGeometry(.09,8,6),T(0xfff1c4,{emissive:0xffe08a,emissiveIntensity:.6}),-.18,.18,.33,g).userData.noOutline=true;   // a glint
    return done(g);
  }
  /* the firebird's feather: a long curved plume, orange to gold, with an eye near the tip */
  function feather(){
    const g=new THREE.Group(),sh=new THREE.Shape();
    sh.moveTo(0,-.75);sh.quadraticCurveTo(.34,-.2,.24,.35);sh.quadraticCurveTo(.12,.75,0,.82);sh.quadraticCurveTo(-.2,.6,-.22,.3);sh.quadraticCurveTo(-.3,-.25,0,-.75);
    const geo=new THREE.ExtrudeGeometry(sh,{depth:.05,bevelEnabled:true,bevelThickness:.03,bevelSize:.03,bevelSegments:1});geo.center();
    mesh(geo,T(0xff8a1c,{emissive:0xe05a00,emissiveIntensity:.55}),0,0,0,g);
    const eye=mesh(new THREE.CircleGeometry(.13,16),T(0xffd23a,{emissive:0xffa800,emissiveIntensity:.7}),0,.32,.07,g);eye.userData.noOutline=true;
    mesh(new THREE.CircleGeometry(.06,12),T(0x2f9fd8,{emissive:0x1060a0,emissiveIntensity:.4}),0,.32,.075,g).userData.noOutline=true;
    mesh(new THREE.CylinderGeometry(.025,.025,.5,5),T(0xffe7a0),0,-.85,0,g);
    g.rotation.z=.35;
    const w=new THREE.Group();w.add(g);
    return done(w);
  }
  const hit=(R,s)=>R.item(s);
  return {
    pot:{make:pot,spin:1.2,hazard:true,onHit:hit},
    shroom:{make:shroom,spin:1.6,hazard:true,onHit:hit},
    apple:{make:apple,spin:2,onHit:hit},
    feather:{make:feather,spin:2.2,onHit:hit},
  };
}

export function createArsenal(eng){
  const {THREE}=eng,A=()=>eng.cfg;
  let hearts=3,shieldT=0,spell=null,spellT=0,hicT=0,nextHaz=0,nextBonus=0,headK=1,log=[],st=null,aimAcc=0;
  // a whole number of tasks in the range r (at 0 s the same draw as before F4a: [2,3] gives 2 or 3, half and half)
  const roll=r=>Math.max(1,Math.round(r[0]+eng.rnd()*(r[1]-r[0])));
  /* F4a: the arsenal's values now: from the start values to ramp's by flight time */
  function now(){
    const C=A(),R=C.ramp,k=R?Math.min(1,eng.t()/R.t):0,at=(a,b)=>a+(b-a)*k,rg=(a,b)=>[at(a[0],b[0]),at(a[1],b[1])];
    return R?{every:rg(C.every,R.every),bonusEvery:rg(C.bonusEvery,R.bonusEvery),feather:at(C.feather,R.feather),aim:at(0,R.aim||0),shroom:at(C.shroom,R.shroom??C.shroom)}:{...C,aim:0};
  }
  function reset(){
    hearts=A().hearts;shieldT=0;spell=null;spellT=0;hicT=0;nextHaz=0;nextBonus=0;log=[];aimAcc=0;
    st={pots:0,shrooms:0,apples:0,feathers:0,blocked:0,lost:0};
    spotsOn(false);headK=1;bighead(1);showShield(0);eng.hud(hearts);
  }

  /* ---------- where things go ---------- */
  /* a fresh row that is not kept for a task: maybe a thing in it. true if one was placed */
  function fill(r){
    const C=A();
    if(!C.on||eng.tasks()<=C.from)return false;
    const n=eng.asked?eng.asked():eng.tasks(),N=now();let kind=null;   // F4a: counted in showings
    if(n>=nextHaz)kind=eng.rnd()<N.shroom?'shroom':'pot';
    else if(n>=nextBonus){
      kind=hearts<C.hearts?'apple':eng.rnd()<N.feather?'feather':null;
      if(!kind){nextBonus=n+roll(N.bonusEvery);return false}
    }
    if(!kind)return false;
    const goal=eng.goal(),free=[...Array(eng.lanes).keys()].filter(l=>l!==goal);
    // F4a: later in the flight a hazard is more often thrown at the rider (its lane, never the right letter's): a dodge
    // no random draw for it (the seeded rows stay as they were): the aim's share adds up, a whole one is a throw at the rider
    const me=eng.lane?eng.lane():null,can=HAZARDS.includes(kind)&&N.aim>0&&free.includes(me);
    if(can)aimAcc+=N.aim;
    const aimed=can&&aimAcc>=1;if(aimed)aimAcc-=1;
    const l=aimed?me:free[Math.floor(eng.rnd()*free.length)];
    put(r,kind,l);
    if(HAZARDS.includes(kind))nextHaz=n+roll(N.every);else nextBonus=n+roll(N.bonusEvery);
    return true;
  }
  function put(r,kind,l){
    r.slots.forEach(s=>eng.setSlot(s,null));
    eng.setSlot(r.slots[l],kind);r.item=kind;
    log.push({t:+eng.t().toFixed(2),kind,lane:l,task:eng.tasks(),asked:eng.asked?eng.asked():null,goal:eng.goal(),me:eng.lane?eng.lane():null});
    if(log.length>200)log.shift();
  }

  /* ---------- the rider meets a thing ---------- */
  // the words never hold up the letters: "Boom!" only if the voice is free within boomWait s (the boom sound plays anyway),
  // a bonus only into silence; a task said after it does not drop it (keep), a late one is skipped (ok)
  const said=(id,soon)=>{if(eng.voiceLeft()<=soon+1e-6){const at=eng.t();eng.say(id,{},{ok:()=>eng.t()-at<soon+1,keep:true})}};
  /* returns true when the thing bounces off (a hazard), false when it is taken (a bonus) */
  function hit(kind){
    const C=A();
    if(kind==='pot'){
      if(shieldT>0){st.blocked++;eng.sfx('bonk');return true}
      st.pots++;hearts=Math.max(0,hearts-1);eng.hud(hearts);
      eng.sfx('boom');eng.feel('oops');eng.shake();said('boom',A().boomWait);
      if(!hearts){st.lost++;eng.empty()}
      return true;
    }
    if(kind==='shroom'){
      if(shieldT>0){st.blocked++;eng.sfx('bonk');return true}
      // W1: under a worn hat the spots would not show: one of the other spells then
      const can=SPELLS.filter(k=>k!=='spots'||!(eng.hero()&&eng.hero().hatCovered));
      st.shrooms++;cast(can[Math.floor(eng.rnd()*can.length)]);
      return true;
    }
    if(kind==='apple'){st.apples++;hearts=Math.min(C.hearts,hearts+1);eng.hud(hearts);eng.sfx('apple');eng.feel('joy');said('apple',.05);return false}
    if(kind==='feather'){st.feathers++;shieldT=C.shield;eng.sfx('feather');eng.feel('joy');said('feather',.05);return false}
    return false;
  }
  function cast(k){
    if(spell&&spell!==k)stopSpell();
    spell=k;spellT=A().shroomFor;hicT=0;eng.sfx('shroom');eng.feel('joy');
    if(k==='spots')spotsOn(true);
  }
  function stopSpell(){if(spell==='spots')spotsOn(false);spell=null;spellT=0}

  /* ---------- looks: the fly agaric hat, the big head, the shield bubble ---------- */
  // F3b: spots on the face read as a rash, so the spell paints the hat instead: a red cap with white dots
  const spotSets=new Map();
  let capMat=null,dotMat=null,dotGeo=null;
  function spotsOn(on){
    const h=eng.hero();if(!h||!h.hat)return;
    const hat=h.hat;let set=spotSets.get(hat);
    if(!set&&on){
      capMat=capMat||toonMat(THREE,0xe0352b);dotMat=dotMat||toonMat(THREE,0xfffaf0);
      const R=hat.geometry.parameters.radius;dotGeo=dotGeo||new THREE.SphereGeometry(1,10,6);
      set={g:new THREE.Group(),mat:hat.material};set.g.name='spots';
      // white dots on the upper half sphere of the hat (its own frame: the hat's flat scale.y squashes them with it)
      const rows=[[1.2,1,.15],[.75,6,.13],[.32,9,.12]];   // [elevation, count, size × R]
      rows.forEach(([el,n,sz],j)=>{for(let k=0;k<n;k++){
        const a=k/n*Math.PI*2+j*.4,c=Math.cos(el),d=new THREE.Mesh(dotGeo,dotMat);
        d.position.set(Math.sin(a)*c*R*1.01,Math.sin(el)*R*1.01,Math.cos(a)*c*R*1.01);
        d.scale.set(sz*R,sz*R,sz*R*.35);d.lookAt(d.position.clone().multiplyScalar(2));
        d.userData.noOutline=true;d.raycast=()=>{};set.g.add(d);
      }});
      hat.add(set.g);spotSets.set(hat,set);
    }
    if(!set)return;
    set.g.visible=on;hat.material=on?capMat:set.mat;
  }
  function bighead(k){const h=eng.hero();if(h)h.headPivot.scale.setScalar(k)}
  let shield=null;
  // F3b: easier to see — a denser bubble, a thicker gold ring and a soft glow round it (additive, fades outwards)
  const BUBBLE=.24,RING=[.95,.6,.55,1];   // opacity at full strength: bubble; ring, its dark edge, glow, sparkles
  function glowTex(){
    const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');
    const gr=x.createRadialGradient(64,64,40,64,64,64);
    gr.addColorStop(0,'rgba(255,214,110,0)');gr.addColorStop(.35,'rgba(255,214,110,.9)');gr.addColorStop(1,'rgba(255,214,110,0)');
    x.fillStyle=gr;x.fillRect(0,0,128,128);return new THREE.CanvasTexture(c);
  }
  function showShield(a){
    if(!shield&&a>0){
      // a see-through golden bubble and its outline: a ring that always faces the camera, a glow and a few sparkles on it
      const g=new THREE.Group();g.name='shield';
      g.add(new THREE.Mesh(new THREE.SphereGeometry(1.15,28,18),new THREE.MeshBasicMaterial({color:0xffe08a,transparent:true,opacity:BUBBLE,depthWrite:false})));
      const ring=new THREE.Group();g.add(ring);g.userData.ring=ring;
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.17,.1,10,56),new THREE.MeshBasicMaterial({color:0xffc02e,transparent:true,opacity:RING[0],depthWrite:false})));
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.29,.025,6,56),new THREE.MeshBasicMaterial({color:0x8a4a00,transparent:true,opacity:RING[1],depthWrite:false})));
      const glow=new THREE.Mesh(new THREE.PlaneGeometry(3.4,3.4),new THREE.MeshBasicMaterial({map:glowTex(),transparent:true,opacity:RING[2],depthWrite:false,blending:THREE.AdditiveBlending,fog:false}));
      glow.position.z=-.02;ring.add(glow);
      const sg=new THREE.OctahedronGeometry(.11,0),sm=new THREE.MeshBasicMaterial({color:0xfff6c8,transparent:true,opacity:RING[3],depthWrite:false});
      for(let k=0;k<6;k++){const a=k/6*Math.PI*2+.3,s=new THREE.Mesh(sg,sm);s.position.set(Math.cos(a)*1.17,Math.sin(a)*1.17,.08);ring.add(s)}
      g.traverse(o=>{o.raycast=()=>{}});g.renderOrder=5;
      eng.scene.add(g);shield=g;
    }
    if(!shield)return;
    shield.visible=a>0;
    if(a>0){
      shield.children[0].material.opacity=BUBBLE*a;
      const ch=shield.userData.ring.children;ch.forEach((m,i)=>{m.material.opacity=RING[Math.min(i,3)]*a});
    }
  }

  /* every frame; flying: the round goes on (the timers run) */
  function update(dt,flying,now){
    const C=A(),h=eng.hero();
    if(flying){
      if(shieldT>0)shieldT=Math.max(0,shieldT-dt);
      if(spell){
        spellT-=dt;
        if(spell==='hiccup'&&(hicT-=dt)<=0){hicT=.75;eng.hop(.32);eng.sfx('hic')}
        if(spellT<=0)stopSpell();
      }
    }
    const big=spell==='bighead'?C.bigHead:1;headK+=(big-headK)*Math.min(1,dt*8);if(dt===0)headK=big;bighead(headK);
    // the bubble blinks for its last second, so the child sees it is about to go
    const a=shieldT<=0?0:shieldT>1?1:(Math.sin(now*18)>0?1:.35);
    showShield(a);
    if(shield&&a>0&&h){
      const s=h.group.scale.x;shield.position.set(h.group.position.x,h.group.position.y+.45*s,h.group.position.z);
      shield.scale.setScalar(s*(1+Math.sin(now*4)*.03));
      const cam=eng.cam&&eng.cam();if(cam)shield.userData.ring.quaternion.copy(cam.quaternion);
      shield.userData.ring.rotateZ(now*.8%(Math.PI*2));   // the sparkles go round
    }
  }
  /* the round is over: spells and the shield go */
  function end(){stopSpell();shieldT=0;showShield(0)}

  return {reset,fill,put,hit,update,end,
    get hearts(){return hearts},set hearts(v){hearts=Math.max(0,Math.min(A().hearts,v));eng.hud(hearts)},
    get shield(){return shieldT},get spell(){return spell},
    cast,info:()=>({hearts,shield:+shieldT.toFixed(2),shown:!!(shield&&shield.visible),spots:!!((spotSets.get(eng.hero()&&eng.hero().hat)||{}).g||{}).visible,head:+headK.toFixed(2),spell,spellT:+Math.max(0,spellT).toFixed(2),nextHaz,nextBonus,...st,log:log.slice()})};
}
