// T1: deterministic test mode. Two switches, both only together with ?debug:
//   ?debug&seed=<n>      — every game random draw comes from one seed (named streams, see createRng);
//   ?debug&clock=manual  — game time and the game's timers run on a virtual clock that only the test moves
//                          (window.__g.adv); the page's frames only draw.
// Without them the game uses Math.random, performance.now() and window.setTimeout exactly as before.

// mulberry32: small, fast, good enough for a game
export function mulberry32(a){
  a|=0;
  return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
}
// createRng(seed): stream(name) → a random function of its own, derived from the seed and the name, so cosmetic
// draws (particles) never shift the gameplay draws (rows, the letter to ask). Without a seed every stream is Math.random.
export function createRng(seed){
  const streams={};
  const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};
  return {
    seed,
    stream:name=>seed==null?()=>Math.random():streams[name]||(streams[name]=mulberry32(hash(name)^Math.imul(seed|0,0x9E3779B1))),
  };
}
// createClock({manual}): now() in seconds, setTimeout / clearTimeout in ms (like window's), advance(sec) — only in
// manual mode: moves the time and fires the timers that fall due, in order.
export function createClock({manual=false}={}){
  if(!manual)return {
    manual:false,
    now:()=>performance.now()/1000,
    setTimeout:(f,ms)=>window.setTimeout(f,ms),
    clearTimeout:id=>window.clearTimeout(id),
    advance(){},
  };
  let t=0,seq=0;const timers=new Map();
  function advance(sec){
    const end=t+Math.max(0,sec);
    for(;;){
      let next=null;
      for(const [id,q] of timers)if(q.at<=end+1e-9&&(!next||q.at<next.at||q.at===next.at&&id<next.id))next={id,...q};
      if(!next)break;
      timers.delete(next.id);t=Math.max(t,next.at);
      try{next.f()}catch(e){console.error(e)}
    }
    t=end;
  }
  return {
    manual:true,
    now:()=>t,
    setTimeout:(f,ms)=>{const id=++seq;timers.set(id,{at:t+Math.max(0,+ms||0)/1000,f});return id},
    clearTimeout:id=>{timers.delete(id)},
    advance,
    get pending(){return timers.size},
  };
}
