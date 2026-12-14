// V1: the layered backdrop of a flight theme (skyTale): a sky behind everything, cloud layers and the ground
// far below, each scrolling at its own speed (parallax). Every layer is painted in code on a canvas; a picture
// assets/<dir>/<name>.png replaces it when its name is listed in <dir>/layers.json (see assets/runner/skyTale/README.md).
// The list avoids probing for files that are not there (each miss would be a red 404 in the console).
//
// theme.layers = {dir, haze, list:[layer…]}; a layer:
//   {name, kind:'background'}                       the screen-fixed sky (scene.background)
//   {name, kind:'floor', y, z, tile:[x,z], size:[w,len], speed, haze:[near,far], alpha, clear}
//        a horizontal layer at height y (size centred on z), the picture repeated every tile metres, moving along z
//        with the world at `speed` (1 = with the rows). Past haze.near it fades into the haze colour (fully at haze.far).
//        alpha:false — the opaque ground; the transparent floors above it are drawn in the ground's own pass.
//        clear: true — the layer stays transparent in the corridor seen through the lanes (setView works it out
//        like keepClear in runner.js: from a camera at height h a point at height y shows through the lanes
//        while |x| < cx + (W + cx)·(h − y)/(h − trackY)).
//   {name, kind:'wall', z, y:[bottom,top], w, speed}  an upright backdrop far away (the horizon cloud bank)
//
// Painted art is also available to theme code by name: artTexture(THREE, 'puff-1') (the scenery clouds, PUFFS).

const PAINT={};
const ART={},SRC={};
export function artTexture(THREE,name){
  if(ART[name])return ART[name];
  const p=PAINT[name];if(!p)throw new Error('backdrop: no painter for '+name);
  const cv=p();const t=new THREE.CanvasTexture(cv);
  // wrap: true — tiles both ways, 'x' — only sideways (the horizon: its transparent top must not wrap onto the bottom)
  t.wrapS=p.wrap?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;t.wrapT=p.wrap===true?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;
  t.anisotropy=4;SRC[name]='canvas';
  return ART[name]=t;
}
export const artSource=()=>({...SRC});

/* pictures from assets: fetched once per directory */
const LOADED={};
export function loadOverrides(THREE,dir){
  if(LOADED[dir])return LOADED[dir];
  // an entry is a file name ("sky.webp"); without an extension it means <name>.png
  const file=e=>/\.(png|jpe?g|webp)$/i.test(e)?e:e+'.png',name=e=>file(e).replace(/\.[^.]+$/,'');
  return LOADED[dir]=fetch(dir+'layers.json?v=dev').then(r=>r.ok?r.json():{layers:[]}).catch(()=>({layers:[]})).then(j=>Promise.all((j.layers||[]).filter(e=>PAINT[name(e)]).map(e=>new Promise(ok=>{
    const n=name(e),img=new Image();
    img.onload=()=>{const t=artTexture(THREE,n);t.image=img;t.needsUpdate=true;SRC[n]='image';ok(n)};
    img.onerror=()=>{console.warn('backdrop: cannot load',n);ok(null)};
    img.src=dir+file(e)+'?v=dev';
  }))));
}

/* Shaders. A wall (the horizon) is a plain textured plane with haze. The floors are drawn in ONE opaque pass:
   the lowest opaque floor (the ground) is the only mesh, and its fragment shader also lays the transparent floors
   above it (the cloud layers) over the ground colour — for each one it finds where the ray from the camera to
   this ground point crosses that layer's height and samples the layer there. The parallax is exact, and the GPU
   fills the lower screen once instead of once per layer (on the Fast level this keeps skyTale as cheap as sky). */
