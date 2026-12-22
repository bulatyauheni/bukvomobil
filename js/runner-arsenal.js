// F3: Baba Yaga's arsenal — things that fly at the rider between the letter rows.
//   pot      (thrown by Yaga) a hazard: −1 heart, a cheerful "Boom!", a short camera shake (no flash)
//   shroom   (thrown by Yaga) a funny spell for RUNNER_CFG.arsenal.shroomFor s: spots, hiccups or a big head (one at random).
//            It never touches the lanes, the keys, the speed or the letters.
//   apple    the apple of youth: +1 heart (at most RUNNER_CFG.arsenal.hearts)
//   feather  the firebird's feather: a shield for RUNNER_CFG.arsenal.shield s — pots bounce off, shrooms do nothing
// The rider starts with 3 hearts; a wrong letter never takes one. At 0 hearts the round ends softly
// ("What a flight! Let's rest!") with the usual result.
//
// Where things go (runner.js asks fill(r) for every fresh row that is not kept for a task):
//   - none in the first `quiet` s of a round, then a hazard at most once every `every` tasks, a bonus at most once
//     every `bonusEvery` tasks (an apple only when a heart is missing, else a feather now and then);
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
//   on its way, or null), lanes, hero() ({group, head, headPivot}), say(id, params, opts), voiceLeft(), sfx(k), feel(k),
//   hop(h), shake(), empty() (no hearts left), hud(hearts)}

import {toonMat,addOutlines} from './runner-toon.js?v=dev';

export const HAZARDS=['pot','shroom'],BONUSES=['apple','feather'];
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
  let hearts=3,shieldT=0,spell=null,spellT=0,hicT=0,nextHaz=0,nextBonus=0,headK=1,log=[],st=null;
  const roll=r=>r[0]+Math.floor(eng.rnd()*(r[1]-r[0]+1));
  function reset(){
    hearts=A().hearts;shieldT=0;spell=null;spellT=0;hicT=0;nextHaz=0;nextBonus=0;log=[];
    st={pots:0,shrooms:0,apples:0,feathers:0,blocked:0,lost:0};
    spotsOn(false);headK=1;bighead(1);showShield(0);eng.hud(hearts);
  }

  /* ---------- where things go ---------- */
  /* a fresh row that is not kept for a task: maybe a thing in it. true if one was placed */
  function fill(r){
    const C=A();
    if(!C.on||eng.t()<C.quiet)return false;
    const n=eng.tasks();let kind=null;
    if(n>=nextHaz)kind=eng.rnd()<C.shroom?'shroom':'pot';
    else if(n>=nextBonus){
      kind=hearts<C.hearts?'apple':eng.rnd()<C.feather?'feather':null;
      if(!kind){nextBonus=n+roll(C.bonusEvery);return false}
    }
    if(!kind)return false;
    const goal=eng.goal(),free=[...Array(eng.lanes).keys()].filter(l=>l!==goal);
    const l=free[Math.floor(eng.rnd()*free.length)];
    put(r,kind,l);
    if(HAZARDS.includes(kind))nextHaz=n+roll(C.every);else nextBonus=n+roll(C.bonusEvery);
    return true;
  }
  function put(r,kind,l){
    r.slots.forEach(s=>eng.setSlot(s,null));
    eng.setSlot(r.slots[l],kind);r.item=kind;
    log.push({t:+eng.t().toFixed(2),kind,lane:l,task:eng.tasks(),goal:eng.goal()});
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
      st.shrooms++;cast(SPELLS[Math.floor(eng.rnd()*SPELLS.length)]);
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

  /* ---------- looks: spots on the head, the big head, the shield bubble ---------- */
  const spotSets=new Map();
  function spotsOn(on){
    const h=eng.hero();if(!h)return;
    let set=spotSets.get(h.head);
    if(!set&&on){
      set=new THREE.Group();set.name='spots';
      const R=h.head.geometry.parameters.radius,g=new THREE.SphereGeometry(R*.2,10,6),m=toonMat(THREE,0xe0352b),w=toonMat(THREE,0xfffaf0);
      // red and white dots in three rows below the hat, all round the head; the face (the −z cap: eyes, nose, mouth) stays clear
      let i=0;
      for(const u of [.28,0,-.28])for(let k=0;k<10;k++){
        const a=k/10*Math.PI*2+(u?Math.PI/10:0);
        if(Math.abs(Math.atan2(Math.sin(a),Math.cos(a)))>Math.PI-.8)continue;    // a=π is the middle of the face
        const r=Math.sqrt(1-u*u),d=new THREE.Mesh(g,i++%3?m:w);d.position.set(Math.sin(a)*r*R,u*R,Math.cos(a)*r*R);
        d.scale.set(1,1,.3);d.lookAt(d.position.clone().multiplyScalar(2));d.raycast=()=>{};set.add(d);
      }
      h.head.add(set);spotSets.set(h.head,set);
    }
    if(set)set.visible=on;
  }
  function bighead(k){const h=eng.hero();if(h)h.headPivot.scale.setScalar(k)}
  let shield=null;
  function showShield(a){
    if(!shield&&a>0){
      // a see-through golden bubble and its outline: a ring that always faces the camera, with a few sparkles on it
      const g=new THREE.Group();g.name='shield';
      g.add(new THREE.Mesh(new THREE.SphereGeometry(1.15,28,18),new THREE.MeshBasicMaterial({color:0xffe08a,transparent:true,opacity:.16,depthWrite:false})));
      const ring=new THREE.Group();g.add(ring);g.userData.ring=ring;
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.17,.055,8,48),new THREE.MeshBasicMaterial({color:0xffc02e,transparent:true,opacity:.9,depthWrite:false})));
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.24,.02,6,48),new THREE.MeshBasicMaterial({color:0x8a4a00,transparent:true,opacity:.6,depthWrite:false})));
      const sg=new THREE.OctahedronGeometry(.09,0),sm=new THREE.MeshBasicMaterial({color:0xfff6c8,transparent:true,opacity:1,depthWrite:false});
      for(let k=0;k<6;k++){const a=k/6*Math.PI*2+.3,s=new THREE.Mesh(sg,sm);s.position.set(Math.cos(a)*1.17,Math.sin(a)*1.17,.05);ring.add(s)}
      g.traverse(o=>{o.raycast=()=>{}});g.renderOrder=5;
      eng.scene.add(g);shield=g;
    }
    if(!shield)return;
    shield.visible=a>0;
    if(a>0){shield.children[0].material.opacity=.16*a;shield.userData.ring.children.forEach((m,i)=>{m.material.opacity=(i===1?.6:i?1:.9)*a})}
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
    cast,info:()=>({hearts,shield:+shieldT.toFixed(2),shown:!!(shield&&shield.visible),spots:!!(spotSets.get(eng.hero()&&eng.hero().head)||{}).visible,head:+headK.toFixed(2),spell,spellT:+Math.max(0,spellT).toFixed(2),nextHaz,nextBonus,...st,log:log.slice()})};
}
