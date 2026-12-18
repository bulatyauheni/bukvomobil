// S2.0: the voice of the device. The only place in the game that touches window.speechSynthesis (the smoke test checks).
// What to say and when is decided elsewhere: js/phrases.js (the catalogue, say()) and js/voice-queue.js (the queue).
//
// createSpeech(ctx): ctx.code(lg) → 'ru-RU' | 'en-US'; ctx.want(lg) → the voice name picked in the menu, if any;
// ctx.onVoices() — the list of voices arrived or changed later (not called while createSpeech runs).
// speak(text, {rate, lg}, done) — one utterance; never cuts off what is being said; done() once it ends or fails.
// stop() — silence now (leaving to the menu). list(lg) — voices for the language, the best first. current(lg).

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
  function list(lg){
    const code=ctx.code(lg).toLowerCase(),c2=code.slice(0,2);
    return voices.filter(v=>norm(v.lang).startsWith(c2)).sort((a,b)=>vScore(b,code)-vScore(a,code));
  }
  function current(lg){const L=list(lg),want=ctx.want(lg);return L.find(v=>v.name===want)||L[0]||null}
  function speak(text,{rate,lg},done){
    if(!SS){done();return}
    try{
      const u=new SpeechSynthesisUtterance(text),v=current(lg);
      u.lang=v?v.lang:ctx.code(lg);if(v)u.voice=v;
      u.rate=rate;u.pitch=PITCH;u.onend=u.onerror=()=>done();SS.speak(u);
    }catch(e){done()}
  }
  function stop(){if(SS)SS.cancel()}
  function load(){try{voices=SS.getVoices()}catch(e){}}
  if(SS){load();SS.onvoiceschanged=()=>{load();ctx.onVoices()}}   // the menu fills its list itself on start
  return {speak,stop,list,current};
}
