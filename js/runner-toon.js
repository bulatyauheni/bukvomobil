// V1: the cartoon look of the skyTale flight theme — toon materials, dark outlines, gold, and the chaser
// (a mischievous Baba Yaga in a mortar with a storm cloud behind her). Everything is built from three.js
// primitives and small canvases here: no model or picture files.
//
//   toonMat(THREE, color, opts)    MeshToonMaterial with a 4-step light ramp (cached per colour + options)
//   addOutlines(root, {t, color, fog})   a dark back-face hull behind every mesh under root (inverted hull):
//                                  the same geometry, scaled out by t metres on each side, drawn BackSide.
//                                  Hulls never take rays (faceVisible / cloudHits stay honest) and are marked
//                                  userData.outline. Meshes with userData.noOutline are skipped.
//   goldMat(THREE)                 the gold of stars (and of F2 letters): toon, emissive, glows under bloom
//   makeYaga(THREE)                the chaser for the flee view: a Group with userData.update(dt, t)

import {artTexture} from './runner-backdrop.js?v=dev';

let ramp=null;
/* the light ramp: 4 steps from the shade to the full light */
export function toonRamp(THREE){
  if(ramp)return ramp;
  const v=[96,150,205,255],d=new Uint8Array(v.length*3);
  v.forEach((x,i)=>{d[i*3]=d[i*3+1]=d[i*3+2]=x});
  ramp=new THREE.DataTexture(d,v.length,1,THREE.RGBFormat);
  ramp.minFilter=ramp.magFilter=THREE.NearestFilter;ramp.generateMipmaps=false;ramp.needsUpdate=true;
  return ramp;
}
const TM={};
export function toonMat(THREE,color,o={}){
  const k=color+JSON.stringify(o);
  return TM[k]||(TM[k]=new THREE.MeshToonMaterial({color,gradientMap:toonRamp(THREE),...o}));
}
const OL={};
function outlineMat(THREE,color,fog){
  const k=color+'_'+fog;
  return OL[k]||(OL[k]=new THREE.MeshBasicMaterial({color,side:THREE.BackSide,fog}));
}
const noRay=()=>{};
export function addOutlines(root,{t=.03,color=0x2a1d1a,fog=true}={}){
  const THREE=window.THREE,list=[];
  root.traverse(o=>{if(o.isMesh&&!o.userData.noOutline&&!o.userData.outline)list.push(o)});
  for(const m of list){
    const g=m.geometry;if(!g.boundingBox)g.computeBoundingBox();
    // reach from the origin on each axis (a hat or a kerchief is a part of a sphere around its centre)
    const b=g.boundingBox,h=new THREE.Vector3(Math.max(-b.min.x,b.max.x),Math.max(-b.min.y,b.max.y),Math.max(-b.min.z,b.max.z));
    const hull=new THREE.Mesh(g,outlineMat(THREE,color,fog));
    // scale about the geometry's origin; thin parts get at most 1.6×
    hull.scale.set(...['x','y','z'].map(a=>Math.min(1.6,1+t/Math.max(1e-3,h[a]))));
    hull.userData.outline=true;hull.name='outline';hull.raycast=noRay;
    m.add(hull);
  }
  return root;
}
let gold=null,puffTex=null;
const puff=THREE=>puffTex||(puffTex=artTexture(THREE,'puff'));
export function goldMat(THREE){
  return gold||(gold=new THREE.MeshToonMaterial({color:0xffc63a,emissive:0xd88400,emissiveIntensity:.55,gradientMap:toonRamp(THREE)}));
}

/* ---------- the chaser ---------- */
const rng=seed=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};

/* Her face: a painted cap on the front of the head (+z faces the camera). Grumpy brows, but a funny face:
   one eye bigger than the other, a lopsided grin and the tip of the tongue out. The nose is a 3D potato. */
