// S2.0: the phrase catalogue. Everything the game says aloud is built from phrases/ru.json and phrases/en.json
// (id → text), so the set is finite and is recorded as audio files (S2.3: audio/<lang>/<id>.mp3, tools/tts.mjs).
// Texts on screen stay in T (index.html).
//
// A catalogue entry is a chunk: one recording. A line is what the game says at one moment: an array of utterances for
// the voice queue. S2.3: an utterance is one whole phrase, glued recordings sound torn; only the game code is a chain.
//   letter.<X>  the letter alone (ru consonants: the sound, "Ммм!")   word.<X>  its anchor word   like.<X>  "Как в слове мяч!"
//   end.1…20    the flight's result ("Молодец! Пять букв!")           got.<bot>, win.<bot>        code.prefix + digit.0…9
// Rule (a playtest, F2b): the letter is always an utterance of its own, slower, and never comes after its word.
// Names typed by players are never said (an endless set, and not ours to say); robots have names in the catalogue.
//
// createPhrases(ctx): ctx.queue (js/voice-queue.js), ctx.lang getter, ctx.alpha(lg) → the alphabet, ctx.onError(msg),
// ctx.voice (optional) — a promise: the list of recordings is here (or failed), the first line waits for it.
//   say(id, params, {replace, ok, keep}) — id: a line of LINES or a plain chunk id. replace drops what still waits in
//       the queue (the phrase being said always ends); ok() is checked when the queue gets to it; keep (F3): a later
//       replace does not drop this line.
//   said(part) — called by the queue's speak: logs what was really said ({lg, ids, text}), for the test.
//   all(lg) — every line with every parameter: [{id, params, parts:[{ids, text}]}] (the game code: every digit).

import {VOICE_CFG} from './voice-queue.js?v=dev';

export const LANGS=['ru','en'];
export const NUM_MAX=20;        // the biggest number with a recording; a longer catch is "Много букв!"
const PRAISE=5,BOTS=3,PLACES=['castle','vampire','swamp','ginger','mill','light','park'],POWERS=['shield','turbo','rapid','repair'];

const V=VOICE_CFG;
const one=(...ids)=>({ids});                                                   // one utterance
const letter=d=>({ids:['letter.'+d[0]],rate:V.letterRate,pause:V.gap});        // the letter alone, slower
const like=d=>one('like.'+d[0]);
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
  got:({d,bot=0})=>[...LINES.free({d}),one('got.'+(bot||'someone'))],   // race: somebody else
  win:({me,bot=0})=>[one('win.'+(me?'me':bot||'someone'))],
  end:({n})=>[one('end.'+(!n?'none':n>NUM_MAX?'many':n))],
  power:({k})=>[one('power.'+k)],
  place:({id})=>[one('place.'+id)],
  code:({code})=>[one('code.prefix',...String(code).split('').map(c=>'digit.'+c))],
  // W1: collecting a word in flight — the letter alone first, then the word it is in ("Ккк!" … "Как в слове кот!")
  wcollect:({w})=>[one('collect.'+w)],
  wfirst:({d,w})=>[one('collect.'+w),letter(d),one('inword.'+w)],   // the flight's first task says the word first
  wtask:({d,w})=>[letter(d),one('inword.'+w)],
  wwrong:({d,w})=>[one('oops'),letter(d),one('inword.'+w)],
  wdone:({w})=>[one('done.'+w)],
};
const PLAIN=['start','hello','station.yaga','ammo.empty','car.broken','hint.left','hint.right','boom','apple','feather','rest'];   // said as they are

