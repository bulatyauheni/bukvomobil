// F2: a 3D letter for the flight — the same face as the island's letter cubes (Nunito 900, falling back
// to Arial Black), printed, no serifs. The glyph is drawn on a small canvas, its outline traced
// (marching squares, then simplified), and the outline extruded. A second, wider trace (the glyph with a
// thick stroke) sits just behind it as a dark rim of even width, so the letter reads on light clouds
// (the rim) and on the dark storm cloud (the light body) alike, in every view and both themes.
// Geometry is cached per letter; meshes only swap geometry (dress), so a row slot is built once.

import {toonRamp} from './runner-toon.js?v=dev';

export const GLYPH={
  font:"900 100px Nunito, 'Arial Black', sans-serif",
  px:128,          // canvas size
  base:96,         // baseline on the canvas, px
  cap:72,          // cap height of the face at 100 px, px (the centre of a capital sits cap/2 above the baseline)
  height:1.7,      // cap height in the world, m
  depth:.34,       // body thickness, m
  rim:9,           // rim width on the canvas, px (≈ 0.21 m)
  fill:0xfff3d2,   // light body
  edge:0x2a1a10,   // dark rim
};
const TOL=.7;      // simplification tolerance, px

/* marching squares over the alpha mask: closed loops of points in canvas px */
function trace(a,W,H){
  const at=(x,y)=>x<0||y<0||x>=W||y>=H?0:a[y*W+x];
  const ins=(x,y)=>at(x,y)>=.5;
  // an edge id: horizontal h(x,y) between grid points (x,y)-(x+1,y), vertical v(x,y) between (x,y)-(x,y+1)
  const pt={},adj={};
  const hE=(x,y)=>{const k='h'+x+','+y;if(!pt[k]){const p=at(x,y),q=at(x+1,y),t=(.5-p)/((q-p)||1e-6);pt[k]=[x+Math.max(0,Math.min(1,t)),y]}return k};
  const vE=(x,y)=>{const k='v'+x+','+y;if(!pt[k]){const p=at(x,y),q=at(x,y+1),t=(.5-p)/((q-p)||1e-6);pt[k]=[x,y+Math.max(0,Math.min(1,t))]}return k};
  const link=(e1,e2)=>{(adj[e1]||(adj[e1]=[])).push(e2);(adj[e2]||(adj[e2]=[])).push(e1)};
  for(let y=-1;y<H;y++)for(let x=-1;x<W;x++){
    const c=(ins(x,y)?8:0)|(ins(x+1,y)?4:0)|(ins(x+1,y+1)?2:0)|(ins(x,y+1)?1:0);
    if(!c||c===15)continue;
    const T=()=>hE(x,y),R=()=>vE(x+1,y),B=()=>hE(x,y+1),L=()=>vE(x,y);
    switch(c){
      case 1:case 14:link(L(),B());break;
      case 2:case 13:link(B(),R());break;
      case 3:case 12:link(L(),R());break;
      case 4:case 11:link(T(),R());break;
      case 6:case 9:link(T(),B());break;
      case 7:case 8:link(T(),L());break;
      case 5:link(T(),R());link(L(),B());break;      // saddles: keep the two corners apart
      case 10:link(T(),L());link(B(),R());break;
    }
  }
  const seen=new Set(),loops=[];
  for(const k in adj){
    if(seen.has(k))continue;
    const loop=[];let cur=k,prev=null;
    while(cur&&!seen.has(cur)){seen.add(cur);loop.push(pt[cur]);const n=adj[cur].find(e=>e!==prev&&!seen.has(e));prev=cur;cur=n}
    if(loop.length>=6)loops.push(loop);
  }
  return loops;
}
/* Douglas–Peucker on a closed loop */
function simplify(p,tol){
  if(p.length<8)return p;
  const keep=new Uint8Array(p.length);keep[0]=1;
  // split at the point farthest from the first one, so the loop becomes two open runs
  let far=0,fd=-1;for(let i=1;i<p.length;i++){const d=(p[i][0]-p[0][0])**2+(p[i][1]-p[0][1])**2;if(d>fd){fd=d;far=i}}
  keep[far]=1;
  const run=(i,j)=>{
    const [ax,ay]=p[i],[bx,by]=p[j%p.length],dx=bx-ax,dy=by-ay,L=Math.hypot(dx,dy)||1e-6;
    let m=-1,md=0;for(let k=i+1;k<j;k++){const d=Math.abs((p[k][0]-ax)*dy-(p[k][1]-ay)*dx)/L;if(d>md){md=d;m=k}}
    if(md>tol){keep[m]=1;run(i,m);run(m,j)}
  };
  run(0,far);run(far,p.length);
  return p.filter((_,i)=>keep[i]);
}
const area=p=>{let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1]}return s/2};
function inside(q,p){
  let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const a=p[i],b=p[j];if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])c=!c}
  return c;
}
/* traced loops → shapes with holes (an even nesting depth is an outline, odd is a hole) */
function shapes(THREE,loops,toM){
  const L=loops.map(p=>simplify(p,TOL)).filter(p=>p.length>=3&&Math.abs(area(p))>4);
  const depth=L.map((p,i)=>L.filter((o,j)=>j!==i&&Math.abs(area(o))>Math.abs(area(p))&&inside(p[0],o)).length);
  const vec=p=>p.map(([x,y])=>new THREE.Vector2(...toM(x,y)));
  const out=[];
  L.forEach((p,i)=>{
    if(depth[i]%2)return;
    const s=new THREE.Shape(vec(p));
    L.forEach((h,j)=>{if(depth[j]===depth[i]+1&&inside(h[0],p)&&Math.abs(area(h))<Math.abs(area(p)))s.holes.push(new THREE.Path(vec(h)))});
    out.push(s);
  });
  return out;
}

