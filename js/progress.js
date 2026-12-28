// S3.1: what the child knows. Records how each letter goes in «Найди букву» (single player only);
// S3.2 (js/learn.js) keeps its Leitner boxes in the same records and picks letters from them.
// ctx getters: lang ('ru'|'en'), active (find mode and no network game), hint (hint button or
//   auto compass shown this round), elapsed (seconds spent searching this round, menu time excluded).
// ctx.debug: true adds the overlay table on the P key.
//
// localStorage['bukvomobil-progress'] = {v:2, ru:{<letter>:rec}, en:{…}, loc:{…}}, rec = {
//   n  times asked             f  found on the first try    l  found after mistakes
//   s  finds made by a shot    e  mistakes (ramming only)   c  {<letter rammed instead>: count}
//   t  search seconds of the last 5 finds                   h  finds with a hint
//   at time the letter was last asked (Date.now())
//   b  Leitner box: 0 new, 1 learning, 2 knows               k  fast finds in a row (S3.2)
//   sh tasks still to show the letter in full after a mistake or a missed row (L1, js/learn.js; no version bump)
//   by {island:{n,f,l,e}, flight:{n,f,l,e}}: the same counters split by where it happened (F2) }
// u = {ru:N, en:N}: how many letters are open (S3.2); missing → the learn module's start value.
// fl = {ru:N, en:N}: broom flights started in that language (F2b: the first flight gets easier tasks); missing → 0,
// added without a version bump.
// Fields b, k, u came in S3.2 without a version bump: older data reads with b=k=0 and no u.
// F2: ctx.src ('island' | 'flight') says where the events come from; rec.by counts them per source (added without
// a version bump too: older records have no by, so their totals are bigger than the sum of by).
// W1 (v2): loc = {<location id>: {items:[item ids won], part:{<item>:{ru:{w, n}, en:…}} the word and how many of its
//   letters are caught so far (L1: the word is kept, so a renamed word starts again; an old bare count is dropped),
//   last:{item: item id or null (just fly), view}} — what the location's window offers first;
//   W1v: worn:[item ids] — what the child has on now, of what was won; absent in older records: everything won is worn,
//   and the first change (a win, put on, take off) writes them all there first; [] — everything is off}.
// v1 data is kept as it is and gets an empty loc (migrate); prefs from before W1 may seed loc.<id>.last (index.html).
export const PROGRESS_KEY='bukvomobil-progress',PROGRESS_VER=2;
const LANGS=['ru','en'],NUMS=['n','f','l','s','e','h','at','k','sh'],KEEP_T=5;
export const SOURCES=['island','flight'];const BY=['n','f','l','e'];

const num=x=>Number.isFinite(x)&&x>=0?x:0;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const empty=()=>({v:PROGRESS_VER,ru:{},en:{},u:{},fl:{},loc:{}});
const ID=/^[a-z0-9_-]{1,40}$/;
const blank=()=>({n:0,f:0,l:0,s:0,e:0,c:{},t:[],h:0,at:0,b:0,k:0,sh:0,by:{}});

// Bad JSON, an old schema or a foreign shape → start over; bad fields inside a record → 0.
function clean(raw){
  if(!isObj(raw)||![1,PROGRESS_VER].includes(raw.v))return empty();
  const out=empty();
  if(isObj(raw.loc))for(const id of Object.keys(raw.loc))if(ID.test(id)){const L=cleanLoc(raw.loc[id]);if(L)out.loc[id]=L}
  if(isObj(raw.u))for(const lg of LANGS){const n=raw.u[lg];if(Number.isInteger(n)&&n>0)out.u[lg]=n}
  if(isObj(raw.fl))for(const lg of LANGS){const n=raw.fl[lg];if(Number.isInteger(n)&&n>0)out.fl[lg]=n}
  for(const lg of LANGS){
    const src=isObj(raw[lg])?raw[lg]:{};
    for(const k of Object.keys(src)){
      const r=src[k];if(!isObj(r))continue;
      const rec=blank();
      for(const f of NUMS)rec[f]=num(r[f]);
      rec.b=[0,1,2].includes(r.b)?r.b:0;
      if(isObj(r.c))for(const o of Object.keys(r.c)){const v=num(r.c[o]);if(v)rec.c[o]=v}
      if(Array.isArray(r.t))rec.t=r.t.filter(x=>Number.isFinite(x)&&x>=0).slice(-KEEP_T);
      if(isObj(r.by))for(const sc of SOURCES)if(isObj(r.by[sc])){const o={};for(const f of BY)o[f]=num(r.by[sc][f]);rec.by[sc]=o}
      out[lg][k]=rec;
    }
  }
  return out;
}

