// W1: worn things — what a child won in a location's shop goes on the hero of the flight and rides on the island car.
// Every thing is a model of its location (js/locations/<id>-models.js, wear.<name>): {slot, make(THREE, a), car?, covers?}.
// The hero (js/runner-hero.js) says where each slot is: hero.anchors = {head, back, behind, broom, k}. One thing per slot;
// a later one in the list wins its slot. The car (index.html makeCar) only gets things with a `car` size, on its roof.
//
// createWear(ctx): ctx.THREE
//   hero(h, list)   dress the flight hero h with list = [{key, model}] (key: '<location>/<item>'), the old things go
//   car(R, list)    the same for the island car R = {g, body}: things with model.car sit on the roof
//   update(dt, t)   the animations of what is worn (the runner calls hero.wornUpdate itself, see below); the car's
//                   roof is measured again now and then (a robot stands up and gets taller)
//   info()          what is worn now: {hero:[keys], car:[keys]} (tests)

export function createWear(ctx){
  const {THREE}=ctx;
  const made=new Map();     // hero or car → {list key, objects}
  const box=new THREE.Box3(),inv=new THREE.Matrix4(),v=new THREE.Vector3();
  let car=null,carT=0,roofY=0;

  const sig=list=>list.map(w=>w.key).join(',');
  function clear(owner){
    const m=made.get(owner);if(!m)return;
    for(const o of m.objs)if(o.parent)o.parent.remove(o);
    made.delete(owner);
  }

  function hero(h,list){
    if(!h)return;
    list=list||[];
    const old=made.get(h);if(old&&old.sig===sig(list))return;
    clear(h);
    const A=h.anchors||{},bySlot=new Map();
    for(const w of list)if(w.model&&A[w.model.slot])bySlot.set(w.model.slot,w);
    const objs=[],ups=[];
    for(const [slot,w] of bySlot){
      const a=A[slot],k=A.k||1;
      const o=w.model.make(THREE,{...a,k});o.name='worn:'+w.key;
      if(slot!=='broom')o.scale.multiplyScalar(k);   // the broom thing is made to the anchor's own numbers
      o.position.set(...a.pos);a.parent.add(o);objs.push(o);
      if(o.userData.update)ups.push(o.userData.update);
    }
    h.hatCovered=[...bySlot.values()].some(w=>w.model.covers==='hat');
    h.worn=[...bySlot.values()].map(w=>w.key);
    h.wornUpdate=ups.length?(dt,t)=>ups.forEach(f=>f(dt,t)):null;
    made.set(h,{sig:sig(list),objs});
  }

  /* the top of the car body in the car's own frame (its rotation and position undone) */
  function roof(R){
    R.g.updateMatrixWorld(true);inv.copy(R.g.matrixWorld).invert();box.makeEmpty();
    // what is worn is not part of the car: it would lift itself higher at every measure
    (function walk(o){
      if(o.name.startsWith('worn:')||!o.visible)return;
      if(o.isMesh){
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
        const b=o.geometry.boundingBox;
        for(let i=0;i<8;i++){v.set(i&1?b.max.x:b.min.x,i&2?b.max.y:b.min.y,i&4?b.max.z:b.min.z).applyMatrix4(o.matrixWorld).applyMatrix4(inv);if(Math.abs(v.x)<.9)box.expandByPoint(v)}
      }
      o.children.forEach(walk);
    })(R.body);
    return box.isEmpty()?2:box.max.y;
  }
  function carDress(R,list){
    if(!R)return;
    list=(list||[]).filter(w=>w.model&&w.model.car);
    const old=made.get(R);if(old&&old.sig===sig(list)&&car===R)return;
    if(car&&car!==R)clear(car);
    clear(R);car=R;
    const objs=[];
    roofY=roof(R);
    list.forEach((w,i)=>{
      const o=w.model.make(THREE,{k:1});o.name='worn:'+w.key;o.scale.multiplyScalar(w.model.car.scale||1);
      o.position.set((i-(list.length-1)/2)*.9,roofY,0);o.rotation.y=Math.PI;   // the car's nose is +z, things look ahead (−z)
      R.body.add(o);objs.push(o);
    });
    made.set(R,{sig:sig(list),objs,keys:list.map(w=>w.key)});carT=0;
  }
  function update(dt,t){
    const m=car&&made.get(car);if(!m||!m.objs.length)return;
    for(const o of m.objs)if(o.userData.update)o.userData.update(dt,t);
    if((carT+=dt)>.3){carT=0;roofY=roof(car)}
    for(const o of m.objs)o.position.y+=(roofY-o.position.y)*Math.min(1,dt*6);
  }
  function info(){
    const c=car&&made.get(car);
    return {car:c?c.keys:[],carRoof:+roofY.toFixed(2)};
  }
  return {hero,car:carDress,update,info};
}