const VS=`varying vec3 vW;varying vec2 vUv;
void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vUv=uv;gl_Position=projectionMatrix*viewMatrix*w;}`;
const WALL_FS=`uniform sampler2D map;uniform vec2 rep;uniform vec2 off;uniform vec3 haze;uniform vec2 hz;uniform float op;varying vec3 vW;varying vec2 vUv;
void main(){vec4 c=texture2D(map,vUv*rep+off);float h=smoothstep(hz.x,hz.y,distance(vW,cameraPosition));gl_FragColor=vec4(mix(c.rgb,haze,h),c.a*op);}`;
// world xz → texture uv of a floor: one tile every `tile` metres, v grows towards −z (the way the rows come from)
function floorFS(n){
  let u='uniform vec3 haze;',body='';
  for(let k=0;k<=n;k++){
    u+=`uniform sampler2D map${k};uniform vec2 tile${k};uniform vec2 off${k};uniform vec2 hz${k};uniform float y${k};uniform float clear${k};uniform vec2 half${k};uniform vec2 mid${k};uniform float op${k};uniform float hm${k};`;
    const at=k?`vec3 p=cameraPosition+d*((y${k}-cameraPosition.y)/d.y);`:'vec3 p=vW;';
    body+=`{${at}vec4 t=texture2D(map${k},vec2(p.x/tile${k}.x,-p.z/tile${k}.y)+off${k});
float a=${k?`t.a*op${k}`:'1.'};`+(k?`if(clear${k}>0.)a*=smoothstep(clear${k},clear${k}+6.,abs(p.x));
a*=step(abs(p.x),half${k}.x)*step(abs(p.z-mid${k}.y),half${k}.y);`:'')+`
c=mix(c,mix(t.rgb,haze,hm${k}*smoothstep(hz${k}.x,hz${k}.y,distance(p,cameraPosition))),a);}
`;
  }
  return u+`varying vec3 vW;varying vec2 vUv;
void main(){vec3 d=vW-cameraPosition;vec3 c=vec3(0.);
${body}gl_FragColor=vec4(c,1.);}`;
}