const YF={phi:2.1,theta0:.95,theta:1.35};
function yagaFace(THREE,r){
  const S=256,cv=document.createElement('canvas');cv.width=cv.height=S;const g=cv.getContext('2d');
  const U=a=>(.5+a/YF.phi)*S,V=b=>(b-YF.theta0)/YF.theta*S;   // a: rad to the viewer's right, b: polar angle
  g.fillStyle='#f2c3a0';g.fillRect(0,0,S,S);
  // rosy cheeks
  for(const s of [-1,1]){const x=U(s*.52),y=V(1.78),gr=g.createRadialGradient(x,y,2,x,y,34);gr.addColorStop(0,'rgba(236,110,110,.75)');gr.addColorStop(1,'rgba(236,110,110,0)');g.fillStyle=gr;g.fillRect(x-40,y-40,80,80)}
  // eyes: the left smaller, the right big and round — a comic squint
  const eyes=[[-.3,1.42,17],[.31,1.4,23]];
  for(const [a,b,er] of eyes){
    const x=U(a),y=V(b);
    g.fillStyle='#fff';g.beginPath();g.ellipse(x,y,er,er*1.08,0,0,7);g.fill();
    g.lineWidth=4;g.strokeStyle='#3a2a2a';g.stroke();
    g.fillStyle='#2a1f22';g.beginPath();g.arc(x+er*.18,y+er*.2,er*.48,0,7);g.fill();
    g.fillStyle='#fff';g.beginPath();g.arc(x+er*.32,y+er*.02,er*.16,0,7);g.fill();
  }
  // grumpy bushy brows, inner ends down
  g.lineCap='round';g.strokeStyle='#5a4a4a';
  for(const [a,b,er] of eyes){
    const s=Math.sign(a),x=U(a),y=V(b)-er*1.45;
    g.lineWidth=13;g.beginPath();g.moveTo(x+s*er*1.25,y-er*.55);g.quadraticCurveTo(x,y-er*.5,x-s*er*1.1,y+er*.35);g.stroke();
  }
  // a lopsided grin with the tongue out at one side
  const my=V(2.17),mx=U(.04);
  g.fillStyle='#7a2a2a';g.beginPath();g.moveTo(mx-46,my-8);g.quadraticCurveTo(mx-6,my+30,mx+44,my-16);g.quadraticCurveTo(mx,my+6,mx-46,my-8);g.fill();
  g.fillStyle='#ea7d8a';g.beginPath();g.ellipse(mx+22,my+10,13,15,-.5,0,7);g.fill();
  g.strokeStyle='#c45a68';g.lineWidth=2.5;g.beginPath();g.moveTo(mx+20,my+2);g.lineTo(mx+25,my+17);g.stroke();
  g.strokeStyle='#5a2222';g.lineWidth=5;g.beginPath();g.moveTo(mx-46,my-8);g.quadraticCurveTo(mx-6,my+30,mx+44,my-16);g.stroke();
  // a little wart-free chin dimple and a few freckles
  g.fillStyle='rgba(150,80,60,.35)';for(const [a,b] of [[-.45,1.62],[-.38,1.68],[.46,1.6],[.53,1.66]]){g.beginPath();g.arc(U(a),V(b),2.6,0,7);g.fill()}
  const tex=new THREE.CanvasTexture(cv);
  const geo=new THREE.SphereGeometry(r,24,16,Math.PI/2-YF.phi/2,YF.phi,YF.theta0,YF.theta);
  const m=new THREE.Mesh(geo,new THREE.MeshToonMaterial({map:tex,gradientMap:toonRamp(THREE),fog:false}));
  m.userData.noOutline=true;m.name='yagaFace';
  return m;
}
/* red kerchief with white polka dots */
function dotsTex(THREE){
  const S=128,cv=document.createElement('canvas');cv.width=cv.height=S;const g=cv.getContext('2d');
  g.fillStyle='#d23a3a';g.fillRect(0,0,S,S);g.fillStyle='#fff1dc';
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){g.beginPath();g.arc(x*32+(y%2)*16+8,y*32+16,8,0,7);g.fill()}
  const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(3,2);
  return t;
}

