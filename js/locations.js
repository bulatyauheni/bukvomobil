// W1: the location engine. A location of the island is data (js/locations/<id>.js, listed in js/locations/index.js)
// plus its models (js/locations/<id>-models.js). The engine turns it into:
//   - a station on the island (js/stations.js): its circle and icon, the voice inviting;
//   - a station mode: the window (js/location-window.js: the item for the goal, the view; the hero on a 3D stage,
//     js/location-showcase.js; won things put on and off there) → the flight (js/runner.js) set up from
//     the data: theme, view, chaser, arsenal, ride; an item chosen → its word is collected (js/runner-word.js);
//   - what is won and worn (W1v: the child takes things off and on in the window) is on the flight hero, and on the
//     island car (things with a car size) — js/wear.js;
//   - progress (js/progress.js, loc.<id>): items won and worn, words half-caught, the last choice.
// Nothing here is about one location: a new one needs no change in this file (docs/ARCHITECTURE.md, «Как добавить
// локацию»).
//
// createLocations(ctx): ctx = {THREE, stations, runner, progress, phrases, say(id, params, opts), T() → texts,
//   lesson (the usual lesson, index.html LESSON), entry(glyph) → alphabet entry of the current language, celebrate(),
//   car() → the island car {g, body}, talking() → a phrase is said or waits (W1v: the window's countdown waits),
//   getters: lang, gfx (0 fast, 1 nice, 2 super)}
//   register(data, models?, texts?)  add a location; models: the models module itself (else data.models is imported,
//                                    relative to js/locations/); texts: {lg:{id:text}} lines not in phrases/*.json
//   update(dt, t)   every island frame (what rides on the car moves)        dressCar()   after the car changed
//   ready           a promise: every location's models are loaded            info(id)     for tests

import {createLocationWindow} from './location-window.js?v=dev';
import {createShowcase} from './location-showcase.js?v=dev';
import {createWordLesson} from './runner-word.js?v=dev';
import {createWear} from './wear.js?v=dev';

const BASE=new URL('./locations/',import.meta.url);
export const SLOTS=['head','back','behind','broom'];
// W1v: what an item gives the hero (shop[].gives): only 'look' for now — it is for looks; effects come later
export const GIVES=['look'];
/* W1v: the host names an item in the window (its own voice): one phrase per item, the location in the id */
export const itemLine=(L,it)=>`item.${L.id}.${it.id}`;

/* a location's data must hold what the engine needs; a clear error, not a broken flight later */
export function checkLocation(L,views){
  const bad=[],isStr=x=>typeof x==='string'&&!!x;
  if(!/^[a-z0-9_-]+$/.test(L&&L.id||''))bad.push('id');
  const H=L.host||{};if(!isStr(H.speaker))bad.push('host.speaker');if(!H.voice||!isStr(H.voice.name)||!isStr(H.voice.style))bad.push('host.voice');
  if(!H.lines||!isStr(H.lines.hello))bad.push('host.lines.hello');
  const S=L.station||{};if(!isStr(S.pad)||!Array.isArray(S.at)||S.at.length!==2||!isStr(S.icon)||!isStr(S.call))bad.push('station');
  const F=L.flight||{};
  if(!Array.isArray(F.views)||!F.views.length||F.views.some(v=>views&&!views.includes(v)))bad.push('flight.views');
  if(!F.views||!F.views.includes(F.view))bad.push('flight.view');
  if(!Array.isArray(L.shop))bad.push('shop');
  else L.shop.forEach((it,i)=>{if(!/^[a-z0-9_-]+$/.test(it.id||'')||!it.word||!isStr(it.word.ru)||!isStr(it.word.en)||!isStr(it.wear)||!GIVES.includes(it.gives)
    ||L.shop.findIndex(x=>x.id===it.id)!==i)bad.push(`shop[${i}]`)});
  const W=L.window&&L.window.theme;
  if(W&&(!Array.isArray(W.sky)||W.sky.length!==3||!W.sky.every(isStr)||W.far&&(!isStr(W.far.d)||!isStr(W.far.color))))bad.push('window.theme');
  if(L.shop&&L.shop.length&&!H.lines.give)bad.push('host.lines.give');
  if(bad.length)throw new Error(`location "${L&&L.id}": bad ${bad.join(', ')}`);
}
/* the view the window lights first: the last one, if the location still offers it */
const F_view=(L,P)=>L.flight.views.includes(P.last.view)?P.last.view:L.flight.view;
/* the phrase ids a location adds: its host's lines and item names, its station's call and its words' (js/phrases.js) */
export function locationPhrases(L){
  const w=it=>L.id+'.'+it.id,items=L.shop.map(it=>itemLine(L,it));
  return {
    plain:[...Object.values(L.host.lines),...items,L.station.call],   // said as they are: the host's lines and item names (its voice), the call (Lumi)
    words:L.shop.map(it=>({w:w(it),ru:it.word.ru,en:it.word.en})),
    ids:[...Object.values(L.host.lines),...items,L.station.call,...L.shop.flatMap(it=>['collect.','inword.','done.'].map(p=>p+w(it)))],
  };
}

