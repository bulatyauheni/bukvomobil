// F1: themes for the runner (js/runner.js). A theme is plain data plus a scenery factory:
// the engine only paints the background gradient, sets the fog and scrolls scenery items past the player.
// It never knows whether that is a sky, a road or a sea — new themes (F5) are new rows here.
//
//   bgTop, bgBottom   background gradient, top of the screen → horizon (CSS colours)
//   fog               {color, near, far} — metres from the camera; color should match bgBottom
//   light             {sky, ground, hemi, sun, sunPos:[x,y,z]} — hemisphere + one directional light, no shadows
//   track             the lanes made visible: {y, color, opacity, mark, markOpacity} — a pale strip under each lane
//                     and a little disc under every row slot, so lanes and speed read at a glance (or null)
//   scenery.count     items per graphics level [Fast, Nice, Super]
//   scenery.make(THREE, rnd) → Object3D, built once per item (share geometries and materials inside)
//   scenery.place(o, rnd, z) — put a (re)spawned item somewhere at depth z (x, y, scale, rotation)
//   scenery.speed     how fast items move relative to the rows (1 = with the world; <1 = farther away, parallax)
//                     The engine keeps every item clear of the lanes on screen (see keepClear in runner.js):
//                     place() may put it anywhere under the track, the engine moves it sideways if it would show
//                     through the lanes from the current camera.
//   views             camera presets (F1b), see VIEWS below; a theme may override any of them
//
// A view (camera preset). The engine keeps one rule for all of them: a row has a distance s along its path
// (s < 0 before the rider, 0 at the rider); lanes, rows, collecting and the result are the same in every view.
//   cam      {pos:[x,y,z], look:[x,y,z], fov, follow, fit} — the camera, rider at the origin; follow = share of
//            the rider's sideways move the camera repeats; fit (optional) = half-width in metres that must stay on
//            screen at the rider's depth (narrow screens widen the fov for it; default: the lane edges + follow shift). Every camera looks towards −z, so ← is −x on screen.
//   faces    'away' (back to the camera) | 'camera' (the face is seen)
//   from     'horizon' — rows come from −z towards the camera (world z = s);
//            'bottom'  — rows come up from the bottom edge of the screen to the rider (world z = −s)
//   spawn    metres before the rider where a row appears (from 'bottom': worked out from the bottom edge + spawnPad)
//   grow     metres over which a new row grows from nothing (rows thrown by the chaser)
//   past     metres past the rider a missed object keeps flying (shrinking over the last 2 m) before it goes
//   tail     metres past the rider where a row (and its track marks) is recycled
//   world    +1 / −1: which way the scenery drifts along z (−1: the rider flies towards the camera)
//   speed, rowGap   optional, override RUNNER_CFG
//   scale    the rider's size (a far camera needs a bigger rider to show the face)
//   headTilt head pitch, rad (+ = looks up), so the face looks at a high camera
//   glance   {every:[min,max] s, dur s, yaw rad} — the rider looks over the shoulder now and then
//   chaser   {make:(THREE) → Object3D, at:[x,y,z]} at the horizon behind the rider; null = none. W1: a location's
//            chaser (start opts.chaser) takes this place; the view's own is the placeholder.
//            The object may have userData.update(dt, t) for its own animation.
//
// V1 adds optional theme fields (the skyTale theme uses them; sky has none and looks as in F1b):
//   hero     'classic' (default) | 'tale' — see js/runner-hero.js
//   layers   the layered backdrop instead of the bgTop/bgBottom gradient — see js/runner-backdrop.js
//   gold     true: stars (and F2 letters) are toon gold with a dark outline (js/runner-toon.js)
//   bloom    {strength, radius, threshold} — glow on the Nice and Super graphics levels; null/absent = never

