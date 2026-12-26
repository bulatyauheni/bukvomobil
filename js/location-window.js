// W1: a location's window — what the child sees after standing in its circle, before the flight.
//   1. «За чем летим?»  «Просто полетать» and the shop's items (big pictures, the word under each; won ones have a ✓
//      and cannot be chosen again). Skipped when the shop is empty.
//   2. «Как летим?»     the views the location offers. Skipped when it offers one.
// Mouse, touch, or the arrow keys + Enter / Space; Esc goes back to the island. The last choice is lit, and starts by
// itself after AUTO s with no key pressed (the clock is the game's: update(dt), so tests run it on the virtual clock).
// The texts are plain DOM in #locWin (index.html has the CSS); nothing here knows a location.
//
// createLocationWindow(ctx): ctx.T() → texts (loc_what, loc_how, loc_just, view_<id>)
//   open(o, cb): o = {items:[{id, pic, label, won}], views:[{id, label}], item (lit first: id or null), view, el}
//                cb({item, view}) when chosen, cb(null) on Esc
//   update(dt)   the countdown          close()   hide it, no callback          info()   for tests

export const WINDOW_CFG={
  auto:8,   // s with no key before the lit card starts by itself
};
export const VIEW_PICS={flee:'💨',behind:'🧹',charge:'🎯'};

export function createLocationWindow(ctx){
  const C=WINDOW_CFG;
  let el=null,o=null,cb=null,screen=null,cards=[],sel=0,left=0;
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  // a picture is an emoji, or a path to an image (the `pic` field of the data)
  const pic=p=>/\.(png|webp|jpe?g|svg)$/i.test(p||'')?`<img src="${esc(p)}" alt="">`:esc(p||'');

  function dom(){
    if(el)return el;
    el=document.getElementById('locWin');
    if(!el){el=document.createElement('div');el.id='locWin';document.body.appendChild(el)}
    el.hidden=true;
    el.addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(!b||b.disabled)return;sel=+b.dataset.k;pick()});
    addEventListener('keydown',key,true);
    return el;
  }
  function key(e){
    if(!cb||el.hidden)return;
    const k=e.code;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyD','Enter','Space','NumpadEnter','Escape'].includes(k)){e.preventDefault();e.stopImmediatePropagation()}
    else return;
    if(e.repeat&&(k==='Enter'||k==='Space'))return;
    left=C.auto;
    if(k==='Escape'){const f=cb;close();f(null);return}
    if(k==='Enter'||k==='Space'||k==='NumpadEnter'){pick();return}
    const dir=k==='ArrowLeft'||k==='ArrowUp'||k==='KeyA'?-1:1;
    for(let n=1;n<=cards.length;n++){const j=(sel+dir*n+cards.length)%cards.length;if(!cards[j].off){sel=j;break}}
    draw();
  }

  function show(which){
    screen=which;left=C.auto;
    if(which==='what'){
      cards=[{id:null,pic:'⭐',label:ctx.T().loc_just},...o.items.map(it=>({id:it.id,pic:it.pic,label:it.label,won:it.won,off:it.won}))];
      sel=Math.max(0,cards.findIndex(c=>c.id===o.item&&!c.off));
    }else{
      cards=o.views.map(v=>({id:v.id,pic:VIEW_PICS[v.id]||'✈️',label:v.label}));
      sel=Math.max(0,cards.findIndex(c=>c.id===o.view));
    }
    draw();
  }
  function draw(){
    const T=ctx.T();
    el.innerHTML=`<div class="panel"><h2>${esc(screen==='what'?T.loc_what:T.loc_how)}</h2><div class="cards">`+
      cards.map((c,k)=>`<button data-k="${k}" class="card${k===sel?' sel':''}${c.won?' won':''}"${c.off?' disabled':''} aria-pressed="${k===sel}">`+
        `<span class="pic">${pic(c.pic)}</span><span class="lbl">${esc(c.label)}</span>${c.won?'<span class="tick">✓</span>':''}`+
        (k===sel?`<i class="auto" style="animation-duration:${C.auto}s"></i>`:'')+`</button>`).join('')+
      `</div></div>`;
    el.dataset.screen=screen;
    const b=el.querySelector('.sel');try{b&&b.focus({preventScroll:true})}catch(_){}
  }
  function pick(){
    const c=cards[sel];if(!c||c.off)return;
    if(screen==='what'){o.chosen=c.id;if(o.views.length>1){show('how');return}o.view=o.views[0]&&o.views[0].id}
    else o.view=c.id;
    const f=cb,res={item:screen==='what'?c.id:o.chosen,view:o.view};close();f(res);
  }

  function open(opts,f){
    dom();o={...opts,chosen:opts.item??null};cb=f;el.hidden=false;
    if(o.items.length)show('what');
    else if(o.views.length>1){o.chosen=null;show('how')}
    else{const res={item:null,view:o.views[0]&&o.views[0].id};cb=null;el.hidden=true;f(res);return}
  }
  function update(dt){
    if(!cb||!el||el.hidden)return;
    if((left-=dt)<=0)pick();
  }
  function close(){cb=null;screen=null;if(el){el.hidden=true;el.innerHTML=''}}
  return {open,update,close,
    info:()=>({open:!!cb&&!!el&&!el.hidden,screen,sel,left:+left.toFixed(2),cards:cards.map(c=>({id:c.id,won:!!c.won,off:!!c.off}))}),
    /* tests: the card with this id, as if clicked */
    choose(id){const k=cards.findIndex(c=>c.id===id);if(k<0||cards[k].off)return false;sel=k;pick();return true},
  };
}