export function createLocations(ctx){
  const {THREE}=ctx,locs=new Map(),loads=[];
  const win=createLocationWindow({T:ctx.T,talking:()=>!!(ctx.talking&&ctx.talking())});
  const wear=createWear({THREE});
  const stage=createShowcase({THREE,wear,gfx:()=>ctx.gfx??1,talking:()=>!!(ctx.talking&&ctx.talking())});
  let cur=null;      // the open location's state: {L, phase: 'window' | 'flight', word}

  /* everything won anywhere and worn now, as worn things: [{key, model}] (in the shops' order: a later one wins its slot) */
  function worn(){
    const out=[];
    for(const {L,models} of locs.values()){
      if(!models)continue;
      const have=ctx.progress.wornOf(L.id);
      for(const it of L.shop)if(have.includes(it.id)&&models.wear&&models.wear[it.wear])out.push({key:L.id+'/'+it.id,model:models.wear[it.wear]});
    }
    return out;
  }
  function dressCar(){const R=ctx.car&&ctx.car();if(R)wear.car(R,worn())}

  function register(L,models,texts){
    checkLocation(L,Object.keys(ctx.runner.hook.views||{}));
    if(locs.has(L.id))throw new Error(`location "${L.id}" is already there`);
    const rec={L,models:null};locs.set(L.id,rec);
    const P=locationPhrases(L);
    ctx.phrases.register({plain:P.plain,words:P.words,texts});
    const load=(models?Promise.resolve(models):import(new URL(L.models,BASE).href)).then(m=>{
      rec.models=m;
      for(const it of L.shop)if(!m.wear||!m.wear[it.wear]||!SLOTS.includes(m.wear[it.wear].slot))console.warn(`location "${L.id}": no wear model "${it.wear}"`);
      if(L.flight.chaser&&!(m.chasers&&m.chasers[L.flight.chaser.model]))console.warn(`location "${L.id}": no chaser "${L.flight.chaser.model}"`);
      dressCar();
    }).catch(e=>console.error(`location "${L.id}": models`,e));
    loads.push(load);rec.ready=load;
    const S=L.station;
    ctx.stations.add({id:L.id,pad:S.pad,at:S.at,icon:S.icon,label:S.label,say:S.call,mode:'loc:'+L.id,dev:!!S.dev});
    ctx.stations.register('loc:'+L.id,modeOf(rec));
    return L.id;
  }

  /* the station mode of one location */
  function modeOf(rec){
    const {L}=rec,R=ctx.runner;
    let done=null,word=null,closed=false;
    function fly(choice,opts){
      if(closed)return;
      const lg=ctx.lang,P=ctx.progress,F=L.flight;
      const was=P.loc(L.id).last.view,view=F.views.includes(choice.view)?choice.view:F.views.includes(was)?was:F.view;   // a pick without a view: the last one
      P.last(L.id,{item:choice.item??null,view});
      word=null;
      const it=choice.item&&L.shop.find(x=>x.id===choice.item);
      if(it&&!P.loc(L.id).items.includes(it.id)){
        const W=it.word[lg],letters=[...W],from=P.caught(L.id,it.id,lg,W);   // L1: a renamed word starts again
        word=createWordLesson(ctx.lesson,{letters,w:L.id+'.'+it.id,from,entry:ctx.entry,pic:it.pic,el:R.el,top:R.top,say:ctx.say,
          onLetter:n=>P.part(L.id,it.id,lg,n,W),
          onDone:()=>{
            P.own(L.id,it.id);wear.hero(R.hero,worn());dressCar();
            if(ctx.celebrate)ctx.celebrate();
            ctx.say(L.host.lines.give,{},{keep:true});
            R.over('word');   // F4a: a complete word ends the flight, once the party is over
          }});
      }
      const m=rec.models||{},ch=F.chaser&&m.chasers&&m.chasers[F.chaser.model];
      // a quick choice must not wait for the host: what still waits is dropped, the phrase being said ends by itself
      if(!opts.pick&&ctx.phrases.hush)ctx.phrases.hush();
      cur.phase='flight';cur.word=word;
      R.start({...opts,theme:F.theme,view,ride:F.ride,arsenal:F.arsenal||null,tired:L.host.lines.tired||null,
        chaser:ch?{make:ch,at:F.chaser.at}:null,
        lesson:word?word.lesson:ctx.lesson,
        dress:h=>wear.hero(h,worn())},res=>{const d=done;done=null;if(d)d(res)});
    }
    return {
      start(opts,d){
        done=d;closed=false;cur={id:L.id,phase:'window',word:null};
        const P=ctx.progress.loc(L.id),lg=ctx.lang,T=ctx.T();
        const go=choice=>rec.models?fly(choice,opts):rec.ready.then(()=>fly(choice,opts));
        if(opts.pick){go(opts.pick);return}      // tests, debug: straight into the flight
        ctx.say(L.host.lines.hello,{},{replace:true});
        if(L.shop.length&&L.host.lines.ask)ctx.say(L.host.lines.ask);
        const wornNow=ctx.progress.wornOf(L.id),m=rec.models||{};
        win.open({
          items:L.shop.map(it=>{const W=it.word[lg];return {id:it.id,icon:it.icon,pic:it.pic,label:W,letters:[...W],
            caught:P.items.includes(it.id)?0:ctx.progress.caught(L.id,it.id,lg,W),won:P.items.includes(it.id),worn:wornNow.includes(it.id)}}),
          views:L.flight.views.map(v=>({id:v,label:T['view_'+v]||v})),
          item:P.last.item??null,view:F_view(L,P),theme:L.window&&L.window.theme,lite:(ctx.gfx??1)===0,
          on:{
            // an item into the goal (or none): the host names it; the choice is kept at once, like the view
            item:id=>{ctx.progress.last(L.id,{item:id});const it=id&&L.shop.find(x=>x.id===id);if(it)ctx.say(itemLine(L,it),{},{replace:true})},
            view:v=>ctx.progress.last(L.id,{view:v}),
            wear:(id,on)=>{const ok=ctx.progress.wear(L.id,id,on);if(ok){stage.dress(worn());dressCar()}return ok},
          },
        },choice=>{
          stage.close();
          if(!choice){const f=done;done=null;if(f)f(null);return}   // Esc: back to the island
          go(choice);
        });
        const ch=L.flight.chaser&&m.chasers&&m.chasers[L.flight.chaser.model];
        stage.open(win.stageEl(),{theme:L.flight.theme,hostModel:ch||null,worn:worn()});
      },
      // leaving from the window: the host's lines still waiting are stale (the flight hushes its own in R.stop)
      stop(){closed=true;if(cur&&cur.phase==='window'&&ctx.phrases.hush)ctx.phrases.hush();win.close();stage.close();if(word)word.hide();R.stop();cur=null;word=null;dressCar()},
      update(dt){if(!cur)return;if(cur.phase==='window'){stage.update(dt);win.update(dt)}else R.update(dt)},
      render(){if(!cur)return;if(cur.phase==='flight')R.render();else stage.render()},
    };
  }

  return {
    register,update(dt,t){wear.update(dt,t)},dressCar,
    get ready(){return Promise.all(loads)},
    get list(){return [...locs.keys()]},
    data:id=>locs.get(id)&&locs.get(id).L,
    window:win,wear,stage,
    info(id){
      const P=ctx.progress.loc(id);
      return {open:cur&&cur.id,phase:cur&&cur.phase,window:win.info(),stage:stage.info(),worn:ctx.progress.wornOf(id),word:cur&&cur.word?cur.word.info():null,progress:P,car:wear.info(),
        hero:R_hero()};
    },
  };
  function R_hero(){const h=ctx.runner.hero;return h?{worn:h.worn||[],hatCovered:!!h.hatCovered}:null}
}
