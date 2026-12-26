// F2: letters in flight — the tasks. The voice says "Catch M!", a row of 2–3 letters comes at the rider,
// the child moves into the right letter's lane.
//
// S2.3: the voice sets the pace. One task row at a time: once it has passed the rider, the nearest row that is still
// ≥ TASK_CFG.minShow s away gets its letters (it flew in empty, or with a star that turns into them):
//   - a new task: when everything said before is over, so the letters flash up together with the letter's sound, and
//     not sooner than TASK_CFG.minGap s after the last showing;
//   - the same task again (a wrong letter, a missed row): the voice has already asked; the letters show as soon as
//     what it is saying will be over by the time they reach the rider.
// So the anchor word is heard at every showing, and letters never change under the child's eyes.
//
// Who is asked and what counts is the learning modules' business (js/learn.js, js/progress.js), reached through
// ctx.lesson (wired in index.html):
//   begin() / end()  the flight starts / stops writing letter stats (source 'flight')
//   pick(prev)       → {d, fresh} the letter to ask (LEARN.pickTarget), fresh: just opened
//   decoy(d)         → the open letter most often confused with d, or null (LEARN.decoy)
//   open()           → alphabet entries of the open letters
//   start(d) / found(d) / miss(d, asked)   PROGRESS.start, LEARN.found(PROGRESS.found), LEARN.miss(PROGRESS.miss)
//   celebrate(d)     the island's new-letter party: fanfare and the "New letter!" card
//   line(id, d)      optional (W1): → [line id, params] to say a task line its own way, or null
//   level(d)         optional (L1): → 'show' | 'late' | 'hide', how much the chip shows this task (LEARN.level, take)
//   slip(d)          optional (L1): a row of d went by uncaught — show it again in its next tasks (LEARN.slip)
// eng (from runner.js): setSlot(slot, kind, d), lanes, rnd, speed(), feel(name),
//   onRight(slot), onWrong(slot), t() (round time).
//
// F2b: what the voice says (a playtest: a vowel letter glued to the word before it, "Лови И" → "ловии").
// The letter is always said alone, first, slower, as its own phrase, and never after a word; then a pause and
// the anchor word of the letter from the alphabet data (the word and picture above the island's cubes):
//   task         "И!" … "Как в слове индюк!"
//   wrong letter "Ой!" … "И!" … "Как в слове индюк!"   (the wrong letter is not named)
//   missed row   "И!" … "Как в слове индюк!"            (one format everywhere: easier for the child)
//   new letter   "Новая буква!" … "М!" … "Как в слове мяч!"
//   hint         "Лети вправо!" / "Лети влево!" — once a task, only if TASK_CFG.hintAfter s went by since the
//                letters showed and the rider has not moved; dropped if the rider moves before it is said
// A right letter and stars get no words (sound and the rider's face only). The lines are eng.say(id, params, opts)
// (js/phrases.js, over js/voice-queue.js): nothing is cut off, a new task drops what still waits from the old one.
// eng.ahead() → the rows on their way to the rider, the nearest first; eng.voiceLeft() → s until the voice is free.
// eng.lane() (the rider's lane, −1…1, −1 = left on screen), eng.moves() (lane
// changes so far).
// F3: eng.clear(row, lane, riderLane) (lane indexes 0…lanes−1, optional) — false when a hazard of the arsenal
// (js/runner-arsenal.js) would stand in the way to a right letter in that lane: the right letter goes elsewhere, or
// onto a later row. A row holding a thing (r.item) never gets letters.
//
// F2b: learning to fly.
//   - The right letter never shows in the rider's lane (the lane the rider is in, or moving to, when the letters
//     show): the child always has to move. A decoy may stand there.
//   - Coaching: in the first TASK_CFG.coachTasks tasks of every flight a showing is coached — a blinking arrow on
//     screen towards the right letter and the on-screen ← or → button lit (drawn by runner.js from coachDir()).
//     It comes back after TASK_CFG.failsBack failures in a row (a missed row or a wrong letter) and goes out after
//     TASK_CFG.rightsOut right letters in a row.
//   - In the child's very first flight (reset({first:true})) the first TASK_CFG.nearTasks tasks put the right
//     letter in a lane next to the rider: one press. Later coaching does not bring this back.

export const TASK_CFG={
  decoys:[1,2],      // decoys per task row (one or two, at random)
  minShow:3,         // the letters must show at least this many seconds before the rider (checked, see minShow)
  minGap:3.2,        // S2.3: s at least between two showings, however short the phrases are
  freshShow:4.5,     // S2.3: a new letter's line is longer ("New letter!" first): its row is this far, if there is one
  hintAfter:1.5,     // s after the letters show with no move: "Fly right/left!" (L1: and a 'late' chip gets its letter)
  coachTasks:3,      // F2b: the first tasks of every flight are coached (arrow + lit button)
  failsBack:2,       //   coaching comes back after this many failures in a row (missed rows or wrong letters)
  rightsOut:2,       //   and goes out after this many right letters in a row
  nearTasks:5,       //   in the first flight ever, the first tasks put the right letter one lane from the rider
};