// the pursuer placeholder: a dark storm cloud low over the horizon (no fog: it is far but must read dark)
function stormCloud(THREE){
  const g=new THREE.Group(),geo=new THREE.SphereGeometry(1,10,7);
  const mats=[0x2e3340,0x3a3f4d,0x262a35].map(c=>new THREE.MeshLambertMaterial({color:c,fog:false}));
  const B=[[0,0,0,7],[-7,-1,1,5.5],[7,-1,1,5.5],[-3.5,3,0,5],[4,3.2,-1,4.8],[-12,-2.5,2,3.6],[12,-2.5,2,3.6]];   // [x,y,z,r]
  B.forEach(([x,y,z,r],i)=>{const m=new THREE.Mesh(geo,mats[i%3]);m.position.set(x,y,z);m.scale.set(r*1.25,r*.8,r);g.add(m)});
  // two pale eyes, so it reads as someone, not weather
  const eye=new THREE.MeshBasicMaterial({color:0xfff2a8,fog:false});
  for(const s of [-1,1]){const e=new THREE.Mesh(geo,eye);e.position.set(s*2.6,.8,6.9);e.scale.set(1.1,.6,.4);g.add(e)}
  return g;
}

import {artTexture,PUFFS} from './runner-backdrop.js?v=dev';

export const VIEWS={
  // as in F1: the camera behind and above, the rider's back to us, rows out of the fog
  behind:{cam:{pos:[0,5,9.5],look:[0,.6,-16],fov:58,follow:.4},faces:'away',from:'horizon',spawn:76,grow:0,past:1.5,tail:12.5,world:1,headTilt:0,glance:null,chaser:null},
  // run away: the rider rushes at us, the chaser looms on the horizon behind and throws rows past the rider.
  // The camera stays put (follow 0): the rider is ≈ 25% of the screen height, the horizon with the chaser ≈ 40% from the top.
  flee:{cam:{pos:[0,5.5,9.3],look:[0,4.33,0],fov:58,follow:0,fit:3.9},faces:'camera',from:'horizon',spawn:92,grow:10,past:5.5,tail:10.5,world:-1,headTilt:.1,
    glance:{every:[4,7],dur:.7,yaw:.95},
    chaser:{make:stormCloud,at:[0,5,-100]}},
  // charge: the camera high in front, looking steeply down; rows come up from the bottom edge to the rider.
  // From the bottom edge to the rider is ≈ 20 m, so the speed is low (≥ 3 s); the narrow fov and a bigger
  // rider keep the face readable from that far. A faster charge needs a higher, farther camera and a smaller face:
  // speed 10 → pos [0,29,54] look [0,-7.2,0]; 12 → pos [0,35,64] look [0,-9.46,0] (see docs/ARCHITECTURE.md).
  charge:{cam:{pos:[0,18,33],look:[0,-2.77,0],fov:40,follow:.3},faces:'camera',from:'bottom',spawnPad:2,grow:0,past:6,tail:40,world:-1,
    speed:6,rowGap:5.1,scale:1.6,headTilt:.42,glance:null,chaser:null},
};

