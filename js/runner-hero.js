// The runner's heroes. A theme picks one with theme.hero ('classic' by default, 'tale' in skyTale).
// Every hero is the same shape of object, so js/runner.js never knows which one it flies:
//   group      outer group: only moves (lane, bob, hop)
//   pose       inner group: faces the camera or away, banks in a turn
//   headPivot  the neck joint: turns for a glance, tilts up to a high camera
//   head       the head sphere (radius headR, centre at headY above the pivot); the face cap is on its −z side
//   hat        the hat: a half sphere on headPivot (F3b: a fly agaric's spell paints it red with white dots)
//   face       js/runner-face.js (painted face, emotions, F6 video)
//   broom      the broom group (rocks a little)
//   top, bottom  points for riderBox().heightPct: the top of the hat (in headPivot) and the bottom of a boot (in pose)
//   update(dt, s)  optional per-frame animation, s = {dist, vx, speed, flying}
//   anchors    W1: where worn things go (js/wear.js): {head, back, behind, broom}, each {parent, pos:[x,y,z]};
//              broom also gives brush and nose (in the broom's frame); k — the hero's size against the fairy-tale kid

import {createFace} from './runner-face.js?v=dev';
import {toonMat,addOutlines,toonRamp} from './runner-toon.js?v=dev';

function kit(THREE,pose,mat){
  const up=new THREE.Vector3(0,1,0);
  const mesh=(geo,c,x,y,z,p)=>{const m=new THREE.Mesh(geo,mat(c));m.position.set(x,y,z);(p||pose).add(m);return m};
  const limb=(a,b,r,c,p,r2)=>{const d=new THREE.Vector3().subVectors(b,a),m=mesh(new THREE.CylinderGeometry(r,r2||r,d.length(),8),c,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,p);m.quaternion.setFromUnitVectors(up,d.normalize());return m};
  const ball=(r,c,x,y,z,p,w=12,h=9)=>mesh(new THREE.SphereGeometry(r,w,h),c,x,y,z,p);
  const V=(x,y,z)=>new THREE.Vector3(x,y,z);
  return {mesh,limb,ball,V};
}

/* F1/F1b: a kid in a jacket and a hat on a broom, Lambert colours (the sky theme) */
function classic(THREE){
  const g=new THREE.Group(),pose=new THREE.Group();g.add(pose);
  const M={};const mat=c=>M[c]||(M[c]=new THREE.MeshLambertMaterial({color:c}));
  const {mesh,limb,ball,V}=kit(THREE,pose,mat);
  const HEAD_R=.34;
  const SKIN=0xf2c29b,JACK=0xe8483a,PANTS=0x2f5fa8,BOOT=0x6b4226,HAT=0xf5b82e,STICK=0x8a5a2b,STRAW=0xc99a3e;
  /* the broom: a stick along z (nose at −z), a straw brush at the back */
  const broom=new THREE.Group();pose.add(broom);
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
  /* the head sits on its own pivot at the neck (turns for a glance, tilts up to a high camera).
     The face is a painted cap on the front of the head (js/runner-face.js); F6 puts the camera video on it. */
  const headPivot=new THREE.Group();headPivot.position.copy(neck);pose.add(headPivot);
  const head=ball(HEAD_R,SKIN,0,.32,0,headPivot);head.name='head';
  head.geometry=new THREE.SphereGeometry(HEAD_R,24,16);
  const face=createFace(THREE,HEAD_R+.003);head.add(face.mesh);
  // the hat sits high, its brim thin, so a camera from above still sees the eyes
  const hat=mesh(new THREE.SphereGeometry(.37,16,8,0,Math.PI*2,0,Math.PI/2),HAT,0,.45,0,headPivot);hat.scale.y=.85;
  mesh(new THREE.TorusGeometry(.345,.045,6,18),0xe8483a,0,.47,0,headPivot).rotation.x=Math.PI/2;
  ball(.11,0xffffff,0,.8,.02,headPivot);
  const anchors={head:{parent:headPivot,pos:[0,.45,0]},back:{parent:pose,pos:[neck.x,neck.y,neck.z]},behind:{parent:broom,pos:[.58,.72,.45]},
    broom:{parent:broom,pos:[0,0,0],brush:[0,0,1.85],nose:[0,0,-1.7]},k:.78};
  return {group:g,pose,headPivot,head,headR:HEAD_R,hat,face,broom,anchors,top:[0,.91,.02],bottom:[.3,-.54,-.34]};
}

/* V1: the fairy-tale kid — a "little one": big round head, short round body, a knitted hat with a pompom
   and a striped scarf that flutters behind. Toon shading in 4 steps, a dark outline (inverted hull). */