/* one location's record, or null if there is nothing usable in it */
function cleanLoc(r){
  if(!isObj(r))return null;
  const L=blankLoc();
  if(Array.isArray(r.items))L.items=[...new Set(r.items.filter(x=>typeof x==='string'&&ID.test(x)))];
  if(isObj(r.part))for(const it of Object.keys(r.part))if(ID.test(it)&&isObj(r.part[it])){
    const o={};for(const lg of LANGS){const p=r.part[it][lg];if(isObj(p)&&typeof p.w==='string'&&p.w.length<40&&Number.isInteger(p.n)&&p.n>0&&p.n<p.w.length+1)o[lg]={w:p.w,n:p.n}}
    if(Object.keys(o).length)L.part[it]=o;
  }
  if(isObj(r.last)){
    if(r.last.item===null||typeof r.last.item==='string'&&ID.test(r.last.item))L.last.item=r.last.item;
    if(typeof r.last.view==='string'&&ID.test(r.last.view))L.last.view=r.last.view;
  }
  if(Array.isArray(r.worn))L.worn=[...new Set(r.worn.filter(x=>typeof x==='string'&&ID.test(x)&&L.items.includes(x)))];
  return L;
}
const blankLoc=()=>({items:[],part:{},last:{}});

export function createProgress(ctx){
  let data=load(),cur=null; // cur: the round being timed {lang, k: letter, errs}

  function load(){
    try{const s=localStorage.getItem(PROGRESS_KEY);return s?clean(JSON.parse(s)):empty()}
    catch(e){return empty()}
  }
  function save(){
    try{localStorage.setItem(PROGRESS_KEY,JSON.stringify(data))}catch(e){} // private mode, full storage
    if(box&&box.style.display!=='none')draw();
  }
  const rec=(lg,k)=>data[lg][k]||(data[lg][k]=blank());
  const srcOf=()=>SOURCES.includes(ctx.src)?ctx.src:'island';
  // per-source counter (F2)
  const bump=(r,src,f)=>{const o=r.by[src]||(r.by[src]={n:0,f:0,l:0,e:0});o[f]++};

  /* a letter was asked: d is the alphabet entry, e.g. ['Б','бэ','банан','🍌'] */
  function start(d){
    cur=null;
    if(!ctx.active||!d)return;
    const lg=ctx.lang;if(!data[lg])return;
    const r=rec(lg,d[0]),src=srcOf();r.n++;r.at=Date.now();bump(r,src,'n');
    cur={lang:lg,k:d[0],errs:0,src};save();
  }
  /* the asked letter was hit; shot: by a weapon rather than by ramming.
     Returns the round for js/learn.js: {lang, k, first, shot, hint, sec, src}, or null */
  function found(d,shot){
    if(!cur||!ctx.active||!d||d[0]!==cur.k){cur=null;return null}
    const r=rec(cur.lang,cur.k);
    if(cur.errs)r.l++;else r.f++;
    bump(r,cur.src,cur.errs?'l':'f');
    if(shot)r.s++;
    if(ctx.hint)r.h++;
    const sec=Math.round(ctx.elapsed*10)/10,res={lang:cur.lang,k:cur.k,first:!cur.errs,shot:!!shot,hint:!!ctx.hint,sec,src:cur.src};
    r.t.push(sec);if(r.t.length>KEEP_T)r.t.splice(0,r.t.length-KEEP_T);
    cur=null;save();return res;
  }
  /* the child rammed letter d instead of the asked one. Returns {lang, k: the asked letter, src} or null */
  function miss(d){
    if(!cur||!ctx.active||!d||d[0]===cur.k)return null;
    const r=rec(cur.lang,cur.k);r.e++;r.c[d[0]]=(r.c[d[0]]||0)+1;cur.errs++;bump(r,cur.src,'e');save();
    return {lang:cur.lang,k:cur.k,src:cur.src};
  }
  /* F2b: a broom flight starts in language lg; returns how many flights there were before it */
  function flew(lg){
    if(!LANGS.includes(lg))return 0;
    const n=data.fl[lg]||0;data.fl[lg]=n+1;save();return n;
  }
  /* ---------- W1: locations ---------- */
  const locRec=id=>data.loc[id]||(data.loc[id]=blankLoc());
  /* L1: letters of word w (language lg) caught before; a part kept for another word (renamed since) is dropped */
  function caught(id,item,lg,w){
    const p=((data.loc[id]||{}).part||{})[item],o=p&&p[lg];
    if(!o)return 0;
    if(o.w===w)return o.n;
    part(id,item,lg,0);return 0;
  }
  /* a copy of a location's record: {items, part, last, worn?} */
  function loc(id){const L=data.loc[id]||blankLoc();return JSON.parse(JSON.stringify(L))}
  /* W1v: what is worn of what was won (an old record without worn: all of it) */
  function wornOf(id){const L=data.loc[id];return L?(Array.isArray(L.worn)?L.worn:L.items).slice():[]}
  const wornRec=L=>Array.isArray(L.worn)?L.worn:(L.worn=L.items.slice());   // the first change writes the old "all" down
  /* the item is won: it is the child's and put on at once, its half-caught word is forgotten */
  function own(id,item){
    const L=locRec(id);
    if(!L.items.includes(item)){const w=wornRec(L);L.items.push(item);if(!w.includes(item))w.push(item)}
    delete L.part[item];save();
  }
  /* W1v: put a won item on (on = true) or take it off; an item not won cannot be worn → false */
  function wear(id,item,on){
    const L=data.loc[id];if(!L||!L.items.includes(item))return false;
    const w=wornRec(L),i=w.indexOf(item);
    if(on&&i<0)w.push(item);else if(!on&&i>=0)w.splice(i,1);
    save();return true;
  }
  /* n letters of the item's word w in language lg are caught (0: none) */
  function part(id,item,lg,n,w){
    if(!LANGS.includes(lg))return;
    const L=locRec(id),o=L.part[item]||(L.part[item]={});
    if(n>0&&typeof w==='string')o[lg]={w,n};else delete o[lg];
    if(!Object.keys(o).length)delete L.part[item];
    save();
  }
  /* what was chosen in the window: {item (id or null), view} */
  function last(id,o){const L=locRec(id);L.last={...L.last,...o};save()}

  function reset(){
    data=empty();cur=null;
    try{localStorage.removeItem(PROGRESS_KEY)}catch(e){}
    if(box)draw();
  }

  /* ---------- debug table (P key, ?debug only) ---------- */
  let box=null;
  const esc=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  function draw(){
    const lg=ctx.lang,rows=Object.entries(data[lg]||{}).sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0]));
    const td='padding:2px 8px;text-align:right;white-space:nowrap',th=td+';color:#ffd36b';
    const BOX=['новая','учится','знает'],ASK={show:'показ',late:'позже',hide:'скрыта'},L=ctx.learn&&ctx.learn();   // L1: the chip's level
    let h=`<div style="margin-bottom:6px"><b>progress · ${esc(lg)}</b> · P — закрыть</div>`;
    if(L)h+=`<div style="margin-bottom:6px">открыто ${L.open.length} из ${L.total}: ${esc(L.open.join(' '))}</div>`;
    h+=`<table style="border-collapse:collapse"><tr>${['буква','коробка','подсказка','показов','успехов (1-я / после ош. / выстрел)','ошибок','ср. время, с','подсказок','путает с','остров: пок/усп/ош','полёт: пок/усп/ош'].map(x=>`<th style="${th}">${x}</th>`).join('')}</tr>`;
    for(const [k,r] of rows){
      const ok=r.f+r.l,avg=r.t.length?(r.t.reduce((a,b)=>a+b,0)/r.t.length).toFixed(1):'—';
      const conf=Object.entries(r.c).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([o,v])=>`${o}×${v}`).join(' ')||'—';
      h+=`<tr><td style="${td};text-align:center;font-weight:bold">${esc(k)}</td><td style="${td}">${r.b} ${BOX[r.b]}${r.k?' · '+r.k+' подряд':''}</td><td style="${td}">${L&&L.levelOf?ASK[L.levelOf(k)]:'—'}${r.sh?' · ещё '+r.sh:''}</td><td style="${td}">${r.n}</td><td style="${td}">${ok} (${r.f} / ${r.l} / ${r.s})</td><td style="${td}">${r.e}</td><td style="${td}">${avg}</td><td style="${td}">${r.h}</td><td style="${td};text-align:left">${esc(conf)}</td>${SOURCES.map(sc=>{const o=r.by[sc];return `<td style="${td}">${o?`${o.n} / ${o.f+o.l} / ${o.e}`:'—'}</td>`}).join('')}</tr>`;
    }
    if(!rows.length)h+=`<tr><td colspan="11" style="${td};text-align:center">нет данных</td></tr>`;
    box.innerHTML=h+'</table>';
  }
  function toggle(){
    if(!box){
      box=document.createElement('div');box.id='progressDbg';
      box.style.cssText='position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:9999;max-height:85vh;overflow:auto;'+
        'background:rgba(20,24,40,.92);color:#fff;font:13px/1.35 ui-monospace,Menlo,monospace;padding:10px 12px;border-radius:10px;display:none';
      document.body.appendChild(box);
    }
    const on=box.style.display==='none';box.style.display=on?'block':'none';if(on)draw();
  }
  if(ctx.debug)addEventListener('keydown',e=>{
    if(e.code!=='KeyP'||e.repeat||(e.target&&e.target.tagName==='INPUT'))return;
    toggle();
  });

  return {start,found,miss,reset,toggle,flew,rec,save,loc,own,wear,wornOf,part,caught,last,get data(){return data},get cur(){return cur}};
}
