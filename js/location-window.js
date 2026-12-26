// W1 / W1v: a location's window — what the child sees after standing in its circle, before the flight. One screen:
//   - the sky of the location (theme: colours, clouds, a silhouette far away), the hero on a cloud in the middle (a 3D
//     stage of js/location-showcase.js; this module only gives it a place: stageEl());
//   - the shop's items in bubbles round the hero. An item not won yet (dashed) flies into the goal button below: the
//     flight will be for its word; the scroll on top shows the word's slots with the letters caught so far. A won item
//     (solid, a tick, «yours») is put on or taken off the hero by a tap;
//   - below: the goal button (empty: «free flight», a star) with the autostart ring, a small × that empties it, and the
//     views the location offers (none if it offers one).
// Keys: ← → along the bubbles or along the bottom row, ↓ / ↑ between them, Enter acts on the lit thing (a bubble as a
// tap, a view, the goal: start, ×: empty), Space always starts, Esc back to the island. The ring fills in AUTO s of
// game time (update(dt)), only while the host is silent and no icon is flying; any key or tap starts it again.
// Nothing here knows a location or progress: the engine (js/locations.js) passes the data in and hears the choices.
//
// createLocationWindow(ctx): ctx.T() → texts (loc_free, loc_mine, loc_clear, view_<id>), ctx.talking() → the host
//   still speaks (the countdown waits)
//   open(o, cb): o = {items:[{id, icon, pic, label, letters:[…], caught, won, worn}], views:[{id, label}],
//                item (in the goal button: an item not won, or null), view, theme, lite,
//                on:{item(id|null), wear(id, on) → bool, view(id)}}
//                cb({item, view}) on start, cb(null) on Esc
//   update(dt)   the countdown and the flying icon      close()   hide it, no callback      info()   for tests
//   stageEl()    the element the 3D stage goes into
//   tests: tap(id) as a tap on a bubble, pick(view), clear(), go()

export const WINDOW_CFG={
  auto:8,     // s of silence with no key before the goal starts by itself
  fly:.6,     // s an icon flies from its bubble into the goal button (the countdown waits for it)
  arc:[200,-20],   // degrees: the bubbles sit on an arc round the hero from the left, over the top, to the right
  one:155,         // degrees: a single bubble (the top is the scroll's)
};

/* small pictures drawn here (0 0 100 100): the free flight's star and the three views */
const STAR='<path d="M50 6l12.6 27.4 29.9 3.4-22.3 20.3 6.1 29.5L50 71.6 23.7 86.6l6.1-29.5L7.5 36.8l29.9-3.4z" fill="#ffd23f" stroke="#e59a12" stroke-width="4" stroke-linejoin="round"/>';
export const VIEW_ICONS={
  // the hero faces us, the wind behind: running away from the chaser
  flee:'<path d="M8 38h18M4 52h20M8 66h18" stroke="#7fb3d9" stroke-width="6" stroke-linecap="round"/><circle cx="60" cy="54" r="28" fill="#f6c7a2"/>'+
    '<path d="M33 46a27 27 0 0 1 54 0z" fill="#f5a623"/><circle cx="51" cy="57" r="4" fill="#2a2320"/><circle cx="69" cy="57" r="4" fill="#2a2320"/>'+
    '<path d="M52 68q8 7 16 0" fill="none" stroke="#2a2320" stroke-width="3.5" stroke-linecap="round"/>',
  // the hero from behind, on the broom
  behind:'<path d="M14 82h72" stroke="#9a6233" stroke-width="7" stroke-linecap="round"/><path d="M28 82q22-34 44 0z" fill="#e5483c"/>'+
    '<circle cx="50" cy="40" r="22" fill="#f6c7a2"/><path d="M27 40a23 23 0 0 1 46 0z" fill="#f5a623"/><circle cx="50" cy="14" r="6" fill="#f3eee6"/>',
  // straight at the target
  charge:'<circle cx="50" cy="50" r="40" fill="#fff" stroke="#e5483c" stroke-width="9"/><circle cx="50" cy="50" r="22" fill="none" stroke="#e5483c" stroke-width="9"/>'+
    '<circle cx="50" cy="50" r="7" fill="#e5483c"/>',
};
// a cloud in a 0 0 110 66 box (its right puff reaches x ≈ 107)
const CLOUD='<path d="M22 58c-12 0-18-8-15-16 3-8 12-10 18-7 2-12 14-20 27-16 8 2 13 8 15 14 8-6 22-3 25 8 10 0 15 8 12 15-2 5-7 7-12 7z"/>';