/* every set of parameters a line can get; words: the registered location words [{w, ru:'КОТ', en:'CAT'}] */
function cases(alpha,words=[],lg='ru'){
  const W=words.map(x=>({w:x.w})),WL=words.flatMap(x=>[...new Set([...(x[lg]||'')])].map(ch=>alpha.find(d=>d[0]===ch)).filter(Boolean).map(d=>({d,w:x.w})));
  const L=alpha.map(d=>({d})),upto=(n,f)=>Array.from({length:n},(_,i)=>f(i));
  return {
    task:L,again:L,new:L,wrong:L,free:L,
    found:L.flatMap(p=>upto(PRAISE,praise=>({...p,praise}))),
    got:L.flatMap(p=>upto(BOTS+1,bot=>({...p,bot}))),
    win:[{me:true},...upto(BOTS+1,bot=>({bot}))],
    end:[...upto(NUM_MAX+2,n=>({n})),{n:35}],
    power:POWERS.map(k=>({k})),place:PLACES.map(id=>({id})),
    code:[{code:'0123'},{code:'4567'},{code:'8999'}],
    wcollect:W,wfirst:WL,wtask:WL,wwrong:WL,wdone:W,
  };
}

export function createPhrases(ctx){
  const cat={},log=[],extra=new Set(),words=[];
  let ready=false,early=null;
  const fail=m=>(ctx.onError||console.error)('phrases: '+m);

  /* a line as parts for the queue, or null if it or one of its chunks is not in the catalogue */
  function build(id,params={},lg=ctx.lang){
    const C=cat[lg]||{},line=LINES[id]?LINES[id](params):PLAIN.includes(id)||extra.has(id)?[one(id)]:null;
    if(!line){fail(`no line "${id}"`);return null}
    const lost=line.flatMap(p=>p.ids).filter(i=>!(i in C));
    if(lost.length){fail(`"${id}" (${lg}): not in the catalogue: ${lost.join(', ')}`);return null}
    return line.map(p=>({...p,lg,text:p.ids.map(i=>C[i]).join(' ')}));
  }
  function say(id,params,o={}){
    if(!ready){early=[id,params,o];return}        // the files are still loading: the last line waits for them
    const parts=build(id,params);
    if(parts)ctx.queue.push(o.ok||o.keep?parts.map(p=>({...p,...(o.ok?{ok:o.ok}:{}),...(o.keep?{keep:true}:{})})):parts,{replace:!!o.replace});
  }
  function hush(){early=null;ctx.queue.clear()}
  function said(p){log.push({lg:p.lg,ids:p.ids,text:p.text});if(log.length>2000)log.shift()}
  function all(lg){
    const K=cases(ctx.alpha(lg),words,lg),out=[];
    for(const id of Object.keys(LINES))for(const params of K[id])out.push({id,params,parts:build(id,params,lg)||[]});
    for(const id of [...PLAIN,...extra])out.push({id,params:{},parts:build(id,{},lg)||[]});
    return out;
  }
  /* a lost request must not leave the child without the voice: a few tries, then the game goes on silent */
  async function load(){
    const file=async lg=>{const r=await fetch(`./phrases/${lg}.json?v=dev`);if(!r.ok)throw new Error(`${lg}.json: ${r.status}`);return r.json()};
    for(let n=0;;n++){
      try{
        const F=await Promise.all(LANGS.map(file));await ctx.voice;
        LANGS.forEach((lg,i)=>cat[lg]=Object.assign(F[i],cat[lg]||{}));ready=true;   // lines registered early (W1) stay
        if(early){const e=early;early=null;say(...e)}
        return;
      }catch(e){
        if(n>=4){fail('the catalogue did not load, no voice: '+e.message);return}
        await new Promise(ok=>window.setTimeout(ok,1000*(n+1)));
      }
    }
  }
  /* W1: a location brings plain lines (its host's) and words; texts: optional {lg:{id:text}} for a location whose
     lines are not in phrases/*.json (the test's toy location) */
  function register({plain=[],words:ws=[],texts=null}={}){
    plain.forEach(id=>extra.add(id));
    for(const x of ws)if(!words.some(q=>q.w===x.w))words.push(x);
    if(texts)for(const lg of Object.keys(texts))Object.assign(cat[lg]||(cat[lg]={}),texts[lg]);
  }
  load();
  return {say,hush,said,build,all,register,log,catalog:cat,get ready(){return ready},get words(){return words.slice()}};
}
