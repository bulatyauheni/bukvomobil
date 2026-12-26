// W1: the hut on chicken legs — Baba Yaga's place. A location is plain data: no imports, no code, so that
// tools/tts.mjs and the tests can read it in node too. The engine is js/locations.js; how to add a location:
// docs/ARCHITECTURE.md, «Как добавить локацию».
export default {
  id:'yaga',
  // the host greets in the window and gives the item; her lines are phrase ids (phrases/*.json) said in her own voice
  host:{
    name:{ru:'Баба-Яга',en:'Baba Yaga'},
    speaker:'yaga',
    voice:{name:'Gacrux',   // Gemini TTS voice, picked by the owner after a trial of 4 (W1)
      style:'Playful, kind old grandmother from a Russian fairy tale, slightly creaky voice, cheerful and warm, never scary, speaking to a 4-year-old.'},
    lines:{hello:'hut.hello',ask:'hut.ask',give:'hut.give',tired:'hut.tired'},   // tired: the flight's soft ceiling (F4a)
  },
  // the circle on the island: next to the place `pad` (an id of PADS), `at` in the place's own frame
  station:{pad:'swamp',at:[0,13],icon:'🧹',label:'st_yaga',call:'station.yaga'},
  // the flight: the hero's ride, the look, who chases, the arsenal kit (null: none), the views offered and the default
  flight:{
    ride:'broom',
    theme:'skyTale',
    chaser:{model:'yaga',at:[0,-1,-100]},   // stands where a view keeps a chaser (flee)
    arsenal:'yaga',
    views:['flee','behind','charge'],
    view:'flee',
  },
  // the shop: an item is won by catching the letters of its word in order; `wear` is a model of `models`, `pic` an
  // emoji or a picture path (relative to the site root)
  shop:[
    {id:'cat',  word:{ru:'КОТ',  en:'CAT'},  pic:'🐈‍⬛',wear:'cat'},
    {id:'hat',  word:{ru:'ШЛЯПА',en:'HAT'},  pic:'🎩',wear:'hat'},
    {id:'broom',word:{ru:'МЕТЛА',en:'BROOM'},pic:'🧹',wear:'broom'},
    {id:'cloak',word:{ru:'ПЛАЩ', en:'CLOAK'},pic:'🧥',wear:'cloak'},
  ],
  // the location's three.js models (the chaser and what is worn), loaded on first use, relative to js/locations/
  models:'./yaga-models.js?v=dev',
};