export function createLocationWindow(ctx){
  const C=WINDOW_CFG;
  let el=null,o=null,cb=null,left=0,flyT=0,focus={row:'bot',k:'go'},items=[],views=[];
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const svg=(inner,cls='')=>`<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">${inner}</svg>`;
  // an item's picture: its SVG icon, else its emoji or image (the `pic` of the data)
  const picOf=it=>it.icon?svg(it.icon,'ico'):/\.(png|webp|jpe?g|svg)$/i.test(it.pic||'')?`<img class="ico" src="${esc(it.pic)}" alt="">`:`<span class="ico emo">${esc(it.pic||'')}</span>`;
  const $=s=>el.querySelector(s);

  function dom(){
    if(el)return el;
    el=document.getElementById('locWin');
    if(!el){el=document.createElement('div');el.id='locWin';document.body.appendChild(el)}
    el.hidden=true;
    el.addEventListener('click',e=>{
      if(!cb)return;
      left=C.auto;            // any tap on the window (the hero, the host, the sky) starts the countdown again
      const b=e.target.closest('[data-act]');if(!b)return;
      b.blur();               // a tapped button keeps no focus: a later Space must not click it
      act(b.dataset.act,b.dataset.id);
    });
    addEventListener('keydown',key,true);
    // Space and Enter press a focused button on keyup: the window handles its keys itself
    addEventListener('keyup',e=>{if(cb&&!el.hidden&&['Space','Enter','NumpadEnter'].includes(e.code)){e.preventDefault();e.stopImmediatePropagation()}},true);
    return el;
  }

  /* ---------- what a tap or a key does ---------- */
  function act(what,id){
    if(!cb)return;
    if(what==='bub')tap(id);
    else if(what==='view')pick(id);
    else if(what==='clr')clear();
    else if(what==='go')go();
  }
  function tap(id){
    const it=items.find(x=>x.id===id);if(!it)return false;
    focus={row:'ring',k:id};
    if(it.won){
      // only what is won is put on or taken off
      if(o.on.wear&&o.on.wear(id,!it.worn))it.worn=!it.worn;
    }else if(o.item!==id){
      const from=el.querySelector(`.bub[data-id="${id}"] .ico`);
      o.item=id;flyT=C.fly;flyIcon(from);
      if(o.on.item)o.on.item(id);
    }
    sync();return true;
  }
  function pick(id){if(!views.some(v=>v.id===id))return false;o.view=id;focus={row:'bot',k:'view:'+id};if(o.on.view)o.on.view(id);sync();return true}
  function clear(){if(o.item===null)return false;o.item=null;focus={row:'bot',k:'go'};if(o.on.item)o.on.item(null);sync();return true}
  function go(){
    if(!cb)return false;
    const f=cb,res={item:o.item,view:o.view};close();f(res);return true;
  }

  function key(e){
    if(!cb||el.hidden)return;
    const k=e.code;
    left=C.auto;              // any key starts the countdown again; only these keys do something
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','KeyW','KeyS','Enter','Space','NumpadEnter','Escape'].includes(k))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat&&(k==='Enter'||k==='Space'||k==='NumpadEnter'))return;
    if(k==='Escape'){const f=cb;close();f(null);return}
    if(k==='Space'){go();return}          // Space only starts, whatever is lit
    if(k==='Enter'||k==='NumpadEnter'){
      const f=focus.k;
      if(focus.row==='ring')tap(f);else if(f==='go')go();else if(f==='clr')clear();else if(f.startsWith('view:'))pick(f.slice(5));
      return;
    }
    const row=focus.row==='ring'?items.map(x=>x.id):bottom();
    let i=Math.max(0,row.indexOf(focus.k));
    if(k==='ArrowLeft'||k==='KeyA')i=Math.max(0,i-1);
    else if(k==='ArrowRight'||k==='KeyD')i=Math.min(row.length-1,i+1);
    else if((k==='ArrowUp'||k==='KeyW')&&focus.row==='bot'&&items.length){
      // up into the ring: the bubble in the goal, or the middle one
      focus={row:'ring',k:o.item&&items.some(x=>x.id===o.item)?o.item:items[Math.floor((items.length-1)/2)].id};sync();return;
    }
    else if((k==='ArrowDown'||k==='KeyS')&&focus.row==='ring'){focus={row:'bot',k:'go'};sync();return}
    focus={row:focus.row,k:row[i]};sync();
  }
  /* the bottom row, left to right: the views, the goal, its × (only with an item in it) */
  const bottom=()=>[...(views.length>1?views.map(v=>'view:'+v.id):[]),'go',...(o.item?['clr']:[])];

  /* ---------- the page ---------- */
  function build(){
    const T=ctx.T(),th=o.theme||{},sky=th.sky||['#9fd3f5','#cdeafb','#f3fbff'],far=th.far;
    el.className='lw'+(o.lite?' lite':'');
    el.style.cssText=`--s1:${sky[0]};--s2:${sky[1]};--s3:${sky[2]};--glow:${th.glow||'#ffffff'};--cloud:${th.cloud||'#ffffff'};--far:${far&&far.color||'#8aa'}`;
    const n=items.length,[a0,a1]=C.arc;
    const bubs=items.map((it,i)=>{
      const a=(n>1?a0+(a1-a0)*i/(n-1):C.one)*Math.PI/180;
      return `<button type="button" tabindex="-1" class="bub" data-act="bub" data-id="${esc(it.id)}" style="left:${(50+35*Math.cos(a)).toFixed(1)}%;top:${(48-31*Math.sin(a)).toFixed(1)}%;--d:${(i*.7).toFixed(1)}s">`+
        `<span class="orb">${picOf(it)}<span class="tick">✓</span></span><span class="lbl">${esc(it.label)}</span><span class="mine">${esc(T.loc_mine)}</span></button>`;
    }).join('');
    const vs=views.length>1?`<div class="views">${views.map(v=>`<button type="button" tabindex="-1" class="vw" data-act="view" data-id="${esc(v.id)}">${svg(VIEW_ICONS[v.id]||STAR)}<span>${esc(v.label)}</span></button>`).join('')}</div>`:'';
    el.innerHTML=
      `<div class="sky"><div class="glow"></div>`+
      [[4,14,.9],[70,8,1.1],[82,40,.7],[-4,52,.8]].map(([x,y,s],i)=>`<svg class="cloud c${i}" viewBox="0 0 110 66" style="left:${x}%;top:${y}%;--s:${s}">${CLOUD}</svg>`).join('')+
      (far&&far.d?`<svg class="far" viewBox="0 0 200 140" aria-hidden="true"><path d="${esc(far.d)}"/></svg>`:'')+
      `<div class="hill"></div></div>`+
      `<div class="scroll"><i class="roll"></i><div class="paper"></div><i class="roll"></i></div>`+
      `<div class="stage"></div><div class="ring">${bubs}</div>`+
      `<div class="bottom">${vs}<div class="goal"><svg class="timer" viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="55"/><circle class="fill" cx="60" cy="60" r="55" pathLength="100"/></svg>`+
      `<button type="button" tabindex="-1" class="go" data-act="go"><span class="gpic"></span><span class="glbl"></span></button>`+
      `<button type="button" tabindex="-1" class="clr" data-act="clr" aria-label="${esc(T.loc_clear)}"><span>×</span></button></div></div>`;
    sync();
  }
  /* the state into the page (classes and the goal's / the scroll's content), no rebuild: animations go on */
  function sync(){
    if(!el||!o)return;
    const T=ctx.T(),it=o.item&&items.find(x=>x.id===o.item);
    for(const x of items){
      const b=$(`.bub[data-id="${CSS.escape(x.id)}"]`);if(!b)continue;
      b.classList.toggle('won',!!x.won);b.classList.toggle('worn',!!(x.won&&x.worn));b.classList.toggle('in',o.item===x.id);
      b.classList.toggle('sel',focus.row==='ring'&&focus.k===x.id);b.setAttribute('aria-pressed',String(x.won?!!x.worn:o.item===x.id));
    }
    el.querySelectorAll('.vw').forEach(b=>{b.classList.toggle('on',b.dataset.id===o.view);b.classList.toggle('sel',focus.row==='bot'&&focus.k==='view:'+b.dataset.id)});
    const g=$('.go');g.classList.toggle('sel',focus.row==='bot'&&focus.k==='go');g.classList.toggle('full',!!it);g.classList.toggle('arriving',flyT>0);   // the picture shows when the icon lands
    $('.gpic').innerHTML=it?picOf(it):svg(STAR,'ico');$('.glbl').textContent=it?it.label:T.loc_free;
    const c=$('.clr');c.hidden=!it;c.classList.toggle('sel',focus.row==='bot'&&focus.k==='clr');
    // the scroll: the word's slots, the caught letters in them; the free flight: a star
    $('.paper').innerHTML=it?it.letters.map((ch,i)=>`<b class="${i<it.caught?'got':''}">${i<it.caught?esc(ch):''}</b>`).join(''):svg(STAR,'star');
    $('.scroll').classList.toggle('word',!!it);
    timer();
  }
  function timer(){const f=el&&$('.timer .fill');if(f){f.style.strokeDashoffset=(100*left/C.auto).toFixed(2);f.style.opacity=left<C.auto?'1':'0'}}   // a full ring: no dot of the round cap
  /* a copy of the icon flies from its bubble into the goal button (CSS, real time; the countdown waits fly s) */
  function flyIcon(from){
    const to=$('.go');if(!from||!to||!from.getBoundingClientRect)return;
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    const f=from.cloneNode(true);f.classList.add('flyer');
    Object.assign(f.style,{left:a.left+'px',top:a.top+'px',width:a.width+'px',height:a.height+'px'});
    el.appendChild(f);
    const dx=b.left+b.width/2-(a.left+a.width/2),dy=b.top+b.height*.4-(a.top+a.height/2);
    requestAnimationFrame(()=>{f.style.transform=`translate(${dx}px,${dy}px) scale(.8)`;f.style.opacity='.2'});
    setTimeout(()=>f.remove(),C.fly*1000+80);
  }

  function open(opts,f){
    dom();cb=f;
    items=(opts.items||[]).map(x=>({...x,letters:x.letters||[...(x.label||'')],caught:x.caught||0}));
    views=opts.views||[];
    const item=opts.item&&items.some(x=>x.id===opts.item&&!x.won)?opts.item:null;
    o={...opts,item,view:views.some(v=>v.id===opts.view)?opts.view:views[0]&&views[0].id,on:opts.on||{}};
    left=C.auto;flyT=0;focus={row:'bot',k:'go'};
    el.hidden=false;build();
  }
  function update(dt){
    if(!cb||!el||el.hidden)return;
    if(flyT>0){flyT=Math.max(0,flyT-dt);if(!flyT)sync()}
    else if(!(ctx.talking&&ctx.talking())&&(left-=dt)<=0){left=0;go();return}
    timer();
  }
  function close(){cb=null;o=null;if(el){el.hidden=true;el.innerHTML=''}}
  const paused=()=>flyT>0||!!(ctx.talking&&ctx.talking());
  return {open,update,close,
    stageEl:()=>el&&!el.hidden?$('.stage'):null,
    info:()=>({open:!!cb&&!!el&&!el.hidden,left:+left.toFixed(2),paused:!!cb&&paused(),item:o?o.item:null,view:o?o.view:null,
      focus:{...focus},views:views.map(v=>v.id),
      items:items.map(x=>({id:x.id,won:!!x.won,worn:!!(x.won&&x.worn),in:!!o&&o.item===x.id})),
      scroll:o&&o.item?items.find(x=>x.id===o.item).letters.map((ch,i)=>i<items.find(x=>x.id===o.item).caught?ch:'_').join(''):null}),
    tap:id=>{if(!cb)return false;left=C.auto;return tap(id)},
    pick:id=>{if(!cb)return false;left=C.auto;return pick(id)},
    clear:()=>{if(!cb)return false;left=C.auto;return clear()},
    go,
  };
}