export function createBackdrop(THREE,scene,L){
  const haze=new THREE.Color(L.haze);
  const items=[],floors=L.list.filter(l=>l.kind==='floor');
  // the opaque floor at the bottom carries the others (drawn far → near: lowest first)
  const base=floors.find(l=>l.alpha===false),over=floors.filter(l=>l!==base).sort((a,b)=>a.y-b.y);
  for(const l of L.list){
    const tex=artTexture(THREE,l.name);
    if(l.kind==='background'){items.push({l,tex});continue}
    if(l.kind==='wall'){
      const u={map:{value:tex},rep:{value:new THREE.Vector2(l.w/(l.tile||l.w),1)},off:{value:new THREE.Vector2()},haze:{value:haze},hz:{value:new THREE.Vector2(...(l.haze||[1e5,1e6]))},op:{value:l.opacity??1}};
      const m=new THREE.Mesh(new THREE.PlaneGeometry(l.w,l.y[1]-l.y[0]),new THREE.ShaderMaterial({uniforms:u,vertexShader:VS,fragmentShader:WALL_FS,transparent:true,depthWrite:false,fog:false}));
      m.position.set(0,(l.y[0]+l.y[1])/2,l.z);
      m.name='layer:'+l.name;m.raycast=()=>{};m.renderOrder=l.order||-1;m.frustumCulled=false;
      items.push({l,tex,mesh:m,u,off:u.off.value});continue;
    }
    items.push({l,tex,off:new THREE.Vector2(),clear:{value:0}});
  }
  if(base){
    const all=[base,...over],u={haze:{value:haze}};
    all.forEach((l,k)=>{
      const it=items.find(i=>i.l===l);
      Object.assign(u,{['map'+k]:{value:it.tex},['tile'+k]:{value:new THREE.Vector2(...l.tile)},['off'+k]:{value:it.off},
        ['hz'+k]:{value:new THREE.Vector2(...(l.haze||[1e5,1e6]))},['y'+k]:{value:l.y},['clear'+k]:it.clear,
        ['half'+k]:{value:new THREE.Vector2(l.size[0]/2,l.size[1]/2)},['mid'+k]:{value:new THREE.Vector2(0,l.z||0)},['op'+k]:{value:l.opacity??1},['hm'+k]:{value:l.hazeMax??1}});
    });
    const m=new THREE.Mesh(new THREE.PlaneGeometry(base.size[0],base.size[1]),new THREE.ShaderMaterial({uniforms:u,vertexShader:VS,fragmentShader:floorFS(over.length),fog:false}));
    m.rotation.x=-Math.PI/2;m.position.set(0,base.y,base.z||0);
    m.name='layer:'+base.name;m.raycast=()=>{};m.renderOrder=base.order||-1;m.frustumCulled=false;
    items.find(i=>i.l===base).mesh=m;
  }
  let on=false;
  return {
    /* show or hide; the background goes to scene.background while shown */
    show(v){
      on=v;
      for(const it of items){
        if(it.mesh){if(v&&!it.mesh.parent)scene.add(it.mesh);if(!v&&it.mesh.parent)scene.remove(it.mesh)}
        else if(v&&it.l.kind==='background')scene.background=it.tex;
      }
    },
    /* the camera of a view: corridors kept clear above the lanes */
    setView(h,trackY,W,cx){
      for(const it of items)if(it.l.clear)it.clear.value=cx+(W+cx)*(h-it.l.y)/(h-trackY)+1.5;
    },
    /* the world moved dz metres along +z (rows); every layer moves with its own share of it */
    update(dz){
      if(!on)return;
      for(const it of items){
        if(!it.off||!it.l.speed)continue;
        const o=it.off,d=dz*it.l.speed;
        if(it.l.kind==='floor')o.y=(o.y+d/it.l.tile[1])%1;else o.x=(o.x+d/(it.l.tile||it.l.w))%1;
      }
    },
    /* rays through the lanes that would see a cloud layer (the corridor is transparent): must be 0 */
    rayHits(o,d){
      let n=0;
      for(const it of items){
        const l=it.l;if(!l.clear||!on||d.y>=0)continue;
        const k=(l.y-o.y)/d.y,x=o.x+d.x*k;
        if(k>0&&Math.abs(x)>it.clear.value&&Math.abs(x)<l.size[0]/2)n++;
      }
      return n;
    },
    get items(){return items},
  };
}

/* ---------- painters (deterministic: a seeded random) ---------- */
const rng=seed=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')]};
// draw f(dx,dy) at the wrap-around copies, so a picture tiles without seams
const wrap=(w,h,f,wx=true,wy=true)=>{for(const dx of wx?[-w,0,w]:[0])for(const dy of wy?[-h,0,h]:[0])f(dx,dy)};
/* Chrome rasterises canvas drawing lazily, and a filter on every stroke costs a blur of the whole canvas each
   time (minutes in software GL). So draw sharp on a scratch canvas and blur it once onto the target. */
function soft(g,px,draw){
  const [c,t]=canvas(g.canvas.width,g.canvas.height);draw(t);
  g.filter=`blur(${px}px)`;g.drawImage(c,0,0);g.filter='none';
}

/* the sky: deep warm blue at the top, golden haze at the horizon, a soft sun glow */
PAINT.sky=()=>{
  const [c,g]=canvas(512,1024);
  const gr=g.createLinearGradient(0,0,0,1024);
  gr.addColorStop(0,'#4f8fd8');gr.addColorStop(.3,'#86b9ea');gr.addColorStop(.55,'#d3e0ea');gr.addColorStop(.68,'#e3d2b2');gr.addColorStop(1,'#cfc0a2');
  g.fillStyle=gr;g.fillRect(0,0,512,1024);
  const R=rng(3);
  // faint high streaks
  soft(g,10,t=>{t.fillStyle='rgba(255,255,255,.22)';for(let i=0;i<7;i++){t.beginPath();t.ellipse(R()*512,80+R()*380,80+R()*120,8+R()*10,-.1+R()*.2,0,7);t.fill()}});
  // the sun up right: a wide warm glow and a bright core
  const sx=390,sy=210,sg=g.createRadialGradient(sx,sy,0,sx,sy,330);
  sg.addColorStop(0,'rgba(255,250,232,1)');sg.addColorStop(.08,'rgba(255,244,214,.95)');sg.addColorStop(.25,'rgba(255,226,170,.45)');sg.addColorStop(1,'rgba(255,214,150,0)');
  g.fillStyle=sg;g.fillRect(0,0,512,1024);
  return c;
};

