// S1.2: a glowing dotted trail on the ground from the car to the letter to find.
// ctx: THREE, scene, gnd(x,z), hgt(x,z), terrain {size,seg} of the ground mesh, waterY, color (optional),
//      targetLetter() -> letter or null,
//      getters: active (find mode, running, target set), car, time.
export function createTrail(ctx){
  const {THREE,scene,gnd,hgt}=ctx;
  const N=28,             // drops in the trail
    START=4,              // first drop, metres from the car toward the letter
    STEP=4.5,             // max spacing, so the trail covers ~125 m
    FADE=5,               // drops fade out over the last metres before the letter
    STOP=1.2,             // no drops closer than this to the letter
    LIFT=.4,              // height above the ground
    RECALC=.2;            // path recompute period, s (5 Hz)
  const COLOR=ctx.color??0xffb627;

  const geo=new THREE.SphereGeometry(.55,10,6);geo.scale(1,.55,1);
  const mat=new THREE.MeshBasicMaterial({color:COLOR});
  const mesh=new THREE.InstancedMesh(geo,mat,N);
  mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=1;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  const pos=new Float32Array(N*3),fade=new Float32Array(N),m4=new THREE.Matrix4(),v3=new THREE.Vector3(),s3=new THREE.Vector3(),q=new THREE.Quaternion();
  let enabled=true,n=0,t=RECALC,dx=0,dz=0,tx=0,tz=0;

  // The ground mesh is a grid of triangles with hgt() at the vertices; inside a cell it can lie
  // above hgt() (hollows), so drops sit on whichever is higher: the drawn triangle or gnd().
  const SZ=ctx.terrain.size,SEG=ctx.terrain.seg,CELL=SZ/SEG;
  function meshY(x,z){
    const gx=(x+SZ/2)/CELL,gz=(z+SZ/2)/CELL,ix=Math.floor(gx),iz=Math.floor(gz),u=gx-ix,v=gz-iz;
    const x0=ix*CELL-SZ/2,z0=iz*CELL-SZ/2;
    const hb=hgt(x0,z0+CELL),hd=hgt(x0+CELL,z0); // PlaneGeometry splits each cell along b-d
    if(u+v<=1){const ha=hgt(x0,z0);return ha+u*(hd-ha)+v*(hb-ha)}
    const hc=hgt(x0+CELL,z0+CELL);return hc+(1-u)*(hb-hc)+(1-v)*(hd-hc);
  }
  // straight line along the ground; each drop sits on the terrain, so the trail follows hills
  function recalc(){
    const L=ctx.targetLetter(),car=ctx.car;n=0;if(!L)return;
    tx=L.x;tz=L.z;
    const ex=tx-car.x,ez=tz-car.z,dist=Math.hypot(ex,ez);
    if(dist<START+STOP)return;
    dx=ex/dist;dz=ez/dist;
    const step=Math.min(STEP,(dist-START-STOP)/(N-1));
    for(let i=0;i<N;i++){
      const s=START+i*step,left=dist-s;if(left<STOP)break;
      const x=car.x+dx*s,z=car.z+dz*s;
      pos[n*3]=x;pos[n*3+1]=Math.max(gnd(x,z),meshY(x,z),ctx.waterY)+LIFT;pos[n*3+2]=z;
      fade[n]=Math.min(1,Math.max(0,(left-STOP)/(FADE-STOP)));
      n++;
    }
  }

  function update(dt){
    const on=enabled&&ctx.active;
    if(!on){if(mesh.visible){mesh.visible=false;n=0}t=RECALC;return}
    t+=dt;if(t>=RECALC){t=0;recalc()}
    const car=ctx.car,time=ctx.time;let k=0;
    for(let i=0;i<n;i++){
      const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2];
      if((x-car.x)*dx+(z-car.z)*dz<2)continue; // the car has already driven past this drop
      // a wave of bigger drops runs toward the letter
      const w=Math.max(0,Math.sin(time*5-i*.55));
      const sc=(.75+.55*w*w)*fade[i];if(sc<.02)continue;
      v3.set(x,y+.12*w,z);s3.set(sc,sc,sc);m4.compose(v3,q,s3);mesh.setMatrixAt(k++,m4);
    }
    mesh.count=k;mesh.visible=k>0;mesh.instanceMatrix.needsUpdate=true;
  }

  return {
    update,
    setEnabled(b){enabled=!!b;if(!enabled){mesh.visible=false;n=0}t=RECALC},
    get enabled(){return enabled},
    mat,
    // for tests: drops in the order car -> letter, plus the letter position
    info(){
      const pts=[];for(let i=0;i<n;i++)pts.push([pos[i*3],pos[i*3+1],pos[i*3+2]]);
      return {visible:mesh.visible,n:mesh.visible?mesh.count:0,pts,tx,tz};
    },
  };
}
