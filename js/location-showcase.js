// W1v: the stage of a location's window — the hero of the flight on a cloud, in what it wears, turning slowly from side
// to side; the host (the location's chaser model) peeks from behind and sways while it speaks.
// Its own small WebGLRenderer on a canvas inside the window (alpha: the window's CSS sky shows through). The island is
// paused and not drawn while the window is open, so this is all the GPU does then. The renderer is made once and kept.
//
// createShowcase(ctx): ctx = {THREE, wear (js/wear.js), gfx() → 0 fast | 1 nice | 2 super, talking() → the host speaks}
//   open(el, {theme, hostModel(THREE) → Object3D | null, worn:[{key, model}]})   el: where the canvas goes
//   dress(worn)   put these things on (a change makes the hero glad)     close()   stop drawing
//   update(dt)    the turn, the sway, the hero's scarf and face          render()  draw a frame (sized to el)
//   info()        for tests: {on, worn:[keys], host, talk, pr}

import {HEROES} from './runner-hero.js?v=dev';
import {RUNNER_THEMES} from './runner-themes.js?v=dev';
import {toonMat} from './runner-toon.js?v=dev';

export const SHOW_CFG={
  turn:.55,      // rad: the hero turns this far to each side
  turnT:14,      // s: one turn there and back
  host:{h:2.5,at:[-1.95,-1.35,1.2],turn:2.75},   // the host: height, place (on screen right of the hero, behind its cloud), facing us and the hero
  fov:30,cam:[0,.95,-7.4],look:[.25,.45,0],
};

export function createShowcase(ctx){
  const {THREE}=ctx,C=SHOW_CFG;
  let R=null,scene=null,cam=null,turn=null,hero=null,host=null,hostOf=null,el=null,on=false,t=0,talk=0,glad=0,pr=1;
  const heroes={};

  function setup(){
    if(R)return;
    R=new THREE.WebGLRenderer({antialias:true,alpha:true});R.setClearColor(0x000000,0);
    R.domElement.className='stageCv';
    scene=new THREE.Scene();
    cam=new THREE.PerspectiveCamera(C.fov,1,.1,60);cam.position.set(...C.cam);cam.lookAt(...C.look);
    scene.add(new THREE.HemisphereLight(0xfff1dc,0x8fa3c8,.55));
    const sun=new THREE.DirectionalLight(0xffe2b4,.75);sun.position.set(-5,10,-8);scene.add(sun);
    // the cloud the hero sits on: soft white puffs, flattened
    const cloud=new THREE.Group(),m=toonMat(THREE,0xffffff,{fog:false});
    for(const [x,y,z,r] of [[0,0,0,.95],[-.9,-.1,.2,.7],[.9,-.12,.15,.72],[-.45,.18,-.35,.6],[.5,.15,-.4,.62],[-1.5,-.2,.1,.45],[1.5,-.22,.05,.48],[0,-.15,.6,.6]]){
      const b=new THREE.Mesh(new THREE.SphereGeometry(r,16,10),m);b.position.set(x,y,z);b.scale.y=.55;cloud.add(b);
    }
    cloud.position.y=-.95;scene.add(cloud);
    turn=new THREE.Group();scene.add(turn);
  }
  function heroFor(theme){
    const kind=(RUNNER_THEMES[theme]||{}).hero||'classic',k=HEROES[kind]?kind:'classic';
    return heroes[k]||(heroes[k]=HEROES[k](THREE));
  }

  function open(where,o){
    setup();el=where;on=true;t=0;talk=0;glad=0;
    if(el&&R.domElement.parentNode!==el)el.appendChild(R.domElement);
    const h=heroFor(o.theme);
    if(hero!==h){if(hero)turn.remove(hero.group);hero=h;turn.add(h.group);h.group.position.set(0,0,0);h.pose.rotation.set(0,0,0)}
    // the host: made once per model maker; the storm cloud and the lightning of the flight stay away
    if(hostOf!==o.hostModel){
      if(host)scene.remove(host);host=null;hostOf=o.hostModel||null;
      if(hostOf){
        const m=hostOf(THREE),P=m.userData.parts||{};
        if(P.cloud)P.cloud.visible=false;(P.bolts||[]).forEach(b=>{b.visible=false});
        const box=new THREE.Box3().setFromObject(P.cloud?m.children.find(c=>c!==P.cloud)||m:m),hgt=Math.max(.1,box.max.y-box.min.y);
        host=new THREE.Group();m.scale.setScalar(C.host.h/hgt);m.position.y=-box.min.y*C.host.h/hgt;host.add(m);
        host.position.set(...C.host.at);host.rotation.y=C.host.turn;host.userData.inner=m;scene.add(host);
      }
    }
    if(host)host.visible=true;
    ctx.wear.hero(hero,o.worn||[]);
    if(hero.face)hero.face.setBase('neutral',true);
  }
  function dress(worn){
    if(!hero)return;
    const was=(hero.worn||[]).join();ctx.wear.hero(hero,worn||[]);
    if((hero.worn||[]).join()!==was&&hero.face){hero.face.set('joy');glad=1.2}
  }
  function update(dt){
    if(!on||!hero)return;
    t+=dt;
    const lite=ctx.gfx()===0;
    turn.rotation.y=Math.sin(t*2*Math.PI/C.turnT)*C.turn;
    hero.group.position.y=lite?0:Math.sin(t*1.3)*.05;
    if(hero.update)hero.update(dt,{dist:t*.6,vx:0,speed:0,flying:false,now:t});
    if(hero.face)hero.face.update(dt);
    if(hero.wornUpdate)hero.wornUpdate(dt,t);
    if(glad>0)glad-=dt;
    // the host sways while it speaks (not on «Fast»)
    const want=!lite&&ctx.talking&&ctx.talking()?1:0;talk+=(want-talk)*Math.min(1,dt*5);
    if(host){
      const P=host.userData.inner.userData.parts||{};
      host.rotation.z=Math.sin(t*4.2)*.07*talk;host.position.y=C.host.at[1]+Math.abs(Math.sin(t*4.2))*.06*talk;
      if(P.head)P.head.rotation.z=Math.sin(t*6.5)*.14*talk;
    }
  }
  function render(){
    if(!on||!R||!el)return;
    const w=el.clientWidth|0,h=el.clientHeight|0;if(!w||!h)return;
    const want=ctx.gfx()===0?1:Math.min(2,window.devicePixelRatio||1);
    if(want!==pr){pr=want;R.setPixelRatio(pr)}
    const c=R.domElement;if(c.width!==Math.round(w*pr)||c.height!==Math.round(h*pr))R.setSize(w,h,false);
    cam.aspect=w/h;cam.updateProjectionMatrix();
    R.render(scene,cam);
  }
  function close(){on=false;el=null;if(R&&R.domElement.parentNode)R.domElement.parentNode.removeChild(R.domElement)}
  return {open,dress,update,render,close,
    info:()=>({on,worn:hero&&hero.worn?hero.worn.slice():[],host:!!host&&on,talk:+talk.toFixed(2),pr})};
}