function tale(THREE){
  const g=new THREE.Group(),pose=new THREE.Group();g.add(pose);
  const mat=c=>toonMat(THREE,c);
  const {mesh,limb,ball,V}=kit(THREE,pose,mat);
  const HEAD_R=.44;
  const SKIN=0xf6c7a2,JACK=0xe5483c,PANTS=0x3d6fc0,BOOT=0x7a4a2a,HAT=0xf5a623,BRIM=0xd9392f,STICK=0x9a6233,STRAW=0xe0b456;
  const broom=new THREE.Group();pose.add(broom);
  // a short broom with a small brush tucked behind the rider: seen from behind it stays clear of the bottom edge
  limb(V(0,0,-1.5),V(0,0,.78),.075,STICK,broom);
  const brush=mesh(new THREE.ConeGeometry(.27,.72,12),STRAW,0,0,1.06,broom);brush.rotation.x=-Math.PI/2;
  limb(V(0,0,.72),V(0,0,.84),.12,0xb8342b,broom);
  /* a round little body, short legs, round boots */
  const body=ball(.34,JACK,0,.52,0,pose,14,10);body.scale.set(1,1.15,.95);body.rotation.x=-.2;
  for(const s of [-1,1]){
    const hip=V(s*.15,.27,.08),knee=V(s*.3,.12,-.33),foot=V(s*.28,-.24,-.24);
    limb(hip,knee,.125,PANTS);limb(knee,foot,.11,PANTS);ball(.12,PANTS,knee.x,knee.y,knee.z,pose,8,6);
    ball(.15,BOOT,foot.x,foot.y-.08,foot.z-.05,pose,10,8).scale.set(1,.8,1.4);
    const sh=V(s*.3,.7,-.05),el=V(s*.33,.43,-.4),hand=V(s*.11,.07,-.8);
    limb(sh,el,.1,JACK);limb(el,hand,.09,JACK);ball(.1,JACK,el.x,el.y,el.z,pose,8,6);ball(.11,SKIN,hand.x,hand.y,hand.z);
  }
  /* the scarf: a ring round the neck and a striped tail of linked pieces behind (+z), fluttering */
  const neck=V(0,.8,-.08);
  const ring=mesh(new THREE.TorusGeometry(.25,.09,8,18),0x3fae5a,0,neck.y-.03,neck.z+.02);ring.rotation.x=Math.PI/2-.2;
  const tail=[];let parent=new THREE.Group();parent.position.set(.1,neck.y-.02,neck.z+.25);pose.add(parent);
  const segGeo=new THREE.BoxGeometry(.17,.05,.2);segGeo.translate(0,0,.1);
  for(let i=0;i<6;i++){
    const p=new THREE.Group();if(i)p.position.z=.2;parent.add(p);
    const m=new THREE.Mesh(segGeo,mat(i%2?0xe9dca8:0x3fae5a));p.add(m);tail.push(p);parent=p;
  }
  /* the big head on its neck pivot, a knitted hat sitting high (the brim stays above the brows) */
  const headPivot=new THREE.Group();headPivot.position.copy(neck);pose.add(headPivot);
  const HY=.4;
  const head=ball(HEAD_R,SKIN,0,HY,0,headPivot,28,18);head.name='head';
  const face=createFace(THREE,HEAD_R+.004,{ramp:toonRamp(THREE)});face.mesh.userData.noOutline=true;head.add(face.mesh);
  for(const s of [-1,1])ball(.09,SKIN,s*HEAD_R*.98,HY-.04,.03,headPivot,8,6).scale.set(.6,1,1);   // ears
  const hat=mesh(new THREE.SphereGeometry(.47,20,10,0,Math.PI*2,0,Math.PI/2),HAT,0,.6,0,headPivot);hat.scale.y=.82;
  mesh(new THREE.TorusGeometry(.45,.058,8,22),BRIM,0,.605,0,headPivot).rotation.x=Math.PI/2;
  ball(.13,0xf3eee6,0,1.0,.02,headPivot,10,8);
  addOutlines(g,{t:.028,color:0x2a1d1a});
  function update(dt,s){
    // the tail rises and waves with the speed; a sideways move swings it out of the turn
    const f=s.flying?1:.4,T=s.dist*.55+(s.now??performance.now()/1000)*.8*f;
    tail.forEach((p,i)=>{
      p.rotation.x=(i?-.05:-.35)+Math.sin(T*2.6-i*.9)*(.16+.035*i)*f;
      p.rotation.y=Math.max(-.5,Math.min(.5,s.vx*.03))*(i?.35:1)+Math.sin(T*1.7-i*.7)*.08*f;
    });
  }
  const anchors={head:{parent:headPivot,pos:[0,.6,0]},back:{parent:pose,pos:[neck.x,neck.y,neck.z]},behind:{parent:broom,pos:[.72,.6,.32]},
    broom:{parent:broom,pos:[0,0,0],brush:[0,0,1.06],nose:[0,0,-1.5]},k:1};
  return {group:g,pose,headPivot,head,headR:HEAD_R,hat,face,broom,anchors,top:[0,1.13,.02],bottom:[.28,-.44,-.29],update};
}

export const HEROES={classic,tale};