let cv=null,cx=null,fillMat=null,edgeMat=null;
const cache={};
function mask(ch,rim){
  const S=GLYPH.px;
  if(!cv){cv=document.createElement('canvas');cv.width=cv.height=S;cx=cv.getContext('2d',{willReadFrequently:true})}
  cx.clearRect(0,0,S,S);cx.font=GLYPH.font;cx.textAlign='center';cx.textBaseline='alphabetic';cx.lineJoin='round';
  cx.fillStyle='#fff';cx.fillText(ch,S/2,GLYPH.base);
  if(rim){cx.strokeStyle='#fff';cx.lineWidth=rim*2;cx.strokeText(ch,S/2,GLYPH.base)}
  const d=cx.getImageData(0,0,S,S).data,a=new Float32Array(S*S);
  for(let i=0;i<S*S;i++)a[i]=d[i*4+3]/255;
  return a;
}
/* {body, rim} geometries of one letter, centred on its cap height (diacritics stick out above) */
export function glyph(THREE,ch){
  if(cache[ch])return cache[ch];
  const S=GLYPH.px,k=GLYPH.height/GLYPH.cap,cy=GLYPH.base-GLYPH.cap/2;
  const toM=(x,y)=>[(x-S/2)*k,(cy-y)*k];
  const make=(rim,depth,z)=>{
    const g=new THREE.ExtrudeGeometry(shapes(THREE,trace(mask(ch,rim),S,S),toM),{depth,bevelEnabled:true,bevelThickness:.04,bevelSize:.03,bevelSegments:1,curveSegments:1});
    g.translate(0,0,z);return g;
  };
  const D=GLYPH.depth;
  return cache[ch]={body:make(0,D,-D/2),rim:make(GLYPH.rim,D*.6,-D/2-D*.3)};
}
/* a letter mesh: the light body with the dark rim behind it; dress() puts a letter on it */
export function letterMesh(THREE){
  if(!fillMat){
    // no fog: a letter must read from the moment it shows, far off as well
    fillMat=new THREE.MeshToonMaterial({color:GLYPH.fill,emissive:0x5a4a32,emissiveIntensity:.6,gradientMap:toonRamp(THREE),fog:false});
    edgeMat=new THREE.MeshBasicMaterial({color:GLYPH.edge,fog:false});
  }
  const empty=new THREE.BufferGeometry();
  const m=new THREE.Mesh(empty,fillMat),o=new THREE.Mesh(empty,edgeMat);
  o.name='outline';o.userData.outline=true;o.raycast=()=>{};m.add(o);m.name='letter';
  m.userData.ch=null;
  return m;
}
export function dress(THREE,m,ch){
  if(m.userData.ch===ch)return;
  const g=glyph(THREE,ch);m.geometry=g.body;m.children[0].geometry=g.rim;m.userData.ch=ch;
}
/* build every letter of a list now (no hitch on the first time it is shown) */
export function warm(THREE,chars){for(const ch of chars)glyph(THREE,ch)}
