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
  // emoji or a picture path (relative to the site root) for the flight's chip; W1v: `icon` the window's picture (SVG
  // markup in a 0 0 100 100 box), `gives` what it does for the hero ('look': it is only for looks; effects come later)
  shop:[
    {id:'cat',  word:{ru:'КОТ',  en:'CAT'},  pic:'🐈‍⬛',wear:'cat',  gives:'look',
      icon:'<path d="M66 84c16 0 22-14 15-26" fill="none" stroke="#2d2b3a" stroke-width="7" stroke-linecap="round"/>'+
        '<ellipse cx="50" cy="70" rx="20" ry="20" fill="#2d2b3a"/><path d="M35 33l-2-19 14 11zM65 33l2-19-14 11z" fill="#2d2b3a"/>'+
        '<circle cx="50" cy="41" r="17" fill="#2d2b3a"/><path d="M37 30l-1-9 7 6zM63 30l1-9-7 6z" fill="#f29bb0"/>'+
        '<ellipse cx="43" cy="40" rx="4.5" ry="5.5" fill="#ffd23f"/><ellipse cx="57" cy="40" rx="4.5" ry="5.5" fill="#ffd23f"/>'+
        '<ellipse cx="43" cy="40.5" rx="1.4" ry="4" fill="#1b1a22"/><ellipse cx="57" cy="40.5" rx="1.4" ry="4" fill="#1b1a22"/>'+
        '<path d="M47.5 48h5l-2.5 3z" fill="#f29bb0"/>'},
    {id:'hat',  word:{ru:'ШЛЯПА',en:'HAT'},  pic:'🎩',wear:'hat',  gives:'look',
      icon:'<ellipse cx="50" cy="80" rx="42" ry="10" fill="#3b2a5a"/>'+
        '<path d="M28 79L49 20c3-8 12-12 20-6-6 0-10 3-11 8L73 79z" fill="#4b3472"/>'+
        '<path d="M31 68h38l3 10H28z" fill="#f5a623"/><rect x="45" y="67" width="10" height="11" rx="1.5" fill="none" stroke="#7a4a12" stroke-width="2.5"/>'+
        '<path d="M44 36l4-9" stroke="#7d62a8" stroke-width="3" stroke-linecap="round"/>'},
    {id:'broom',word:{ru:'МЕТЛА',en:'BROOM'},pic:'🧹',wear:'broom',gives:'look',
      icon:'<g transform="rotate(-28 50 52)"><rect x="46.5" y="4" width="7" height="58" rx="3" fill="#9a6233"/>'+
        '<rect x="41" y="58" width="18" height="8" rx="2" fill="#b8342b"/><path d="M41 66h18l13 30H28z" fill="#e0b456"/>'+
        '<path d="M45 68l-6 26M50 68v27M55 68l6 26" stroke="#c9973a" stroke-width="2.2" stroke-linecap="round"/></g>'},
    {id:'cloak',word:{ru:'ПЛАЩ', en:'CLOAK'},pic:'🧥',wear:'cloak',gives:'look',
      icon:'<path d="M37 18q13 8 26 0l20 68q-33 12-66 0z" fill="#6b2f86"/><path d="M45 26h10l9 62q-14 4-28 0z" fill="#d9483b"/>'+
        '<path d="M34 14q16 11 32 0l3 7q-19 12-38 0z" fill="#4e1f63"/><circle cx="50" cy="24" r="4.5" fill="#f5c542" stroke="#a87412" stroke-width="1.5"/>'},
  ],
  // W1v: the window's look: the sky (top, middle, bottom), the glow behind the hero, the clouds, and the hut far away
  // (an SVG path in a 0 0 200 140 box)
  window:{theme:{
    sky:['#f6b98a','#fcdcae','#fff3dd'],glow:'#fff3c4',cloud:'#fffaf1',
    far:{color:'#9a6f7c',
      d:'M46 62L100 24l54 38zM124 30h10v22h-10zM60 60h80v42H60zM84 100h8l-6 18 10 14h8v4H78v-4h8l-9-14zM108 100h8l7 18-9 14h8v4H96v-4h8l8-14z'}},
  },
  // the location's three.js models (the chaser and what is worn), loaded on first use, relative to js/locations/
  models:'./yaga-models.js?v=dev',
};
