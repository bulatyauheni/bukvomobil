// S2.3: the game's voice. Lumi — recordings from audio/<lang>/ (made by tools/tts.mjs) — and, for a phrase without
// one, the voice of the device (S2.0). The only place in the game that touches window.speechSynthesis (the smoke test
// checks). What to say and when is decided elsewhere: js/phrases.js (the catalogue, say()) and js/voice-queue.js.
//
// createSpeech(ctx): ctx.code(lg) → 'ru-RU' | 'en-US'; ctx.want(lg) → the voice name picked in the menu, if any;
// ctx.onVoices() — the list of voices arrived or changed (not called while createSpeech runs); ctx.audio() → the page's
// AudioContext or null; ctx.onStart({by:'lumi'|'device', ids, text, lg, dur}) — a phrase starts sounding.
// ctx.silent (the test's virtual clock): recordings are not loaded or played, a phrase ends after its length from the
// manifest on ctx.setTimeout.
// speak({ids, text, lg}, rate, done) — one utterance; never cuts off what is being said; done() once it ends or fails.
// length({ids, lg}) → s the recordings last, 0 if the device will speak. stop() — silence now (leaving to the menu).
// preload(lg, first) — fetch the recordings ahead, the ids of `first` before the others. ready — the lists are here.
// list(lg) — voices for the menu, the best first. current(lg).

export const LUMI='Lumi';
const LANGS=['ru','en'],AT_ONCE=4;
const LOAD_WAIT=1500;        // ms a phrase waits for its recording before the device says it

/* joke voices of macOS and robots go to the end of the list */
const FUNNY=/albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|zarvox|trinoids|whisper|jester|organ|superstar|good news|deranged|hysterical|junior|ralph|fred|kathy|grandma|grandpa|rocko|eddy|flo\b|reed|sandy|shelley|novelty/i;
const PITCH=1.05;
const norm=l=>l.replace('_','-').toLowerCase();
function vScore(v,code){
  const n=v.name;let s=0;
  if(/natural|neural/i.test(n))s+=100;
  if(/premium/i.test(n))s+=90;
  if(/enhanced|улучш|расшир/i.test(n))s+=80;
  if(/online/i.test(n))s+=40;
  if(/google/i.test(n))s+=60;
  if(/milena|svetlana|dariya|samantha|\bava\b|allison|jenny|aria|zoe|susan|karen|moira/i.test(n))s+=20;
  if(FUNNY.test(n))s-=300;
  if(norm(v.lang)===code)s+=5;
  return s;
}

