// F1b: the rider's face — a cap on the front of the head, painted on a small canvas (CanvasTexture).
// An emotion is one row of numbers in EMOTIONS; the face eases from one to another, so a new emotion
// (F2 "oops!", F3 "fear") is one more row here, no drawing code.
// F6 swaps the painted face for the camera: face.setVideo(videoElement) / face.setVideo(null) to go back.
//
//   eye     eye height: 1 = round, <1 squint, >1 wide open
//   arc     0 = open eyes, 1 = happy arcs ("^ ^")
//   pupil   size of the dark pupil inside an open eye (0.5..1.3)
//   brow    brow tilt: +1 inner ends down (cross), −1 inner ends up (worried)
//   browUp  how high the brows sit (0..1)
//   smile   mouth curve: +1 big smile, 0 flat, −1 frown
//   open    mouth opening 0..1 (an "o" when smile ≈ 0)
//   wide    mouth width (≈ 0.6..1.4)
//   blush   cheek colour 0..1
//   hop     the runner makes the rider jump this high (m) when the emotion starts
//   hold    seconds before it goes back to the base emotion (0 = stays)
export const EMOTIONS={
  neutral:{eye:1,  arc:0,  pupil:1,  brow:0,  browUp:.2, smile:.35,open:0,  wide:.9, blush:.35,hop:0,  hold:0},
  joy:    {eye:1,  arc:1,  pupil:1,  brow:-.2,browUp:.6, smile:1,  open:.55,wide:1.2,blush:.85,hop:.35,hold:1.2},
  proud:  {eye:.7, arc:1,  pupil:1,  brow:.3, browUp:.75,smile:.8, open:0,  wide:1.3,blush:.6, hop:0,  hold:0},
  oops:   {eye:1.35,arc:0, pupil:.6, brow:-1, browUp:1,  smile:-.15,open:.7,wide:.65,blush:.7, hop:.18,hold:1.1},   // F2: a wrong letter
};
const KEYS=['eye','arc','pupil','brow','browUp','smile','open','wide','blush'];
const EASE=.08;          // seconds: time constant of the blend (≈ 0.25 s to settle)
const SKIN='#f2c29b';

/* The cap covers the front of the head sphere (radius r, centre at the given y) from just under the hat
   to the chin. u grows to the viewer's right, v from the top: the canvas is not mirrored. */
export const FACE_CAP={phi:2.2,theta0:1.2,theta:1.65};