/* one fluffy cloud: a flat-bottomed heap of soft blobs, warm light on top, blue shade below */
function cloudHeap(g,cx,cy,w,R,{warm=1,shade=1}={}){
  const n=6+Math.floor(R()*4),blobs=[];
  for(let i=0;i<n;i++){const t=i/(n-1)-.5,r=w*(.16+R()*.12)*(1-Math.abs(t)*.9);blobs.push([cx+t*w*.8+(R()-.5)*w*.1,cy-r*(.35+R()*.5)*(1-Math.abs(t)),r])}
  blobs.push([cx,cy-w*.22,w*.26]);
  // shade below first, then the lit blobs a little higher, then the warm rim on top
  for(const [x,y,r] of blobs){const gr=g.createRadialGradient(x,y,r*.2,x,y,r);gr.addColorStop(0,`rgba(176,196,232,${.9*shade})`);gr.addColorStop(1,'rgba(176,196,232,0)');g.fillStyle=gr;g.beginPath();g.arc(x,y,r,0,7);g.fill()}
  for(const [x,y,r] of blobs){const yy=y-r*.18,gr=g.createRadialGradient(x-r*.15,yy-r*.2,r*.1,x,yy,r*.92);gr.addColorStop(0,'rgba(246,242,234,1)');gr.addColorStop(.55,'rgba(238,235,232,.95)');gr.addColorStop(1,'rgba(236,240,250,0)');g.fillStyle=gr;g.beginPath();g.arc(x,yy,r*.92,0,7);g.fill()}
  for(const [x,y,r] of blobs){const yy=y-r*.45,gr=g.createRadialGradient(x-r*.2,yy-r*.2,0,x,yy,r*.6);gr.addColorStop(0,`rgba(255,226,170,${.55*warm})`);gr.addColorStop(1,'rgba(255,226,170,0)');g.fillStyle=gr;g.beginPath();g.arc(x,yy,r*.6,0,7);g.fill()}
}

/* the scenery cloud sprite */
PAINT.puff=()=>{
  const [c,g]=canvas(256,256),R=rng(11);
  soft(g,1.5,t=>cloudHeap(t,128,175,220,R));
  // soften the flat bottom
  g.globalCompositeOperation='destination-out';
  const gr=g.createLinearGradient(0,175,0,215);gr.addColorStop(0,'rgba(0,0,0,0)');gr.addColorStop(1,'rgba(0,0,0,1)');g.fillStyle=gr;g.fillRect(0,175,256,81);
  g.globalCompositeOperation='source-over';
  return c;
};
/* V1b: the scenery clouds pick one of PUFFS sprites; each is the painted puff until its picture (a whole cloud
   centred in a 512×320 cell, the sprite's own aspect) replaces it. Baba Yaga's storm keeps the painted 'puff'. */
export const PUFFS=[1,2,3,4,5].map(k=>'puff-'+k);
for(const n of PUFFS)PAINT[n]=()=>PAINT.puff();

