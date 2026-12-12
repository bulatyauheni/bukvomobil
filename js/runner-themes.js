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

export const RUNNER_THEMES={
  sky:{
    bgTop:'#3f8fe0',bgBottom:'#cfe6f7',
    fog:{color:0xcfe6f7,near:45,far:110},
    track:{y:-.5,color:0xffffff,opacity:.16,mark:0xfff3b0,markOpacity:.55},
    light:{sky:0xffffff,ground:0x9aa6b4,hemi:.85,sun:0xfff3d6,sunI:.75,sunPos:[-6,12,6]},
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
        o.position.set(wide?side*(16+rnd()*30):(rnd()*2-1)*14,wide?-10-rnd()*8:-18-rnd()*8,z);   // under the lanes: deeper, so they never cover the track
        const s=.9+rnd()*1.1;o.scale.set(s,s,s);o.rotation.y=rnd()*Math.PI;
      },
    },
  },
};
