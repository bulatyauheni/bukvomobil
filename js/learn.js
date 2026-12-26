// S3.2: Leitner boxes and the growing letter set for «Найди букву» (single player only).
// The game starts with a few letters, asks the hard ones more often and opens a new one when
// most of the open letters are known. Boxes live in the progress records (js/progress.js):
// rec.b box 0 new / 1 learning / 2 knows, rec.k streak of fast finds; data.u[lang] letters open.
// ctx: progress (createProgress API), lang and active getters, alpha(lang) → alphabet entries.
// L1: how much the task chip shows (level): show — the letter; late — "?" until the hint time (the letter comes then);
// hide — the letter is not shown, it is heard. From the box and the streak (LEARN_CFG.ask); a mistake or a missed row
// shows the letter again for the next LEARN_CFG.ask.again tasks of it (rec.sh).

/* Every threshold in one place, to tune after playtests. */
export const LEARN_CFG={
  start:6,           // letters open in a new profile
  up:[2,2],          // fast finds in a row to move up: box 0→1, box 1→2
  fastSec:25,        // a find counts as fast below this many seconds (and first try, no hint, by ramming)
  missBox:1,         // ramming a wrong letter drops the asked one to this box (a lower box stays)
  weight:[3,3,1],    // how often a letter in box 0 / 1 / 2 is asked
  unlockBelow:3,     // a new letter opens when at most this many open letters are below «knows»
  decoyMin:14,       // the letter most often confused with the asked one lands this close to it, m
  decoyMax:30,       //   (14 m is the closest two letters may stand anyway)
  // L1: the chip's level from [box, fast finds in a row]: at least this → late / hide (below late: show)
  ask:{late:[1,1],hide:[2,2],again:2},   // again: tasks of a letter shown in full after its mistake or missed row
};
export const LEARN_ORDER={
  ru:'А У О И Ы М С Х Ш Л Н Р К П Т З Й Г В Д Б Ж Е Ь Я Ю Ё Ч Э Ц Щ Ф Ъ'.split(' '),
  en:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
};

export function createLearn(ctx){
  const P=ctx.progress,CFG=LEARN_CFG;
  let pending=null; // {lang, k}: a letter just opened, to be asked next

  const order=()=>LEARN_ORDER[ctx.lang]||[];
  const nOpen=()=>Math.min(order().length,Math.max(1,P.data.u[ctx.lang]||CFG.start));
  const openKeys=()=>order().slice(0,nOpen());
  const box=k=>{const r=P.data[ctx.lang]&&P.data[ctx.lang][k];return r?r.b:0};
  const entry=k=>ctx.alpha(ctx.lang).find(d=>d[0]===k)||null;

  /* may letter d stand on the island / be asked? Always yes outside the learning mode */
  function allowed(d){return !ctx.active||!d||openKeys().includes(d[0])}

  /* open the next letter in the order; it is asked first. Returns its alphabet entry or null */
  function unlockNext(){
    const n=nOpen();if(n>=order().length)return null;
    P.data.u[ctx.lang]=n+1;const k=order()[n];
    P.rec(ctx.lang,k);P.save();pending={lang:ctx.lang,k};
    return entry(k);
  }
  /* called before a new letter is asked: the letter just opened, if any (opens one when it is time) */
  function takeNew(){
    if(!ctx.active)return null;
    if(!pending||pending.lang!==ctx.lang){
      pending=null;
      if(openKeys().filter(k=>box(k)<2).length<=CFG.unlockBelow)unlockNext();
    }
    const p=pending;pending=null;
    return p?entry(p.k):null;
  }
  /* weighted choice among candidate letters L (objects with .d) */
  function pickWeighted(list){
    const w=list.map(L=>CFG.weight[box(L.d[0])]??1),sum=w.reduce((a,b)=>a+b,0);
    let r=(ctx.rnd||Math.random)()*sum;   // T1: a seeded stream with ?debug&seed
    for(let i=0;i<list.length;i++){r-=w[i];if(r<0)return list[i]}
    return list[list.length-1];
  }
  /* F2: the next letter to ask in flight — a just-opened letter first (takeNew), otherwise a weighted pick among
     the open letters, not the previous one again. Only composes the rules above. → {d, fresh} or null */
  function pickTarget(prev){
    if(!ctx.active)return null;
    const nw=takeNew();if(nw)return {d:nw,fresh:true};
    const keys=openKeys(),pool=keys.filter(k=>keys.length<2||!prev||k!==prev[0]).map(k=>({d:entry(k)})).filter(L=>L.d);
    return pool.length?{d:pickWeighted(pool).d,fresh:false}:null;
  }
  /* the open letter the child most often rams instead of d, or null */
  function decoy(d){
    if(!ctx.active||!d)return null;
    const r=P.data[ctx.lang]&&P.data[ctx.lang][d[0]];if(!r)return null;
    const open=openKeys();
    const k=Object.entries(r.c).filter(([o])=>o!==d[0]&&open.includes(o)).sort((a,b)=>b[1]-a[1])[0];
    return k?k[0]:null;
  }

  /* boxes follow the round results reported by PROGRESS.found / PROGRESS.miss */
  function found(res){
    if(!res||!ctx.active)return;
    const r=P.rec(res.lang,res.k);
    if(res.shot)return; // a shot neither raises nor lowers
    if(res.first&&!res.hint&&res.sec<CFG.fastSec){
      r.k++;
      if(r.b<2&&r.k>=CFG.up[r.b]){r.b++;r.k=0}
    }else r.k=0;
    P.save();
  }
  function miss(res){
    if(!res||!ctx.active)return;
    const r=P.rec(res.lang,res.k);r.b=Math.min(r.b,CFG.missBox);r.k=0;r.sh=CFG.ask.again;P.save();   // L1: shown again
  }

  /* L1: the chip's level for letter k: 'show' | 'late' | 'hide'. take: a task of k starts now, so one of the shown-again
     tasks after a mistake is used up. Outside the learning mode always 'show' */
  function level(k,take){
    if(!ctx.active)return 'show';
    const r=P.data[ctx.lang]&&P.data[ctx.lang][k];if(!r)return 'show';
    const lv=levelOf(k);
    if(r.sh>0&&take){r.sh--;P.save()}
    return lv;
  }
  /* the level from the record alone, whatever the mode (the P table) */
  function levelOf(k){
    const r=P.data[ctx.lang]&&P.data[ctx.lang][k];if(!r||r.sh>0)return 'show';
    const A=CFG.ask,at=t=>r.b>t[0]||r.b===t[0]&&r.k>=t[1];
    return at(A.hide)?'hide':at(A.late)?'late':'show';
  }
  /* L1: a mistake or a missed row on letter k: its next tasks show it again */
  function slip(k){
    if(!ctx.active||!k)return;
    P.rec(ctx.lang,k).sh=CFG.ask.again;P.save();
  }

  /* debug (__g.learn) */
  function setBox(k,b,streak=0){   // L1: and the streak (the chip's level comes from both); the shown-again tasks end
    const r=P.rec(ctx.lang,k);r.b=Math.max(0,Math.min(2,b|0));r.k=Math.max(0,streak|0);r.sh=0;P.save();
  }

  return {cfg:CFG,allowed,takeNew,pickWeighted,pickTarget,decoy,found,miss,unlockNext,setBox,level,levelOf,slip,
    get open(){return openKeys()},get total(){return order().length},
    boxes:()=>Object.fromEntries(openKeys().map(k=>[k,box(k)]))};
}