/* cloud sea seen from above: puffs scattered on a tile, lit from the sun side */
function cloudSea(seed,n,size,blur){
  const S=1024,[c,g]=canvas(S,S),R=rng(seed);
  const spots=[];for(let i=0;i<n;i++)spots.push([R()*S,R()*S,size*(.6+R()*.8)]);
  soft(g,blur,t=>{
  for(const [x,y,w] of spots)wrap(S,S,(dx,dy)=>{
    const R2=rng(Math.floor(x*7+y));
    for(let k=0;k<7;k++){
      const bx=x+dx+(R2()-.5)*w*.8,by=y+dy+(R2()-.5)*w*.45,r=w*(.18+R2()*.16);
      if(bx<-r||bx>S+r||by<-r||by>S+r)continue;
      const gr=t.createRadialGradient(bx-r*.25,by-r*.3,r*.05,bx,by,r);
      gr.addColorStop(0,'rgba(245,240,232,.95)');gr.addColorStop(.5,'rgba(234,231,230,.8)');gr.addColorStop(.85,'rgba(196,210,236,.45)');gr.addColorStop(1,'rgba(196,210,236,0)');
      t.fillStyle=gr;t.beginPath();t.arc(bx,by,r,0,7);t.fill();
    }
  });
  });
  return c;
}
PAINT['clouds-far']=()=>cloudSea(21,16,150,3);
PAINT['clouds-far'].wrap=true;
PAINT['clouds-near']=()=>cloudSea(42,8,260,2);
PAINT['clouds-near'].wrap=true;

/* the ground far below: a patchwork of fields with hedges, copses, little villages and a winding river */
PAINT.ground=()=>{
  const W=1024,H=2048,[c,g]=canvas(W,H),R=rng(5);
  const pal=['#b8d36b','#8fbf5a','#d9c76a','#e3b85c','#7fb25d','#c9d98a','#a7c766','#d7d27a'];
  g.fillStyle='#9cc46a';g.fillRect(0,0,W,H);
  const cells=[];
  for(let y=0;y<H;){
    const bh=Math.min(H-y,90+Math.floor(R()*80));const last=H-y-bh<70?H-y:bh;
    for(let x=0;x<W;){const bw=Math.min(W-x,110+Math.floor(R()*120));const lw=W-x-bw<80?W-x:bw;cells.push([x,y,lw,last]);x+=lw}
    y+=last;
  }
  for(const [x,y,w,h] of cells){
    g.fillStyle=pal[Math.floor(R()*pal.length)];g.fillRect(x,y,w,h);
    // furrows
    g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.strokeStyle='rgba(90,110,40,.13)';g.lineWidth=3;
    const a=R()<.5?0:Math.PI/2+(R()-.5)*.3,step=9+R()*6;g.translate(x+w/2,y+h/2);g.rotate(a);
    for(let k=-300;k<300;k+=step){g.beginPath();g.moveTo(-300,k);g.lineTo(300,k);g.stroke()}
    g.restore();
    g.strokeStyle='rgba(88,128,58,.75)';g.lineWidth=4;g.strokeRect(x+1,y+1,w-2,h-2);
  }
  // copses along the hedges
  for(let i=0;i<220;i++){
    const [x,y,w,h]=cells[Math.floor(R()*cells.length)],px=x+(R()<.5?0:w)+(R()-.5)*8,py=y+R()*h,r=5+R()*6;
    wrap(W,H,(dx,dy)=>{g.fillStyle='#4f7f3a';g.beginPath();g.arc(px+dx,py+dy,r,0,7);g.fill();g.fillStyle='#78a852';g.beginPath();g.arc(px+dx-r*.3,py+dy-r*.3,r*.55,0,7);g.fill()});
  }
  // the river: periodic along the tile, so it never breaks at the seam
  const rx=y=>W/2+150*Math.sin(2*Math.PI*y/H)+55*Math.sin(6*Math.PI*y/H+1);
  const river=(w,col)=>{g.strokeStyle=col;g.lineWidth=w;g.lineCap='round';g.beginPath();for(let y=-20;y<=H+20;y+=8)y<0?g.moveTo(rx(y),y):g.lineTo(rx(y),y);g.stroke()};
  river(58,'#e6d7a4');river(42,'#5fa7d8');river(16,'rgba(190,226,246,.8)');
  // villages: a few red roofs near the river
  for(let i=0;i<9;i++){
    const y=R()*H,x=rx(y)+(R()<.5?-1:1)*(50+R()*70);
    for(let k=0;k<5;k++){const hx=x+(R()-.5)*50,hy=y+(R()-.5)*50;g.fillStyle='#f4ead8';g.fillRect(hx-6,hy-5,12,10);g.fillStyle='#c8553d';g.fillRect(hx-7,hy-6,14,5)}
  }
  // a soft mottling so it doesn't look flat
  for(let i=0;i<120;i++){const x=R()*W,y=R()*H,r=40+R()*90,col=R()<.5?'255,240,190,.10':'40,80,40,.08',gr=g.createRadialGradient(x,y,0,x,y,r);
    gr.addColorStop(0,`rgba(${col})`);gr.addColorStop(1,`rgba(${col.replace(/,[^,]*$/,',0')})`);g.fillStyle=gr;g.fillRect(x-r,y-r,2*r,2*r)}
  return c;
};
PAINT.ground.wrap=true;