export function createSpeech(ctx){
  const SS=window.speechSynthesis;
  let voices=[];
  const lumi={name:LUMI},man={},clips=new Map();      // man[lg]: id → {file, dur, v}; clips: url → {buf, wait}
  let now=null,job=0;                                 // the utterance being said; the latest preload

  /* ---------- the recordings ---------- */
  const url=(lg,id)=>`./audio/${lg}/${encodeURIComponent(man[lg][id].file)}?h=${man[lg][id].v}`;   // v changes with the file: no stale cache
  const files=p=>p.ids&&current(p.lg)===lumi&&p.ids.every(i=>man[p.lg][i])?p.ids.map(i=>url(p.lg,i)):null;
  const length=p=>files(p)?p.ids.reduce((s,i)=>s+man[p.lg][i].dur,0):0;
  let decoder=null;
  function clip(u){
    let c=clips.get(u);
    if(!c){
      c={buf:null,wait:(async()=>{
        const r=await fetch(u);if(!r.ok)throw new Error(r.status);
        const data=await r.arrayBuffer();
        if(!decoder)decoder=new (window.OfflineAudioContext||window.webkitOfflineAudioContext)(1,1,24000);   // works before the first click
        return c.buf=await new Promise((ok,no)=>decoder.decodeAudioData(data,ok,no));
      })()};
      clips.set(u,c);c.wait.catch(()=>clips.delete(u));      // a lost file is asked for again next time
    }
    return c;
  }
  function preload(lg,first=[]){
    const my=++job;
    if(ctx.silent||!man[lg]||current(lg)!==lumi)return;
    const ids=[...new Set([...first,...Object.keys(man[lg])])].filter(i=>man[lg][i]);
    const next=async()=>{while(my===job&&ids.length)try{await clip(url(lg,ids.shift())).wait}catch(e){}};
    for(let i=0;i<AT_ONCE;i++)next();
  }
  function play(me,U){
    const ac=ctx.audio(),B=U.map(u=>clips.get(u).buf);
    if(!ac)return false;
    let at=ac.currentTime+.01;
    me.src=B.map(b=>{const s=ac.createBufferSource();s.buffer=b;s.connect(ac.destination);s.start(at);at+=b.duration;return s});
    me.src[B.length-1].onended=me.end;
    return true;
  }
  async function lumiSays(me,p,rate,U){
    const say=()=>ctx.onStart&&ctx.onStart({by:'lumi',ids:p.ids,text:p.text,lg:p.lg,dur:length(p)});
    if(ctx.silent){say();ctx.setTimeout(me.end,length(p)*1000);return}
    try{
      if(!U.every(u=>clips.get(u)?.buf))await Promise.race([Promise.all(U.map(u=>clip(u).wait)),new Promise((_,no)=>window.setTimeout(()=>no(new Error('slow')),LOAD_WAIT))]);
      if(me.over||now!==me)return;
      if(play(me,U)){say();return}
    }catch(e){}
    if(!me.over&&now===me)deviceSays(me,p,rate);
  }

  /* ---------- the device ---------- */
  function device(lg){
    const code=ctx.code(lg).toLowerCase(),c2=code.slice(0,2);
    return voices.filter(v=>norm(v.lang).startsWith(c2)).sort((a,b)=>vScore(b,code)-vScore(a,code));
  }
  function deviceSays(me,p,rate){
    if(ctx.onStart)ctx.onStart({by:'device',ids:p.ids,text:p.text,lg:p.lg,dur:0});
    if(!SS){me.end();return}
    try{
      const u=new SpeechSynthesisUtterance(p.text),L=device(p.lg),v=L.find(v=>v.name===ctx.want(p.lg))||L[0];
      u.lang=v?v.lang:ctx.code(p.lg);if(v)u.voice=v;
      u.rate=rate;u.pitch=PITCH;u.onend=u.onerror=()=>me.end();SS.speak(u);
    }catch(e){me.end()}
  }

  /* ---------- both ---------- */
  function list(lg){const L=device(lg);return man[lg]?[lumi,...L]:L}
  function current(lg){const L=list(lg),want=ctx.want(lg);return L.find(v=>v.name===want)||L[0]||null}
  function speak(p,rate,done){
    const me={over:false,src:null,end(){if(me.over)return;me.over=true;if(now===me)now=null;done()}},U=files(p);
    now=me;
    if(U)lumiSays(me,p,rate,U);else deviceSays(me,p,rate);
  }
  function stop(){
    if(SS)SS.cancel();
    const me=now;if(!me)return;
    if(me.src)me.src.forEach(s=>{try{s.stop()}catch(e){}});
    me.end();
  }
  function load(){try{voices=SS.getVoices()}catch(e){}}
  if(SS){load();SS.onvoiceschanged=()=>{load();ctx.onVoices()}}   // the menu fills its list itself on start
  /* no list of recordings (offline, a broken publish): the device speaks, as before */
  const ready=Promise.all(LANGS.map(async lg=>{
    for(let n=0;n<2;n++)try{
      const r=await fetch(`./audio/${lg}/manifest.json?v=dev`);if(!r.ok)throw new Error(r.status);
      const m=await r.json();if(Object.keys(m).length)man[lg]=m;
      return;
    }catch(e){}
  })).then(()=>ctx.onVoices());
  return {speak,stop,list,current,length,preload,ready,manifest:man};
}