export function createLetterTasks(eng,lesson){
  const C=TASK_CFG;
  let target=null,      // alphabet entry being asked
    armed=null,         // the task row whose letters are showing
    reason='first',     // why the next row is armed: first | right | wrong | missed
    fresh=false,        // the target was just opened (the new-letter party is due when it shows)
    since=0,            // round time when the current task first showed (for the progress time)
    shownT=0,shownMv=0,hinted=false,   // this showing: round time, eng.moves() then, the hint was checked
    hintSaid=false,     // the voice hint was given for this task (once a task)
    level='show',revealed=true,   // L1: how much the chip shows this task (lesson.level), and whether the letter is on it
    first=false,        // the child's first flight
    back=false,fails=0,rights=0,   // coaching came back; failures / right letters in a row
    st;                 // counters for the hook
  function reset(o={}){
    target=null;armed=null;reason='first';fresh=false;since=0;shownT=0;shownMv=0;hinted=false;hintSaid=false;level='show';revealed=true;
    first=!!o.first;back=false;fails=0;rights=0;
    st={asked:0,tasks:0,right:0,wrong:0,missed:0,hints:0,coached:0,inLane:0,minShow:Infinity,log:[]};
  }
  reset();

  function choose(){
    const prev=target,p=lesson.pick(prev);
    if(!p)return false;
    target=p.d;fresh=!!p.fresh;st.tasks++;hintSaid=false;
    return true;
  }
  /* letters for a task row: the right one in a random lane, 1–2 decoys in other lanes (the usual mix-up first) */
  function dress(r){
    const N=eng.lanes,rnd=eng.rnd;
    const open=lesson.open().filter(d=>d[0]!==target[0]);
    const want=Math.min(open.length,C.decoys[0]+Math.floor(rnd()*(C.decoys[1]-C.decoys[0]+1)),N-1);
    const picks=[],dk=lesson.decoy(target),D=dk&&open.find(d=>d[0]===dk);
    if(D)picks.push(D);
    const rest=open.filter(d=>d!==D);
    while(picks.length<want&&rest.length)picks.push(rest.splice(Math.floor(rnd()*rest.length),1)[0]);
    const lanes=[...Array(N).keys()];
    for(let i=lanes.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[lanes[i],lanes[j]]=[lanes[j],lanes[i]]}
    // the right letter: never in the rider's lane; in the first flight's first tasks, next to it
    const me=eng.lane()+(N-1)/2,near=first&&st.tasks<=C.nearTasks;
    const free=l=>l!==me&&(!eng.clear||eng.clear(r,l,me));
    let can=lanes.filter(l=>free(l)&&(!near||Math.abs(l-me)===1));
    if(!can.length)can=lanes.filter(free);
    if(!can.length)return null;     // F3: every way is blocked on this row: a later row
    const at=can[0];lanes.splice(lanes.indexOf(at),1);lanes.unshift(at);
    r.slots.forEach(s=>eng.setSlot(s,null));
    eng.setSlot(r.slots[lanes[0]],'letter',target);
    picks.forEach((d,i)=>eng.setSlot(r.slots[lanes[i+1]],'letter',d));
    return {lane:at-(N-1)/2,rider:me-(N-1)/2,near};
  }
  /* show the letters of row r and say the task */
  function arm(r){
    if(!target&&!choose())return false;
    const at=dress(r);
    if(!at)return false;
    armed=r;r.task=true;r.result=null;st.asked++;
    r.coach=st.tasks<=C.coachTasks||back;if(r.coach)st.coached++;
    if(at.lane===at.rider)st.inLane++;
    const show=-r.s/eng.speed();st.minShow=Math.min(st.minShow,show);
    shownT=eng.t();shownMv=eng.moves();hinted=false;
    const n=target;
    if(reason==='first'||reason==='right'){
      // L1: a new letter is always shown; otherwise the lesson says how much (a task of it starts: take = true)
      level=fresh||!lesson.level?'show':lesson.level(n);revealed=level==='show';
      lesson.start(n);since=eng.t();
      if(fresh)lesson.celebrate(n);
      say(fresh?'new':'task',n);
      fresh=false;
    }
    // after a wrong letter or a missed row the voice has already asked again (see hit, passed)
    st.log.push({t:+eng.t().toFixed(2),k:target[0],why:reason,show:+show.toFixed(2),task:st.tasks,lane:at.lane,rider:at.rider,near:at.near,coach:r.coach,level});
    return true;
  }
  /* a new task's phrases replace whatever still waits in the queue */
  // W1: a lesson may say a task its own way (js/runner-word.js: "… Как в слове кот!"): line(id, d) → [line id, params] or null
  const say=(id,d)=>{const L=lesson.line&&lesson.line(id,d);if(L)eng.say(L[0],L[1],{replace:true});else eng.say(id,{d},{replace:true})};

  /* a row kept for a task just came to life: it flies in empty */
  function row(r){r.task=true;r.result=null;r.slots.forEach(s=>eng.setSlot(s,null))}
  /* no letters on the way: show them on the nearest row far enough, when the voice allows it (see the top) */
  function next(){
    if(armed||(st.asked&&eng.t()-shownT<C.minGap-1e-6))return;
    const left=eng.voiceLeft(),again=reason==='wrong'||reason==='missed';
    if(!again&&left>.02)return;
    const need=again?Math.max(C.minShow,left):C.minShow,far=eng.ahead().filter(r=>!r.item&&-r.s/eng.speed()>=need);
    const f=fresh&&far.find(r=>-r.s/eng.speed()>=C.freshShow);
    for(const r of f?[f,...far.filter(q=>q!==f)]:far)if(arm(r))break;
  }
  /* the rider flew into a letter of the armed row */
  function hit(s,r){
    if(r!==armed||r.result||!target)return;
    if(s.d&&s.d[0]===target[0]){
      r.result='right';st.right++;
      fails=0;if(++rights>=C.rightsOut)back=false;
      lesson.found(target);eng.onRight(s);
    }else if(s.d){
      r.result='wrong';st.wrong++;fail();
      lesson.miss(s.d,target);eng.onWrong(s);shown();
      say('wrong',target);
    }
  }
  function fail(){rights=0;if(++fails>=C.failsBack)back=true}
  /* L1: after a mistake or a missed row the letter is on the chip again (the lesson shows it in the next tasks too) */
  function shown(){level='show';revealed=true}
  /* the armed row passed the rider: next task, or the same one again */
  function passed(r){
    if(r!==armed)return;
    armed=null;
    if(r.result==='right'){reason='right';choose()}
    else if(r.result==='wrong')reason='wrong';
    else{reason='missed';st.missed++;fail();shown();if(lesson.slip)lesson.slip(target);say('again',target)}
  }
  /* every frame while flying: the hint, once a showing, if the child has not moved since the letters showed.
     L1: at the same moment a 'late' chip gets its letter; together they are one hint */
  function tick(){
    next();
    if(!armed||armed.result||!target||eng.t()-shownT<C.hintAfter||eng.moves()!==shownMv)return;
    const reveal=level==='late'&&!revealed;
    let dir=0;
    if(!hinted&&!hintSaid){
      const s=armed.slots.find(s=>s.d&&s.d[0]===target[0]);
      if(s){hinted=true;dir=Math.sign(s.lane-eng.lane())}   // 0: already in the right lane, nothing to say
    }
    if(!reveal&&!dir)return;
    if(reveal)revealed=true;
    st.hints++;st.log.push({t:+eng.t().toFixed(2),k:target[0],why:'hint',dir,reveal,task:st.tasks});
    if(!dir)return;
    hintSaid=true;
    const row=armed,mv=shownMv;
    // stale if the child moves or the row is done before the queue gets to it
    eng.say(dir<0?'hint.left':'hint.right',{},{ok:()=>armed===row&&!row.result&&eng.moves()===mv});
  }
  /* a task row got recycled before it was armed (round end, view change) */
  function drop(r){if(armed===r)armed=null}

  /* F2b: the coached showing's direction: −1 / 1 towards the right letter, 0 when not coached or already there */
  function coachDir(){
    if(!armed||armed.result||!armed.coach||!target)return 0;
    const s=armed.slots.find(s=>s.d&&s.d[0]===target[0]);
    return s?Math.sign(s.lane-eng.lane()):0;
  }
  /* L1: what the chip shows: {level, shown} — shown: the letter is on it */
  const ask=()=>({level,shown:revealed||level==='show'});
  return {reset,row,hit,passed,drop,tick,coachDir,ask,
    get target(){return target},get armed(){return armed},get count(){return st.tasks},get asked(){return st.asked},
    taskSec:()=>Math.max(0,eng.t()-since),
    info:()=>({target:target&&target[0],armedLane:armed?(armed.slots.find(s=>s.d&&target&&s.d[0]===target[0])||{}).lane:null,
      armedS:armed?+armed.s.toFixed(2):null,...ask(),first,back,fails,rights,coach:!!(armed&&armed.coach),...st,log:st.log.slice(-40),head:st.log.filter(e=>e.why!=="hint").slice(0,12),hintTasks:st.log.filter(e=>e.why==="hint").map(e=>e.task)})};
}