/* the horizon: a bank of distant clouds rising out of the golden haze; transparent above */
PAINT.horizon=()=>{
  const W=2048,H=512,[c,g]=canvas(W,H),R=rng(9);
  const base=H*.62;
  soft(g,2,t=>{for(let i=0;i<22;i++){const x=i/22*W+R()*60,w=200+R()*220,seed=R()*1e6|0;wrap(W,H,(dx)=>{if(x+dx>-w&&x+dx<W+w)cloudHeap(t,x+dx,base+20,w,rng(seed),{warm:1.2,shade:.6})},true,false)}});
  const gr=g.createLinearGradient(0,base-40,0,H);gr.addColorStop(0,'rgba(207,192,162,0)');gr.addColorStop(.35,'rgba(207,192,162,.9)');gr.addColorStop(1,'rgba(207,192,162,1)');
  g.fillStyle=gr;g.fillRect(0,base-40,W,H);
  return c;
};
PAINT.horizon.wrap='x';

/* a lane ribbon: a soft cloud trail along the lane — bright warm core, fluffy edges; tiles along its length */
PAINT.trail=()=>{
  const W=128,H=512,[c,g]=canvas(W,H),R=rng(17);
  soft(g,2,t=>{
    // the core: a soft band across the width
    const gr=t.createLinearGradient(0,0,W,0);
    gr.addColorStop(0,'rgba(255,246,222,0)');gr.addColorStop(.22,'rgba(255,246,222,.55)');gr.addColorStop(.5,'rgba(255,252,240,.95)');gr.addColorStop(.78,'rgba(255,246,222,.55)');gr.addColorStop(1,'rgba(255,246,222,0)');
    t.fillStyle=gr;t.fillRect(0,0,W,H);
    // puffs along both edges and a few inside, wrapped along the length so it tiles
    for(let i=0;i<46;i++){
      const y=R()*H,edge=R()<.8,x=edge?(R()<.5?W*.2:W*.8)+(R()-.5)*W*.14:W*(.35+R()*.3),r=W*(.09+R()*.1);
      for(const dy of [-H,0,H]){const q=t.createRadialGradient(x,y+dy,0,x,y+dy,r);q.addColorStop(0,'rgba(255,250,236,.7)');q.addColorStop(1,'rgba(255,250,236,0)');t.fillStyle=q;t.beginPath();t.arc(x,y+dy,r,0,7);t.fill()}
    }
  });
  // a faint golden thread down the middle
  const th=g.createLinearGradient(W*.44,0,W*.56,0);th.addColorStop(0,'rgba(255,214,120,0)');th.addColorStop(.5,'rgba(255,214,120,.55)');th.addColorStop(1,'rgba(255,214,120,0)');
  g.fillStyle=th;g.fillRect(W*.44,0,W*.12,H);
  return c;
};
PAINT.trail.wrap=true;

export const LAYER_NAMES=Object.keys(PAINT);
