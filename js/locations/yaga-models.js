// W1: the hut's models (js/locations/yaga.js names them): the chaser and the things a hero wears.
// Three.js primitives in the skyTale look (toon light, dark outline), no files.
//
// chasers.<name>(THREE) → Object3D (may have userData.update(dt, t))
// wear.<name> = {slot, make(THREE, a) → Object3D, car?: {scale}}
//   slot   where it goes on the hero (js/wear.js): 'head' (on the hat), 'back' (from the neck), 'behind' (perches on the
//          broom behind the rider, peeking over a shoulder), 'broom' (on the broom itself)
//   a      the anchor of the slot: {k: the hero's size against the fairy-tale kid, brush:[x,y,z], nose:[x,y,z]} (broom)
//   car    the thing also rides on the island car's roof, at this size
//   covers 'hat': it sits over the hero's own hat (a fly agaric's spots would not show, js/runner-arsenal.js skips them)
//   The object may have userData.update(dt, t) (t: seconds) for its own little animation.

import {makeYaga} from '../runner-toon.js?v=dev';
import {toonMat,addOutlines} from '../runner-toon.js?v=dev';

const done=g=>{addOutlines(g,{t:.03,color:0x2a1d1a});g.traverse(o=>{o.castShadow=o.receiveShadow=false;o.raycast=()=>{}});return g};
const kit=THREE=>{
  const T=(c,o)=>toonMat(THREE,c,o);
  const mesh=(geo,mat,x=0,y=0,z=0,p)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);if(p)p.add(m);return m};
  return {T,mesh};
};

/* a little black cat sitting upright, looking ahead (−z), yellow eyes, the tail curled up behind */
function cat(THREE){
  const {T,mesh}=kit(THREE),g=new THREE.Group(),fur=T(0x2d2b3a),pink=T(0xf29bb0);
  const body=mesh(new THREE.SphereGeometry(.16,14,10),fur,0,.17,0,g);body.scale.set(1,1.25,1.1);
  for(const s of [-1,1])mesh(new THREE.SphereGeometry(.055,8,6),fur,s*.08,.03,-.1,g).scale.set(1,.7,1.3);   // front paws
  const head=new THREE.Group();head.position.set(0,.4,-.05);g.add(head);
  mesh(new THREE.SphereGeometry(.13,14,10),fur,0,0,0,head).scale.set(1.08,.95,1);
  for(const s of [-1,1]){
    const ear=mesh(new THREE.ConeGeometry(.05,.1,4),fur,s*.075,.12,0,head);ear.rotation.z=-s*.3;
    const eye=mesh(new THREE.SphereGeometry(.03,8,6),T(0xffd23a,{emissive:0xc89400,emissiveIntensity:.5}),s*.048,.02,-.115,head);eye.userData.noOutline=true;
    mesh(new THREE.SphereGeometry(.014,6,4),T(0x111111),s*.048,.02,-.142,head).userData.noOutline=true;
  }
  mesh(new THREE.SphereGeometry(.018,6,4),pink,0,-.025,-.13,head).userData.noOutline=true;   // nose
  // the tail: a quarter torus going up behind, swaying
  const tail=new THREE.Group();tail.position.set(0,.06,.15);g.add(tail);
  const tm=mesh(new THREE.TorusGeometry(.16,.032,6,14,Math.PI*.9),fur,0,.16,0,tail);tm.rotation.y=Math.PI/2;tm.rotation.z=-Math.PI/2;
  g.userData.update=(dt,t)=>{tail.rotation.z=Math.sin(t*2.2)*.35;head.rotation.y=Math.sin(t*.7)*.25};
  done(g);
  const w=new THREE.Group();g.scale.setScalar(1.25);w.add(g);w.userData.update=g.userData.update;return w;   // a bit bigger than life: it must read next to the rider
}

/* a tall magic hat: a purple crown, a wide brim, a gold band with a star; it covers the knitted hat */
function hat(THREE){
  const {T,mesh}=kit(THREE),g=new THREE.Group(),purple=T(0x5b3c94),gold=T(0xf5c342,{emissive:0x8a5a00,emissiveIntensity:.35});
  mesh(new THREE.CylinderGeometry(.62,.62,.05,28),purple,0,.03,0,g);
  mesh(new THREE.CylinderGeometry(.42,.5,.82,24),purple,0,.46,0,g);
  mesh(new THREE.CylinderGeometry(.505,.51,.12,24),gold,0,.14,0,g).userData.noOutline=true;
  const sh=new THREE.Shape();for(let i=0;i<10;i++){const a=i/10*Math.PI*2,r=i%2?.05:.12;i?sh.lineTo(Math.sin(a)*r,Math.cos(a)*r):sh.moveTo(0,r)}
  const star=mesh(new THREE.ExtrudeGeometry(sh,{depth:.03,bevelEnabled:false}),gold,0,.42,-.47,g);star.rotation.y=Math.PI;star.rotation.x=-.08;
  return done(g);
}

/* a magic broom: a golden brush over the old one, red ribbons, a little star on the nose that twinkles */
function broom(THREE,a){
  const {T,mesh}=kit(THREE),g=new THREE.Group(),gold=T(0xffcf4a,{emissive:0xb87a00,emissiveIntensity:.45}),red=T(0xd8323f);
  const [bx,by,bz]=a.brush||[0,0,1.06],[nx,ny,nz]=a.nose||[0,0,-1.5],k=a.k||1;
  const brush=mesh(new THREE.ConeGeometry(.31*k,.78*k,14),gold,bx,by,bz,g);brush.rotation.x=-Math.PI/2;
  for(const dz of [-.3,.1])mesh(new THREE.TorusGeometry(.09*k,.03*k,6,14),red,bx,by,bz+dz*k-.25*k,g);
  const star=new THREE.Group();star.position.set(nx,ny,nz);g.add(star);
  const sm=mesh(new THREE.OctahedronGeometry(.11*k,0),T(0xfff2a8,{emissive:0xffd000,emissiveIntensity:.8}),0,0,0,star);sm.userData.noOutline=true;
  g.userData.update=(dt,t)=>{star.rotation.y=t*3;star.scale.setScalar(1+Math.sin(t*6)*.15)};
  return done(g);
}

/* a red cloak from the shoulders down the back, fluttering */
function cloak(THREE){
  const {T,mesh}=kit(THREE),g=new THREE.Group();
  const mat=T(0xa61e3c,{side:THREE.DoubleSide});
  const cape=new THREE.Group();g.add(cape);
  // the back half of an open cone (+z is behind the rider), top at the neck
  const geo=new THREE.CylinderGeometry(.26,.62,.82,16,1,true,-Math.PI*.62,Math.PI*1.24);geo.translate(0,-.41,0);
  mesh(geo,mat,0,0,.02,cape);
  mesh(new THREE.TorusGeometry(.24,.035,6,16,Math.PI),T(0xf5c342),0,0,.02,cape).rotation.x=Math.PI/2;
  g.userData.update=(dt,t)=>{cape.rotation.x=-(.22+Math.sin(t*5)*.07)};
  return done(g);
}

export const chasers={yaga:makeYaga};
export const wear={
  cat:{slot:'behind',make:cat,car:{scale:2.4}},
  hat:{slot:'head',make:hat,covers:'hat'},
  broom:{slot:'broom',make:broom},
  cloak:{slot:'back',make:cloak},
};
