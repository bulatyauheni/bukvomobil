// F2b: the flight's voice queue. A playtest showed that a cut-off phrase and a vowel letter glued to the word
// before it ("Лови И" → "ловии") make the voice useless, so in the flight:
//   - a phrase is never cut off by the next one: phrases wait in a queue;
//   - between phrases there is at least VOICE_CFG.gap seconds of silence; a part may ask for its own pause
//     before it (the letter and its word: "И!" … "Как индюк!");
//   - stale phrases are thrown away: push(…, {replace:true}) drops everything still waiting (the part being
//     spoken finishes), and a part with ok() is skipped if ok() is false when its turn comes.
//
// createVoiceQueue(ctx): ctx.speak(text, rate, done) starts one utterance and calls done() once when it ends
// (or fails); ctx.now() → seconds; ctx.setTimeout / ctx.clearTimeout (optional, T1: the test's virtual clock;
// window's by default). If done never comes (some browsers drop onend), a timer by the text length
// moves the queue on.
//
// push(parts, {replace}) — parts: [{text, rate?, pause?, ok?}]; the first part of a push waits at least gap
// after the last utterance, the next ones wait their own pause (default VOICE_CFG.inPause).
// clear() — drop what waits (the current utterance finishes). busy() — something speaks or waits. log — the last pushes.

export const VOICE_CFG={
  gap:.6,          // s of silence at least between two phrases
  inPause:.5,      // s between the letter and its word inside one phrase
  rate:.92,        // speech rate of the words (the island's say() uses the same)
  letterRate:.8,   // the letter alone is said slower
  perChar:.09,     // s per character at rate 1: only for the fallback timer when an utterance never reports its end
  maxWait:6,       // s: the fallback timer never waits longer
};

export function createVoiceQueue(ctx){
  const C=VOICE_CFG,setT=ctx.setTimeout||((f,ms)=>setTimeout(f,ms)),clearT=ctx.clearTimeout||(id=>clearTimeout(id));
  let q=[],speaking=null,lastEnd=-1e9,timer=0,fallback=0;
  const log=[];   // the last pushes, for the test hook: {t, texts, replace}

  function pump(){
    clearT(timer);timer=0;
    if(speaking)return;
    while(q.length&&q[0].ok&&!q[0].ok())q.shift();
    if(!q.length)return;
    const p=q[0],wait=lastEnd+p.wait-ctx.now();
    if(wait>.005){timer=setT(pump,wait*1000);return}
    q.shift();
    const rate=p.rate||C.rate;speaking=p;
    let over=false;
    const done=()=>{
      if(over)return;
      over=true;clearT(fallback);speaking=null;lastEnd=ctx.now();pump();
    };
    fallback=setT(done,Math.min(C.maxWait,.6+p.text.length*C.perChar/rate)*1000);
    try{ctx.speak(p.text,rate,done)}catch(e){done()}
  }
  function push(parts,o={}){
    log.push({t:+ctx.now().toFixed(2),texts:parts.map(p=>p.text),replace:!!o.replace});if(log.length>60)log.shift();
    if(o.replace)q=[];
    parts.forEach((p,i)=>q.push({...p,wait:i===0?C.gap:(p.pause??C.inPause)}));
    pump();
  }
  function clear(){q=[];clearT(timer);timer=0}
  return {push,clear,busy:()=>!!speaking||q.length>0,log};
}
