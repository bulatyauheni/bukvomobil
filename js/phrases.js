// S2.0: the phrase catalogue. Everything the game says aloud is built from phrases/ru.json and phrases/en.json
// (id → text), so the set is finite and can be recorded as audio files. Texts on screen stay in T (index.html).
//
// A catalogue entry is a chunk: one future recording. A line is what the game says at one moment: an array of
// utterances for the voice queue, each made of one or more chunks said in one breath ("Как в слове" + "мяч!").
//   letter.<X>  the letter alone ("Эм!")        word.<X>  its anchor word     anchor.prefix  "Как в слове"
//   num.1…20 + letters.one|few|many             the flight's result           digit.0…9      the game code
// Rule (a playtest, F2b): the letter is always an utterance of its own, slower, and never comes after its word.
// Names typed by players are never said (an endless set, and not ours to say); robots have names in the catalogue.
//
// createPhrases(ctx): ctx.queue (js/voice-queue.js), ctx.lang getter, ctx.alpha(lg) → the alphabet, ctx.onError(msg).
//   say(id, params, {replace, ok}) — id: a line of LINES or a plain chunk id. replace drops what still waits in
//       the queue (the phrase being said always ends); ok() is checked when the queue gets to it.
//   said(part) — called by the queue's speak: logs what was really said ({lg, ids, text}), for the test.
//   all(lg) — every line with every parameter: [{id, params, parts:[{ids, text}]}] (the game code: every digit).

import {VOICE_CFG} from './voice-queue.js?v=dev';

export const LANGS=['ru','en'];
export const NUM_MAX=20;        // the biggest number with a recording; a longer catch is "Много букв!"
const PRAISE=5,BOTS=3,PLACES=['castle','vampire','swamp','ginger','mill','light','park'],POWERS=['shield','turbo','rapid','repair'];

// which form of "letter" goes with n ≤ NUM_MAX: 1 буква, 2–4 буквы, 5–20 букв (in English both plurals are "letters")
export const form=n=>n===1?'one':n<=4?'few':'many';

const V=VOICE_CFG;
const one=(...ids)=>({ids});                                                   // one utterance
const letter=d=>({ids:['letter.'+d[0]],rate:V.letterRate,pause:V.gap});        // the letter alone, slower
const like=d=>one('anchor.prefix','word.'+d[0]);
const ask=d=>[letter(d),like(d)];

/* id → (params) → utterances. d: an alphabet entry [glyph, name, word, picture, inside-the-word] */
const LINES={
  // letters: the island and the flight say them the same way
  task:({d})=>ask(d),
  again:({d})=>ask(d),
  new:({d})=>[one('new.letter'),...ask(d)],
  wrong:({d})=>[one('oops'),...ask(d)],                                        // the wrong letter is not named
  // a letter was hit on the island; the anchor word alone, or "Как в слове" when the letter is inside it (Ъ, Ы, Ь, X)
  free:({d})=>[letter(d),d[4]?like(d):one('word.'+d[0])],
  found:({d,praise=0})=>[...LINES.free({d}),one('praise.'+praise)],
  got:({d,bot=0})=>[...LINES.free({d}),bot?one('bot.'+bot,'got.suffix'):one('got.someone')],   // race: somebody else
  win:({me,bot=0})=>[me?one('win.me'):bot?one('win.prefix','bot.'+bot):one('win.someone')],
  end:({n})=>[!n?one('end.none'):n>NUM_MAX?one('praise.0','end.many'):one('praise.0','num.'+n,'letters.'+form(n))],
  power:({k})=>[k==='repair'?one('power.repair'):one('power.'+k,'power.press')],
  place:({id})=>[one('place.'+id)],
  code:({code})=>[one('code.prefix',...String(code).split('').map(c=>'digit.'+c))],
};
const PLAIN=['start','hello','station.yaga','ammo.empty','car.broken','hint.left','hint.right'];   // said as they are

/* every set of parameters a line can get */
function cases(alpha){
  const L=alpha.map(d=>({d})),upto=(n,f)=>Array.from({length:n},(_,i)=>f(i));
  return {
    task:L,again:L,new:L,wrong:L,free:L,
    found:L.flatMap(p=>upto(PRAISE,praise=>({...p,praise}))),
    got:L.flatMap(p=>upto(BOTS+1,bot=>({...p,bot}))),
    win:[{me:true},...upto(BOTS+1,bot=>({bot}))],
    end:[...upto(NUM_MAX+2,n=>({n})),{n:35}],
    power:POWERS.map(k=>({k})),place:PLACES.map(id=>({id})),
    code:[{code:'0123'},{code:'4567'},{code:'8999'}],
  };
}

export function createPhrases(ctx){
  const cat={},log=[];
  let ready=false,early=null;
  const fail=m=>(ctx.onError||console.error)('phrases: '+m);

  /* a line as parts for the queue, or null if it or one of its chunks is not in the catalogue */
  function build(id,params={},lg=ctx.lang){
    const C=cat[lg]||{},line=LINES[id]?LINES[id](params):PLAIN.includes(id)?[one(id)]:null;
    if(!line){fail(`no line "${id}"`);return null}
    const lost=line.flatMap(p=>p.ids).filter(i=>!(i in C));
    if(lost.length){fail(`"${id}" (${lg}): not in the catalogue: ${lost.join(', ')}`);return null}
    return line.map(p=>({...p,lg,text:p.ids.map(i=>C[i]).join(' ')}));
  }
  function say(id,params,o={}){
    if(!ready){early=[id,params,o];return}        // the files are still loading: the last line waits for them
    const parts=build(id,params);
    if(parts)ctx.queue.push(o.ok?parts.map(p=>({...p,ok:o.ok})):parts,{replace:!!o.replace});
  }
  function hush(){early=null;ctx.queue.clear()}
  function said(p){log.push({lg:p.lg,ids:p.ids,text:p.text});if(log.length>2000)log.shift()}
  function all(lg){
    const K=cases(ctx.alpha(lg)),out=[];
    for(const id of Object.keys(LINES))for(const params of K[id])out.push({id,params,parts:build(id,params,lg)||[]});
    for(const id of PLAIN)out.push({id,params:{},parts:build(id,{},lg)||[]});
    return out;
  }
  /* a lost request must not leave the child without the voice: a few tries, then the game goes on silent */
  async function load(){
    const file=async lg=>{const r=await fetch(`./phrases/${lg}.json?v=dev`);if(!r.ok)throw new Error(`${lg}.json: ${r.status}`);return r.json()};
    for(let n=0;;n++){
      try{
        const F=await Promise.all(LANGS.map(file));
        LANGS.forEach((lg,i)=>cat[lg]=F[i]);ready=true;
        if(early){const e=early;early=null;say(...e)}
        return;
      }catch(e){
        if(n>=4){fail('the catalogue did not load, no voice: '+e.message);return}
        await new Promise(ok=>window.setTimeout(ok,1000*(n+1)));
      }
    }
  }
  load();
  return {say,hush,said,build,all,log,catalog:cat,get ready(){return ready}};
}
