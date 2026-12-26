// W1: collecting a word in flight — a location's shop item is won by catching the letters of its word in order.
// It is a lesson for js/runner-letters.js wrapped around the usual one (index.html LESSON): while the word is not
// complete, the task is always its next letter; the stats, boxes and decoys stay the usual lesson's business.
// Once the word is complete the flight goes on with the usual tasks.
//
// The voice (js/phrases.js, the same format as every task): the first task of the flight
//   "Собираем слово кот!" … "Ккк!" … "Как в слове кот!"       (wfirst)
// then "Ооо!" … "Как в слове кот!" (wtask), a wrong letter "Ой!" … "Ооо!" … "Как в слове кот!" (wwrong), a missed row the
// same as a task; the word complete: "Собрали слово кот!" (wdone), then the host's own line (ctx.give).
// No new letters open while a word is collected (the usual lesson's pick is not asked).
//
// createWordLesson(base, o): base — the usual lesson; o = {
//   letters: the word as an array of glyphs ('КОТ' → ['К','О','Т']), w: its phrase key ('yaga.cat'), from: letters caught
//   before (a word half-caught in an earlier flight), entry(glyph) → the alphabet entry, pic: the item's picture,
//   onLetter(n) — n letters are caught now (saved by the caller), onDone() — the word is complete,
//   el: the runner's element (the party goes there), top: its top bar (the slots go there; F4a), say(id, params, opts) }

export function createWordLesson(base,o){
  const L=o.letters,N=L.length;
  let i=Math.max(0,Math.min(N,o.from|0)),firstSaid=false,slots=null,party=null;
  const collecting=()=>i<N;
  const want=d=>collecting()&&d&&d[0]===L[i];

  /* ---------- on screen: the word's slots under the top bar, the caught letters bright, the next one waiting ---------- */
  function ui(){
    if(!o.el)return;
    if(!slots){
      slots=document.createElement('div');slots.id='runWord';slots.className='chip';
      (o.top||o.el).appendChild(slots);   // F4a: in the top bar, where the time bar was
    }
    slots.hidden=false;
    slots.innerHTML=(o.pic?`<span class="pic">${o.pic}</span>`:'')+L.map((ch,k)=>`<i class="${k<i?'on':k===i?'next':''}">${k<i?ch:''}</i>`).join('');
    slots.dataset.n=i;
  }
  function celebrate(){
    if(!o.el)return;
    if(!party){party=document.createElement('div');party.id='runWin';o.el.appendChild(party)}
    party.innerHTML=`<div class="pic">${o.pic||'⭐'}</div><div class="w">${L.join('')}</div>`;
    party.className='';void party.offsetWidth;party.className='on';
  }

  const lesson={
    ...base,
    begin(){const n=base.begin();ui();return n},
    end(){base.end()},
    /* the next letter of the word; the usual pick once it is complete */
    pick(prev){
      if(!collecting())return base.pick(prev);
      const d=o.entry(L[i]);
      return d?{d,fresh:false}:base.pick(prev);
    },
    found(d){
      const r=base.found(d);
      if(want(d)){
        i++;ui();o.onLetter&&o.onLetter(i);
        if(!collecting()){
          celebrate();
          o.say('wdone',{w:o.w},{keep:true});
          o.onDone&&o.onDone();
        }
      }
      return r;
    },
    /* the word's own lines while it is collected (js/runner-letters.js asks before every task line) */
    line(id,d){
      if(!want(d))return null;
      if(id==='task'||id==='new'||id==='again'){const f=!firstSaid;firstSaid=true;return [f?'wfirst':'wtask',{d,w:o.w}]}
      if(id==='wrong')return ['wwrong',{d,w:o.w}];
      return null;
    },
    /* the task chip shows the item's picture while its word is collected */
    pic(d){return want(d)?o.pic||null:null},
    /* glyphs to build before the flight: the open letters and the word's */
    glyphs(){return [...new Set([...base.open().map(d=>d[0]),...L])]},
  };
  return {
    lesson,
    get caught(){return i},get done(){return !collecting()},
    /* the flight is over: hide what is on screen */
    hide(){if(slots)slots.hidden=true;if(party)party.className=''},
    info:()=>({letters:L.join(''),caught:i,done:!collecting(),w:o.w,slots:slots&&!slots.hidden?[...slots.querySelectorAll('i')].map(e=>e.textContent||'_').join(''):null,party:!!(party&&party.className==='on')}),
  };
}