export const RUNNER_THEMES={
  sky:{
    bgTop:'#3f8fe0',bgBottom:'#cfe6f7',
    fog:{color:0xcfe6f7,near:45,far:110},
    track:{y:-.5,color:0xffffff,opacity:.16,mark:0xfff3b0,markOpacity:.55},
    light:{sky:0xffffff,ground:0x9aa6b4,hemi:.85,sun:0xfff3d6,sunI:.75,sunPos:[-6,12,6]},
    views:VIEWS,
    scenery:{
      count:[14,22,32],
      speed:.8,
      // a grey cloud lump: 5 low-poly balls in one group
      make(THREE,rnd){
        if(!this._geo){
          this._geo=new THREE.SphereGeometry(1,9,6);
          this._mats=[0x9ea8b3,0x8f99a5,0xaeb6bf].map(c=>new THREE.MeshLambertMaterial({color:c,flatShading:true}));
        }
        const g=new THREE.Group(),m=this._mats[Math.floor(rnd()*3)];
        for(let i=0;i<5;i++){
          const b=new THREE.Mesh(this._geo,m),s=1.4+rnd()*1.6;
          b.scale.set(s*1.3,s*.75,s);b.position.set((i-2)*2.2+rnd()*.8,rnd()*1.2,rnd()*2-1);g.add(b);
        }
        return g;
      },
      // below the rider (the ground is never seen) and spread to the sides
      place(o,rnd,z){
        const side=rnd()<.5?-1:1,wide=rnd()<.35;
        o.position.set(side*(wide?16+rnd()*40:rnd()*30),wide?-10-rnd()*8:-18-rnd()*8,z);   // under the lanes; the engine keeps them off the lanes
        const s=.9+rnd()*1.1;o.scale.set(s,s,s);o.rotation.y=rnd()*Math.PI;
      },
    },
  },

  /* V1: the fairy-tale sky — warm light, golden haze, fluffy clouds, fields and a river far below,
     a toon kid with a scarf, gold stars with a dark outline. Who chases in flee is the location's (W1). */
  skyTale:{
    bgTop:'#4f8fd8',bgBottom:'#cfc0a2',
    fog:{color:0xcfc0a2,near:45,far:110},
    // the lanes: three glowing ribbons of soft cloud (the painted 'trail'), flowing with the rows; glow > 1 shines under bloom
    track:{y:-.5,color:0xffffff,opacity:.85,mark:0xffd24a,markOpacity:.75,tex:'trail',tile:16,width:2.3,glow:[1.07,1.03,.9]},
    light:{sky:0xfff1dc,ground:0x8fa3c8,hemi:.5,sun:0xffe2b4,sunI:.72,sunPos:[5,12,8]},
    hero:'tale',gold:true,
    // only what is brighter than the threshold glows: the sun, gold, lightning; clouds stay just under it
    // HDR (WebGL2): only colours above white glow (hdrThreshold); without float buffers the old threshold on the clamped picture
    bloom:{strength:.4,radius:.3,threshold:.93,hdrThreshold:1},
    layers:{dir:'assets/runner/skyTale/',haze:0xcfc0a2,list:[
      {name:'sky',kind:'background'},
      // the ground reaches far towards the horizon; the haze never hides it fully (hazeMax), so no blank band
      {name:'ground',kind:'floor',y:-120,z:-700,size:[5000,1600],tile:[420,840],speed:.12,haze:[100,1450],hazeMax:.85,alpha:false,order:-4},
      // the horizon bank sits low and see-through, so no white wall stands in the middle of the screen
      {name:'horizon',kind:'wall',z:-1480,y:[-1000,-60],w:7400,tile:3700,speed:.001,opacity:.85,order:-3},
      {name:'clouds-far',kind:'floor',y:-32,z:-110,size:[700,420],tile:[180,180],speed:.3,haze:[90,300],clear:true,opacity:.75,order:-2},
      {name:'clouds-near',kind:'floor',y:-15,z:-90,size:[500,380],tile:[120,120],speed:.6,haze:[60,230],clear:true,opacity:.8,order:-1},
    ]},
    views:VIEWS,   // W1: who chases comes from the location (flight.chaser); the storm cloud is only a placeholder
    scenery:{
      count:[10,20,30],
      speed:.8,
      // a cloud: one whole-cloud sprite (PUFFS: pictures from layers.json, else the painted puff), sometimes two
      // slightly overlapping; every sprite has the 512×320 cell's aspect, so its size never depends on the picture
      make(THREE,rnd){
        if(!this._mats)this._mats=PUFFS.map(n=>new THREE.SpriteMaterial({map:artTexture(THREE,n),transparent:true,depthWrite:false}));
        const g=new THREE.Group(),n=rnd()<.3?2:1;let r=0,lo=0,hi=0;
        for(let i=0;i<n;i++){
          const sp=new THREE.Sprite(this._mats[Math.floor(rnd()*this._mats.length)]),w=11+rnd()*7;sp.scale.set(w,w*.625,1);
          sp.position.set((i-(n-1)/2)*w*.55+(rnd()-.5)*2,rnd()*1.5,rnd()*2-1);g.add(sp);
          r=Math.max(r,Math.abs(sp.position.x)+w/2,Math.abs(sp.position.z)+w/2);
          lo=Math.min(lo,sp.position.y-w/2);hi=Math.max(hi,sp.position.y+w/2);
        }
        // bounds for keepClear: a camera-facing sprite tilts with the camera, so count its full size every way
        g.userData.b={r,lo,hi};
        return g;
      },
      place(o,rnd,z){
        const side=rnd()<.5?-1:1,wide=rnd()<.35;
        o.position.set(side*(wide?16+rnd()*40:rnd()*30),wide?-9-rnd()*8:-17-rnd()*8,z);
        const s=.8+rnd()*.9;o.scale.set(s,s,s);
      },
    },
  },
};