/* opts.ramp (V1): a toon light ramp — the face is shaded in steps like a toon head; default Lambert */
export function createFace(THREE,r,opts={}){
  const S=128,cv=document.createElement('canvas');cv.width=cv.height=S;
  const g=cv.getContext('2d');
  const tex=new THREE.CanvasTexture(cv);
  const mat=opts.ramp?new THREE.MeshToonMaterial({map:tex,gradientMap:opts.ramp}):new THREE.MeshLambertMaterial({map:tex});
  const C=FACE_CAP;
  // nose is −z: phi = 3π/2 points there in SphereGeometry
  const geo=new THREE.SphereGeometry(r,24,16,1.5*Math.PI-C.phi/2,C.phi,C.theta0,C.theta);
  const mesh=new THREE.Mesh(geo,mat);mesh.name='face';
  const cur={...EMOTIONS.neutral},to={...EMOTIONS.neutral};
  let base='neutral',now='neutral',left=0,dirty=true,video=null;

  // canvas coordinates of a point given in head angles: a (rad, + to the viewer's right), b (rad below the equator)
  const U=a=>(.5+a/C.phi)*S,V=b=>(Math.PI/2+b-C.theta0)/C.theta*S;
  function draw(){
    const p=cur;
    g.fillStyle=SKIN;g.fillRect(0,0,S,S);
    const ey=V(-.06),ex=.36,er=S*.055;
    // cheeks
    if(p.blush>.01){g.fillStyle=`rgba(242,120,120,${(.55*p.blush).toFixed(3)})`;for(const s of [-1,1]){g.beginPath();g.ellipse(U(s*.6),V(.22),er*1.5,er*.9,0,0,7);g.fill()}}
    g.lineCap='round';g.lineJoin='round';
    for(const s of [-1,1]){
      const x=U(s*ex);
      // open eye: a dark oval with a highlight; fades into a happy arc
      const h=er*1.25*p.eye*(1-p.arc*.85);
      if(p.arc<.98&&h>.5){
        g.globalAlpha=1-p.arc;
        g.fillStyle='#fff';g.beginPath();g.ellipse(x,ey,er*1.05,Math.max(.5,h*1.1),0,0,7);g.fill();
        g.fillStyle='#2a2320';g.beginPath();g.ellipse(x,ey+h*.08,er*.72*p.pupil,Math.max(.5,Math.min(h*1.02,er*.95*p.pupil)),0,0,7);g.fill();
        g.fillStyle='#fff';g.beginPath();g.arc(x+er*.25,ey-h*.3,er*.22,0,7);g.fill();
        g.globalAlpha=1;
      }
      if(p.arc>.02){
        g.globalAlpha=p.arc;g.strokeStyle='#2a2320';g.lineWidth=S*.03;
        g.beginPath();g.arc(x,ey+er*.45,er*.95,Math.PI*1.12,Math.PI*1.88);g.stroke();
        g.globalAlpha=1;
      }
      // brow
      const by=ey-er*(1.9+p.browUp*1.1),tilt=p.brow*er*.6;
      g.strokeStyle='#7a4a2a';g.lineWidth=S*.028;
      g.beginPath();g.moveTo(x-s*er*1.05,by-tilt*.2);g.quadraticCurveTo(x,by-er*.35,x+s*er*1.05,by+tilt);g.stroke();
    }
    // mouth: a curved line; opened, the upper lip flattens and the lower one drops, with a tongue inside
    const my=V(.42),mw=S*.13*p.wide,c=p.smile*S*.09,o=p.open*S*.11,yc=my-c*.35;
    const lips=()=>{g.beginPath();g.moveTo(64-mw,yc);g.quadraticCurveTo(64,my+c*(1-p.open*.8),64+mw,yc);if(o>.5)g.quadraticCurveTo(64,my+c+o*2,64-mw,yc)};
    if(o>.5){
      lips();g.fillStyle='#8a3328';g.fill();
      g.save();lips();g.clip();g.fillStyle='#e8737a';g.beginPath();g.ellipse(64,my+c*.35+o*1.05,mw*.5,o*.55,0,0,7);g.fill();g.restore();
    }
    g.strokeStyle='#8a3328';g.lineWidth=S*.026;lips();g.stroke();
    tex.needsUpdate=true;
  }

  /* set(name): show an emotion now. With hold > 0 it goes back to the base emotion afterwards.
     setBase(name): shows it now and rests in it (neutral in flight, proud on the result screen). */
  function set(name){
    const e=EMOTIONS[name];if(!e)return null;
    now=name;Object.assign(to,e);left=e.hold||0;
    return e;
  }
  function setBase(name,instant){
    base=name;set(name);
    if(instant){left=0;Object.assign(cur,EMOTIONS[name]);dirty=true}
  }
  function update(dt){
    if(left>0&&(left-=dt)<=0){left=0;set(base)}
    const k=1-Math.exp(-dt/EASE);let moved=false;
    for(const q of KEYS){const d=to[q]-cur[q];if(Math.abs(d)>.002){cur[q]+=d*k;moved=true}else if(d){cur[q]=to[q];moved=true}}
    if((moved||dirty)&&!video){draw();dirty=false}
  }
  function setVideo(el){
    if(video){video.dispose();video=null}
    if(el){video=new THREE.VideoTexture(el);mat.map=video}
    else{mat.map=tex;dirty=true}
    mat.needsUpdate=true;
  }
  draw();
  return {mesh,set,setBase,update,setVideo,
    get emotion(){return now},get base(){return base},get texture(){return video||tex},canvas:cv};
}