export function makeYaga(THREE){
  const root=new THREE.Group(),R=rng(7);
  const fog=false;
  const M=(c,o)=>toonMat(THREE,c,{fog,...o});
  const mesh=(geo,mat,x,y,z,p)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);p.add(m);return m};
  const up=new THREE.Vector3(0,1,0),V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const limb=(a,b,r,mat,p)=>{const d=V().subVectors(b,a),m=mesh(new THREE.CylinderGeometry(r,r*.9,d.length(),8),mat,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,p);m.quaternion.setFromUnitVectors(up,d.normalize());return m};
  const ball=(r,mat,x,y,z,p,ws=12,hs=9)=>mesh(new THREE.SphereGeometry(r,ws,hs),mat,x,y,z,p);

  /* the storm cloud behind her, with lightning */
  const cloud=new THREE.Group();cloud.position.set(0,3.2,-4.5);root.add(cloud);
  // the same painted puff as the white clouds, tinted storm blue-grey: soft, not a heap of balls
  const sm=[0x5b6185,0x4a4f70,0x666c90].map(c=>new THREE.SpriteMaterial({map:puff(THREE),color:c,fog,transparent:true,depthWrite:false}));
  [[0,1.5,0,13],[-6,0,.6,10],[6.2,.3,.4,10.5],[-3,4,-.5,9],[3.4,4.2,-.8,9.5],[-10,-1.2,1,7],[10.2,-1,1,7.4],[0,-1.2,1.5,9]]
    .forEach(([x,y,z,w],i)=>{const sp=new THREE.Sprite(sm[i%3]);sp.position.set(x,y,z);sp.scale.set(w,w*.62,1);cloud.add(sp)});
  const boltMat=new THREE.MeshBasicMaterial({fog,side:THREE.DoubleSide});boltMat.color.setRGB(2.2,2.1,1.3);   // above white: glows under HDR bloom
  const bolts=[];
  for(const [x,s] of [[-5.5,1],[5.2,-1],[.8,1]]){
    // a flat zigzag ribbon hanging from the cloud
    const sh=new THREE.Shape(),pts=[[0,0],[.9*s,-1.6],[.2*s,-1.7],[1.1*s,-3.4],[.3*s,-3.5],[1.2*s,-5.6]];
    sh.moveTo(-.35,0);pts.forEach(([px,py])=>sh.lineTo(px-.15,py));
    for(let i=pts.length-1;i>=0;i--)sh.lineTo(pts[i][0]+.25,pts[i][1]+.1);
    const b=mesh(new THREE.ShapeGeometry(sh),boltMat,x,-.6,1.8,cloud);b.visible=false;b.userData.noOutline=true;bolts.push(b);
  }

  /* the mortar (stupa): a wide wooden tub with two dark bands */
  const fig=new THREE.Group();root.add(fig);           // everything that hops
  const wood=M(0xa8713f),band=M(0x6b4224);
  mesh(new THREE.CylinderGeometry(1.75,1.2,2.3,10),wood,0,0,0,fig);
  for(const y of [-.55,.6]){const t=mesh(new THREE.TorusGeometry(1.53+y*.24,.1,6,20),band,0,y,0,fig);t.rotation.x=Math.PI/2}
  const rim=mesh(new THREE.TorusGeometry(1.72,.14,6,22),band,0,1.15,0,fig);rim.rotation.x=Math.PI/2;

  /* her: round body in a plum dress with a yellow apron, sitting deep in the mortar */
  const her=new THREE.Group();her.position.y=1.2;fig.add(her);
  const dress=M(0x7d4aa8),apron=M(0x7fb2e0),skin=M(0xf2c3a0),hair=M(0xbfbac4);
  const body=ball(1.12,dress,0,.35,0,her,14,10);body.scale.set(1.05,1.05,.95);
  const ap=ball(.8,apron,0,.15,.62,her,12,8);ap.scale.set(1,1.05,.5);
  /* head with the kerchief */
  const head=new THREE.Group();head.position.set(0,1.95,.15);her.add(head);
  const HR=.95;
  ball(HR,skin,0,0,0,head,20,14);
  const face=yagaFace(THREE,HR+.012);head.add(face);
  const nose=ball(.27,M(0xec9f86),0,.02,HR+.06,head,12,9);nose.scale.set(1.15,.85,1);nose.userData.noOutline=true;      // potato nose
  ball(.06,M(0xf6d8c8),.1,.12,HR+.28,head).userData.noOutline=true;                                                  // shine on the nose
  const kMat=new THREE.MeshToonMaterial({map:dotsTex(THREE),gradientMap:toonRamp(THREE),fog});
  // the kerchief: a cap over the top, framing the face, and the back of the head down to the neck
  mesh(new THREE.SphereGeometry(HR+.07,20,12,0,Math.PI*2,0,.92),kMat,0,0,0,head).name='kerchief';
  mesh(new THREE.SphereGeometry(HR+.06,20,12,Math.PI/2+1.05,Math.PI*2-2.1,0,2.25),kMat,0,0,0,head);
  // the knot under the chin and two ends sticking out
  ball(.22,kMat,0,-.98,.55,head);
  for(const s of [-1,1]){const e=mesh(new THREE.ConeGeometry(.17,.7,6),kMat,s*.32,-1.22,.62,head);e.rotation.z=s*.9}
  // grey curls at the temples
  for(const s of [-1,1])for(const [dy,dz] of [[-.25,.45],[-.5,.32]])ball(.2,hair,s*.83,dy,dz,head,8,6);
  /* arms: the right one shakes the pestle overhead, the left one holds the broom behind */
  const shR=new THREE.Group();shR.position.set(.95,1.05,.1);her.add(shR);
  limb(V(0,0,0),V(.55,.85,.2),.22,dress,shR);limb(V(.55,.85,.2),V(.45,1.75,.25),.2,dress,shR);
  ball(.27,skin,.45,1.85,.25,shR);
  const pestle=new THREE.Group();pestle.position.set(.45,1.85,.25);shR.add(pestle);
  limb(V(0,-1.1,0),V(0,1.4,0),.13,M(0xc79a5c),pestle);
  ball(.38,M(0xc79a5c),0,1.55,0,pestle,10,8).scale.set(1,1.3,1);
  const shL=new THREE.Group();shL.position.set(-.95,1,.1);her.add(shL);
  limb(V(0,0,0),V(-.7,-.35,.45),.22,dress,shL);limb(V(-.7,-.35,.45),V(-1.15,-.9,.6),.2,dress,shL);
  ball(.26,skin,-1.15,-.9,.6,shL);
  const broom=new THREE.Group();broom.position.set(-1.15,-.9,.6);shL.add(broom);
  limb(V(0,.4,0),V(-.4,-3.4,-1.4),.1,M(0x8a5a2b),broom);
  const straw=mesh(new THREE.ConeGeometry(.6,1.6,10),M(0xdcae52),-.5,-3.9,-1.6,broom);straw.rotation.x=-.35;
  addOutlines(root,{t:.07,color:0x2a1d1a,fog});
  root.scale.setScalar(2.85);   // big enough on the horizon for her grimace to read

  let flash=2.5,boltOn=0,hopT=0;
  root.userData.update=(dt,t)=>{
    // she bounces in the mortar, now and then a big funny hop
    hopT+=dt;
    const big=(hopT%3.2)<.55?Math.sin(Math.PI*(hopT%3.2)/.55):0;
    her.position.y=1.2+Math.abs(Math.sin(t*5.2))*.22+big*.9;
    her.rotation.z=Math.sin(t*2.6)*.08;
    fig.rotation.z=Math.sin(t*1.7)*.07;fig.rotation.x=Math.sin(t*2.3)*.05;
    // shakes the pestle: quick wiggle
    shR.rotation.z=-.15+Math.sin(t*11)*.22;shR.rotation.x=Math.sin(t*5.5)*.15;
    // sweeps the trail with the broom
    shL.rotation.x=Math.sin(t*3.4)*.25;
    head.rotation.z=Math.sin(t*2.6+1)*.1;
    // lightning: one short bolt every few seconds, never a flashing screen
    if(boltOn>0){if((boltOn-=dt)<=0)bolts.forEach(b=>{b.visible=false})}
    else if((flash-=dt)<=0){flash=3+R()*3;boltOn=.16;const b=bolts[Math.floor(R()*bolts.length)];b.visible=true;b.scale.x=R()<.5?-1:1}
  };
  root.userData.parts={her,head,shR,pestle,bolts,cloud};   // W1v: the window hides the cloud
  return root;
}
