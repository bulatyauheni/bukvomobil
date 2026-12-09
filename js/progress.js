// S3.1: what the child knows. Records how each letter goes in «Найди букву» (single player only);
// nothing in the game reads it yet (S3.2 will pick letters from it).
// ctx getters: lang ('ru'|'en'), active (find mode and no network game), hint (hint button or
//   auto compass shown this round), elapsed (seconds spent searching this round, menu time excluded).
// ctx.debug: true adds the overlay table on the P key.
//
// localStorage['bukvomobil-progress'] = {v:1, ru:{<letter>:rec}, en:{…}}, rec = {
//   n  times asked             f  found on the first try    l  found after mistakes
//   s  finds made by a shot    e  mistakes (ramming only)   c  {<letter rammed instead>: count}
//   t  search seconds of the last 5 finds                   h  finds with a hint
//   at time the letter was last asked (Date.now()) }
export const PROGRESS_KEY='bukvomobil-progress',PROGRESS_VER=1;
const LANGS=['ru','en'],NUMS=['n','f','l','s','e','h','at'],KEEP_T=5;

const num=x=>Number.isFinite(x)&&x>=0?x:0;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const empty=()=>({v:PROGRESS_VER,ru:{},en:{}});
const blank=()=>({n:0,f:0,l:0,s:0,e:0,c:{},t:[],h:0,at:0});

// Bad JSON, an old schema or a foreign shape → start over; bad fields inside a record → 0.
function clean(raw){
  if(!isObj(raw)||raw.v!==PROGRESS_VER)return empty();
  const out=empty();
  for(const lg of LANGS){
    const src=isObj(raw[lg])?raw[lg]:{};
    for(const k of Object.keys(src)){
      const r=src[k];if(!isObj(r))continue;
      const rec=blank();
      for(const f of NUMS)rec[f]=num(r[f]);
      if(isObj(r.c))for(const o of Object.keys(r.c)){const v=num(r.c[o]);if(v)rec.c[o]=v}
      if(Array.isArray(r.t))rec.t=r.t.filter(x=>Number.isFinite(x)&&x>=0).slice(-KEEP_T);
      out[lg][k]=rec;
    }
  }
  return out;
}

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

  /* a letter was asked: d is the alphabet entry, e.g. ['Б','бэ','банан','🍌'] */
  function start(d){
    cur=null;
    if(!ctx.active||!d)return;
    const lg=ctx.lang;if(!data[lg])return;
    const r=rec(lg,d[0]);r.n++;r.at=Date.now();
    cur={lang:lg,k:d[0],errs:0};save();
  }
  /* the asked letter was hit; shot: by a weapon rather than by ramming */
  function found(d,shot){
    if(!cur||!ctx.active||!d||d[0]!==cur.k){cur=null;return}
    const r=rec(cur.lang,cur.k);
    if(cur.errs)r.l++;else r.f++;
    if(shot)r.s++;
    if(ctx.hint)r.h++;
    r.t.push(Math.round(ctx.elapsed*10)/10);if(r.t.length>KEEP_T)r.t.splice(0,r.t.length-KEEP_T);
    cur=null;save();
  }
  /* the child rammed letter d instead of the asked one */
  function miss(d){
    if(!cur||!ctx.active||!d||d[0]===cur.k)return;
    const r=rec(cur.lang,cur.k);r.e++;r.c[d[0]]=(r.c[d[0]]||0)+1;cur.errs++;save();
  }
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
    let h=`<div style="margin-bottom:6px"><b>progress · ${esc(lg)}</b> · P — закрыть</div>`;
    h+=`<table style="border-collapse:collapse"><tr>${['буква','показов','успехов (1-я / после ош. / выстрел)','ошибок','ср. время, с','подсказок','путает с'].map(x=>`<th style="${th}">${x}</th>`).join('')}</tr>`;
    for(const [k,r] of rows){
      const ok=r.f+r.l,avg=r.t.length?(r.t.reduce((a,b)=>a+b,0)/r.t.length).toFixed(1):'—';
      const conf=Object.entries(r.c).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([o,v])=>`${o}×${v}`).join(' ')||'—';
      h+=`<tr><td style="${td};text-align:center;font-weight:bold">${esc(k)}</td><td style="${td}">${r.n}</td><td style="${td}">${ok} (${r.f} / ${r.l} / ${r.s})</td><td style="${td}">${r.e}</td><td style="${td}">${avg}</td><td style="${td}">${r.h}</td><td style="${td};text-align:left">${esc(conf)}</td></tr>`;
    }
    if(!rows.length)h+=`<tr><td colspan="7" style="${td};text-align:center">нет данных</td></tr>`;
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

  return {start,found,miss,reset,toggle,get data(){return data},get cur(){return cur}};
}
