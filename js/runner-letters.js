// F2: letters in flight — the tasks. The voice says "Catch M!", a row of 2–3 letters comes at the rider,
// the child moves into the right letter's lane.
//
// Every 2nd row is a task row (RUNNER_CFG.rowGapK makes rows twice as far apart, so that is every ~3.2 s).
// A task row flies in empty (only its lane marks); its letters flash up together with "Catch M!" at the moment
// the task row before it passes the rider, i.e. ≥ 3 s before it reaches the rider. So a repeat or the next task
// is always known before the letters show, and letters never change under the child's eyes.
//
// Who is asked and what counts is the learning modules' business (js/learn.js, js/progress.js), reached through
// ctx.lesson (wired in index.html):
//   begin() / end()  the flight starts / stops writing letter stats (source 'flight')
//   pick(prev)       → {d, fresh} the letter to ask (LEARN.pickTarget), fresh: just opened
//   decoy(d)         → the open letter most often confused with d, or null (LEARN.decoy)
//   open()           → alphabet entries of the open letters
//   start(d) / found(d) / miss(d, asked)   PROGRESS.start, LEARN.found(PROGRESS.found), LEARN.miss(PROGRESS.miss)
//   celebrate(d)     the island's new-letter party: fanfare and the "New letter!" card
// eng (from runner.js): setSlot(slot, kind, d), lanes, rnd, speed(), say(text), T() (texts), feel(name),
//   onRight(slot), onWrong(slot), t() (round time).

export const TASK_CFG={
  decoys:[1,2],      // decoys per task row (one or two, at random)
  minShow:3,         // the letters must show at least this many seconds before the rider (checked, see minShow)
};

export function createLetterTasks(eng,lesson){
  const C=TASK_CFG;
  let target=null,      // alphabet entry being asked
    armed=null,         // the task row whose letters are showing
    waiting=null,       // the next task row, flying in empty
    reason='first',     // why the next row is armed: first | right | wrong | missed
    fresh=false,        // the target was just opened (the new-letter party is due when it shows)
    since=0,            // round time when the current task first showed (for the progress time)
    st;                 // counters for the hook
  function reset(){
    target=null;armed=null;waiting=null;reason='first';fresh=false;since=0;
    st={asked:0,tasks:0,right:0,wrong:0,missed:0,minShow:Infinity,log:[]};
  }
  reset();

  function choose(){
    const prev=target,p=lesson.pick(prev);
    if(!p)return false;
    target=p.d;fresh=!!p.fresh;st.tasks++;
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
    r.slots.forEach(s=>eng.setSlot(s,null));
    eng.setSlot(r.slots[lanes[0]],'letter',target);
    picks.forEach((d,i)=>eng.setSlot(r.slots[lanes[i+1]],'letter',d));
  }
  /* show the letters of row r and say the task */
  function arm(r){
    if(!target&&!choose()){r.task=false;return}
    armed=r;waiting=null;r.result=null;
    dress(r);st.asked++;
    const show=-r.s/eng.speed();st.minShow=Math.min(st.minShow,show);
    st.log.push({t:+eng.t().toFixed(2),k:target[0],why:reason,show:+show.toFixed(2)});
    const T=eng.T(),n=target;
    if(reason==='first'||reason==='right'){
      lesson.start(n);since=eng.t();
      if(fresh){lesson.celebrate(n);eng.say(T.newL+' '+T.run_catch(n))}
      else eng.say(T.run_catch(n));
      fresh=false;
    }
    // after a wrong letter or a missed row the voice has already asked again (see passed)
  }

  /* a row just came to life: a task row is armed now, or waits for the one ahead to pass */
  function row(r){
    r.task=true;r.result=null;r.slots.forEach(s=>eng.setSlot(s,null));
    if(armed)waiting=r;else arm(r);
  }
  /* the rider flew into a letter of the armed row */
  function hit(s,r){
    if(r!==armed||r.result||!target)return;
    if(s.d&&s.d[0]===target[0]){
      r.result='right';st.right++;
      lesson.found(target);eng.onRight(s);
    }else if(s.d){
      r.result='wrong';st.wrong++;
      lesson.miss(s.d,target);eng.onWrong(s);
      eng.say(eng.T().run_wrong(s.d,target));
    }
  }
  /* the armed row passed the rider: next task, or the same one again */
  function passed(r){
    if(r!==armed)return;
    armed=null;
    if(r.result==='right'){reason='right';choose()}
    else if(r.result==='wrong')reason='wrong';
    else{reason='missed';st.missed++;eng.say(eng.T().run_again(target))}
    if(waiting)arm(waiting);
  }
  /* a task row got recycled before it was armed (round end, view change) */
  function drop(r){if(waiting===r)waiting=null;if(armed===r)armed=null}

  return {reset,row,hit,passed,drop,
    get target(){return target},get armed(){return armed},
    taskSec:()=>Math.max(0,eng.t()-since),
    info:()=>({target:target&&target[0],armedLane:armed?(armed.slots.find(s=>s.d&&target&&s.d[0]===target[0])||{}).lane:null,
      armedS:armed?+armed.s.toFixed(2):null,waiting:!!waiting,...st,log:st.log.slice(-40)})};
}
