// S0.1 smoke test: the game loads, starts from the menu, a hit scores and the letter is spoken.
// Run: npm test  (needs: npm install && npx playwright install chromium)
import http from 'node:http';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { hashOf, loadSpeakers, speakersOf } from '../tools/tts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'tests', 'screenshots');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon' };

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.resolve(ROOT, '.' + p);
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

let failed = false;
function check(ok, label, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failed = true;
  return ok;
}
class Stop extends Error {}
const must = (ok, label, detail) => { if (!check(ok, label, detail)) throw new Stop(); };
// Full-page shot: a failure is a failed check. Element shots are extras: a hidden element is skipped.
async function shot(page, file, label) {
  try { await draw(page); await page.screenshot({ path: path.join(SHOTS, file) }); check(true, `скриншот ${file}`, label); }
  catch (e) { check(false, `скриншот ${file}`, e.message.split('\n')[0]); }
}
async function elShot(page, sel, file, label) {
  // locator.screenshot() waits for the element to stop moving, which never happens while the game
  // loop runs, so cut the element's box out of a page screenshot instead.
  // Union of the element and its children: some HUD chips overflow their container.
  const box = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of [el, ...el.querySelectorAll('*')]) {
      const r = n.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
    }
    return x0 < x1 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
  }, sel);
  if (!box || box.width < 1 || box.height < 1) { console.log(`  · ${file} — ${label}: элемент не виден, пропущен`); return; }
  await draw(page);
  const pad = 6, clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad) };
  clip.width = box.width + 2 * pad; clip.height = box.height + 2 * pad;
  await page.screenshot({ path: path.join(SHOTS, file), clip });
  console.log(`  · ${file} — ${label}`);
}
// H1: the hut on chicken legs, near and from afar, seen from the station side (it turns to face the car).
async function hutShots(page, near, far) {
  for (const [file, dist, label] of [[near, 24, 'избушка на курьих ножках вблизи'], [far, 70, 'избушка издалека']]) {
    await page.evaluate(dist => {
      const g = window.__g, s = g.stations.list[0], P = g.PADS.find(p => p.id === 'swamp');
      let ux = s.x - P.x, uz = s.z - P.z; const l = Math.hypot(ux, uz); ux /= l; uz /= l;
      const a = .5, vx = ux * Math.cos(a) + uz * Math.sin(a), vz = -ux * Math.sin(a) + uz * Math.cos(a);
      Object.assign(g.car, { x: P.x + vx * dist, z: P.z + vz * dist, h: Math.atan2(-vx, -vz), v: 0 }); g.snap();
    }, dist);
    await adv(page, 1.8);
    await shot(page, file, label);
  }
}
// Real time: only for what does not depend on the game (the page and its files loading, CSS transitions).
const waitFor = async (page, fn, arg, timeout) => {
  try { await page.waitForFunction(fn, arg, { timeout }); return true; } catch { return false; }
};
// T1: game time. The page runs with ?clock=manual: the game moves only when the test moves its virtual clock
// (__g.adv), so a busy machine changes nothing. adv(sec) moves it; until(fn, arg, sec) moves it in 0.05 s steps
// until fn(arg) holds, at most sec game seconds, and returns the game seconds it took (null if it never held).
const STEP = .05;
// real time that measures nothing: loading the page (the island is built on load) and files (bloom, pictures),
// and the ordinary-mode block's own frames. Generous, so a loaded machine only makes it slower
const LOAD_MS = 180000;
const draw = page => page.evaluate(() => window.__g && window.__g.render && window.__g.render()).catch(() => {});
const adv = (page, sec) => page.evaluate(sec => window.__g.adv(sec), sec);
const until = (page, fn, arg, sec) => page.evaluate(([src, arg, sec, step]) => {
  const f = (0, eval)('(' + src + ')'), g = window.__g;
  for (let t = 0; ; t = +(t + step).toFixed(4)) { if (f(arg)) return t; if (t >= sec - 1e-9) return null; g.adv(step); }
}, [fn.toString(), arg, sec, STEP]);
const ok = t => t !== null;
// a state set while a frame is drawn (bloom) after files load in real time: draw, look, wait a little, again
const waitDrawn = async (page, fn, arg, timeout) => {
  for (const end = Date.now() + timeout; ;) {
    if (await page.evaluate(([src, arg]) => { window.__g.render(); return !!(0, eval)('(' + src + ')')(arg); }, [fn.toString(), arg])) return true;
    if (Date.now() > end) return false;
    await page.waitForTimeout(200);
  }
};

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}/?debug`;
// T1: one seed for every random draw, game time on the virtual clock (see until/adv above)
const url = base + '&seed=7&clock=manual';
await mkdir(SHOTS, { recursive: true });
// S2.3: the recordings may sound without a real click (the ordinary-mode block clicks from a script); headless is muted
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultNavigationTimeout(LOAD_MS); page.setDefaultTimeout(LOAD_MS);   // clicks and screenshots wait for a frame: real time
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message)));
  await page.addInitScript(() => {
    window.__spoken = []; window.__all = []; window.__spokenAt = []; window.__spokenDur = []; window.__cancels = 0;   // __all: never cleared
    window.__byDevice = [];
    // S2.3: what really starts sounding, a recording of Lumi or the device's voice (js/speech.js, only with ?debug)
    window.addEventListener('game-voice', e => { const v = e.detail; window.__spoken.push(v.text); window.__all.push(v.text);
      window.__spokenAt.push(now()); window.__spokenDur.push(v.dur || .3); if (v.by !== 'lumi') window.__byDevice.push(v.text); });
    const now = () => window.__g && window.__g.clock ? window.__g.clock.now() : performance.now() / 1000;
    const ss = window.speechSynthesis;
    if (!ss) return;
    // T1: on the virtual clock nothing is said aloud and times are game seconds.
    const fake = /[?&]clock=manual/.test(location.search);
    const orig = ss.speak.bind(ss), cancel = ss.cancel.bind(ss);
    // the fake device voice: every utterance lasts 0.3 s of game time (like the queue's own test below); a recording
    // is not played either, it lasts as long as its manifest says
    ss.speak = u => { if (!fake) { try { orig(u); } catch {} return; }
      const c = window.__g && window.__g.clock; if (c) c.setTimeout(() => { if (u.onend) u.onend(); }, 300); };
    ss.cancel = () => { window.__cancels++; cancel(); };
  });

  await page.goto(url);

  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS),
    'игра загрузилась: __g.letters не пуст');
    await page.evaluate(() => { window.__g.runner.cfg.maxRound = 60; });   // F4a: the old whole-round checks fly 60 s: the ceiling ends them
  must(await page.evaluate(() => document.body.classList.contains('menu')), 'открыто меню (body.menu)');

  // S2.0: the voice. The letter alone first (S2.3: its sound, "Ммм!"), then its anchor word ("Как в слове мяч!")
  const entryOf = k => page.evaluate(k => window.__g.letters.find(L => L.d[0] === k).d, k);
  const capW = w => w.charAt(0).toUpperCase() + w.slice(1);
  const sayL = d => cat.ru.C['letter.' + d[0]], sayLike = d => `Как в слове ${d[2]}!`;
  // waits until the spoken list, from index `from`, holds the phrases `seq` in this order (others may sit between)
  const heard = async (seq, from, sec = 10) => ok(await until(page, ([seq, from]) => {
    let i = from; for (const w of seq) { i = window.__spoken.indexOf(w, i); if (i < 0) return false; i++; } return true;
  }, [seq, from], sec));
  const spokenFrom = from => page.evaluate(f => window.__spoken.slice(f), from);
  // S2.0: everything this page load really said (the browser's own calls) was built from catalogue chunks
  const audit = async (pg, label) => {
    const a = await pg.evaluate(() => {
      const P = window.__g.phrases, all = window.__all, bad = [];
      if (all.length !== P.log.length) bad.push(`сказано ${all.length}, через каталог ${P.log.length}`);
      P.log.forEach((e, i) => {
        const C = P.catalog[e.lg] || {};
        if (!e.ids.length || e.ids.some(id => !(id in C)) || e.ids.map(id => C[id]).join(' ') !== all[i]) bad.push(`«${all[i]}» ← ${e.ids.join('+')}`);
        if (e.ids.length > 1 && e.ids.some(id => id.startsWith('letter.'))) bad.push(`буква не отдельной фразой: «${all[i]}»`);
      });
      return { n: all.length, kinds: new Set(P.log.flatMap(e => e.ids)).size, bad };
    });
    // phrases left to the device's voice on purpose (DEVICE_ONLY, below) do not count
    const devOk = new Set(DEVICE_ONLY.map(k => { const [lg, id] = k.split('/'); return cat[lg].C[id]; }));
    const dev = (await pg.evaluate(() => window.__byDevice || [])).filter(t => !devOk.has(t) && !TEST_TEXTS.has(t));
    check(dev.length === 0, `S2.3: ${label} — всё сказано голосом Lumi`, dev.slice(0, 5).join(', '));
    check(a.bad.length === 0, `S2.0: ${label} — у каждой сказанной фразы есть id в каталоге`, a.bad.slice(0, 5).join('; ') || `фраз ${a.n}, разных кусков ${a.kinds}`);
  };
  // S2.0: the catalogue itself: the same ids in both languages (letters and words follow each alphabet), no line puts
  // a letter after a word, every chunk is used by some line and every line has all its chunks
  const cat = await page.evaluate(() => {
    const P = window.__g.phrases, out = {};
    for (const lg of ['ru', 'en']) out[lg] = { C: P.catalog[lg], all: P.all(lg).map(l => ({ id: l.id, params: l.params, parts: l.parts.map(p => ({ ids: p.ids, text: p.text })) })) };
    return out;
  });
  const src = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  const alphaOf = n => (0, eval)(src.match(new RegExp(`const ${n}=(\\[\\[.*?\\]\\]);`))[1]);
  const own = id => /^(letter|word|like)\./.test(id), ids = lg => Object.keys(cat[lg].C);
  const rest = lg => ids(lg).filter(id => !own(id)).sort().join(' ');
  check(rest('ru') === rest('en'), 'S2.0: ru и en — одинаковый набор id (кроме букв и слов-якорей)', `общих id: ${rest('ru').split(' ').length}`);
  for (const [lg, name] of [['ru', 'RU'], ['en', 'EN']]) {
    const A = alphaOf(name), C = cat[lg].C, all = cat[lg].all;
    // S2.3: a Russian consonant is its sound ("Ммм!", "Б!"), vowels, Ъ, Ь and English letters are names
    const sound = (k, t) => lg === 'ru' && !/[АЕЁИОУЫЭЮЯЪЬ]/.test(k) && [k + '!', k + (k + k).toLowerCase() + '!'].includes(t);
    const want = A.flatMap(d => [...(d[4] ? [] : [['word.' + d[0], d[2] + '!']]), ['letter.' + d[0], sound(d[0], C['letter.' + d[0]]) ? C['letter.' + d[0]] : lg === 'ru' && !/[АЕЁИОУЫЭЮЯЪЬ]/.test(d[0]) ? 'звук' : capW(d[1]) + '!'],
      ['like.' + d[0], `${lg === 'ru' ? 'Как в слове' : 'Like in'} ${d[2]}!`]]);
    const off = want.filter(([id, t]) => C[id] !== t).map(([id]) => id);
    check(off.length === 0 && ids(lg).filter(own).length === want.length, `S2.0 [${lg}]: letter.*, word.* и like.* — ровно алфавит (${A.length} букв)`, off.join(' '));
    const bad = [];
    for (const l of all) {
      if (!l.parts.length) bad.push(`${l.id}: пусто`);
      let word = false;
      for (const p of l.parts) {
        const L = p.ids.some(id => id.startsWith('letter.'));
        if (L && (p.ids.length > 1 || word)) bad.push(`${l.id}: «${l.parts.map(p => p.text).join(' … ')}»`);
        if (p.ids.some(id => /^(word|like)\./.test(id))) word = true;
      }
    }
    check(all.length > 300 && bad.length === 0, `S2.0 [${lg}]: ни в одной из ${all.length} реплик буква не идёт после слова`, bad.slice(0, 5).join('; '));
    const used = new Set(all.flatMap(l => l.parts.flatMap(p => p.ids))), idle = ids(lg).filter(id => !used.has(id));
    check(idle.length === 0 && Object.values(C).every(t => typeof t === 'string' && t.trim() === t && t), `S2.0 [${lg}]: лишних и пустых фраз в каталоге нет`, idle.join(' '));
    console.log(`  · каталог ${lg}: кусков ${ids(lg).length}, разных текстов ${new Set(Object.values(C)).size}`);
  }
  // the flight's result by number; more than 20 letters have no number to say
  const ends = await page.evaluate(() => [0, 1, 2, 5, 20, 21, 35].map(n => ['ru', 'en'].map(lg => window.__g.phrases.build('end', { n }, lg).map(p => p.text).join(' … '))));
  const endsWant = [['Ничего! В следующий раз получится!', "That's okay! You'll get it next time!"], ['Молодец! Одна буква!', 'Well done! One letter!'], ['Молодец! Две буквы!', 'Well done! Two letters!'],
    ['Молодец! Пять букв!', 'Well done! Five letters!'], ['Молодец! Двадцать букв!', 'Well done! Twenty letters!'], ['Молодец! Много букв!', 'Well done! Lots of letters!'], ['Молодец! Много букв!', 'Well done! Lots of letters!']];
  check(JSON.stringify(ends) === JSON.stringify(endsWant), 'S2.0: итог 0, 1, 2, 5, 20 букв — числом, 21 и 35 — «Молодец! Много букв!»', JSON.stringify(ends.map(e => e[0])));
  // S2.3: Lumi's recordings cover the whole catalogue. Phrases left to the device's voice on purpose: none; add
  // '<lang>/<id>' here if one sounds better there
  const DEVICE_ONLY = [];
  const TEST_TEXTS = new Set();   // W1: lines the test brings itself (the toy location): never recorded
  const SPEAKERS = await loadSpeakers();   // W1: a host's lines are recorded in the host's voice (tools/tts.mjs)
  // languages whose recordings are not all made yet: until then the device speaks them (an empty manifest)
  const PENDING = [];
  for (const lg of ['ru', 'en']) {
    const C = cat[lg].C, dir = path.join(ROOT, 'audio', lg), man = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8').catch(() => '{}'));
    const lost = ids(lg).filter(id => !man[id] && !DEVICE_ONLY.includes(`${lg}/${id}`)), extra = Object.keys(man).filter(id => !(id in C) || DEVICE_ONLY.includes(`${lg}/${id}`));
    if (PENDING.includes(lg)) check(Object.keys(man).length === 0, `S2.3 [${lg}]: записей ещё нет, говорит голос устройства`, `записей ${Object.keys(man).length}`);
    else check(!lost.length && !extra.length, `S2.3 [${lg}]: у каждой фразы каталога есть запись Lumi, лишних нет`, `записей ${Object.keys(man).length}` + (lost.length ? `, нет: ${lost.slice(0, 8).join(' ')}` : '') + (extra.length ? `, лишние: ${extra.slice(0, 8).join(' ')}` : ''));
    const stale = Object.keys(man).filter(id => id in C && man[id].hash !== hashOf(lg, C[id], SPEAKERS.get(id))), bad = [];
    let size = 0;
    for (const id of Object.keys(man)) {   // 48 kbit/s: the file's size gives its length
      const b = await readFile(path.join(dir, man[id].file)).catch(() => null);
      if (!b || man[id].file !== `${id}.mp3` || createHash('sha256').update(b).digest('hex').slice(0, 8) !== man[id].v || !(man[id].dur > .2 && man[id].dur < 8) || Math.abs(b.length / 6000 - man[id].dur) > .2) bad.push(id);
      size += b ? b.length : 0;
    }
    const files = (await readdir(dir).catch(() => [])).filter(f => f !== 'manifest.json').map(f => f.normalize('NFC')), known = new Set(Object.values(man).map(m => m.file)), idle = files.filter(f => !known.has(f));
    check(!stale.length, `S2.3 [${lg}]: записи сделаны с нынешних текстов, стиля и голоса`, stale.slice(0, 8).join(' '));
    check(!bad.length && !idle.length, `S2.3 [${lg}]: файлы на месте, длительность и версия в манифесте верны`, [...bad, ...idle].slice(0, 8).join(' ') || `${(size / 1e6).toFixed(2)} МБ`);
  }
  // the same module and queue on a clock of their own: a phrase ends with its recording, a phrase without one (and a
  // chain with a missing link) goes to the device, and the queue waits for the end of each
  const sp = await page.evaluate(async () => {
    const [{ createSpeech }, { createVoiceQueue }, { createClock }] = await Promise.all(['speech', 'voice-queue', 'sim'].map(m => import(`./js/${m}.js?v=dev`)));
    const c = createClock({ manual: true }), ev = [], ss = window.speechSynthesis, speak = ss.speak, r2 = v => +v.toFixed(2), vc = ss.onvoiceschanged;
    const s = createSpeech({ code: () => 'ru-RU', want: () => undefined, onVoices() {}, audio: () => null, silent: true, setTimeout: c.setTimeout, onStart: e => ev.push({ by: e.by, id: e.ids.join('+'), a: r2(c.now()) }) });
    await s.ready; ss.onvoiceschanged = vc;
    delete s.manifest.ru.oops; delete s.manifest.ru['digit.3'];
    ss.speak = u => c.setTimeout(() => u.onend(), 300);
    const q = createVoiceQueue({ now: c.now, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout, length: s.length, speak: (t, rate, done, p) => s.speak(p, rate, () => { ev.find(e => e.b === undefined).b = r2(c.now()); done(); }) });
    const part = (...ids) => ({ lg: 'ru', ids, text: ids.join(' ') });
    q.push([part('hello'), part('oops'), part('code.prefix', 'digit.1', 'digit.2'), part('code.prefix', 'digit.3'), part('start')]);
    c.advance(40); ss.speak = speak;
    const d = id => s.manifest.ru[id]?.dur || 0;
    return { ev, want: [d('hello'), .3, r2(d('code.prefix') + d('digit.1') + d('digit.2')), .3, d('start')] };
  });
  check(sp.ev.map(e => e.by).join(' ') === 'lumi device lumi device lumi', 'S2.3: нет записи — говорит голос устройства, остальное — Lumi', sp.ev.map(e => `${e.id}: ${e.by}`).join(', '));
  check(sp.ev.length === 5 && sp.ev.every((e, i) => Math.abs(e.b - e.a - sp.want[i]) < .02 && (!i || e.a - sp.ev[i - 1].b >= .49)), 'S2.3: очередь ждёт конца записи (длительность из манифеста), потом пауза', JSON.stringify(sp));
  check(await page.evaluate(() => { const o = [...document.querySelectorAll('#voiceSel option')]; return o.length > 0 && o[0].value === 'Lumi' && o[0].selected; }), 'S2.3: в меню голос Lumi — первый и выбран');
  if (PENDING.includes('en')) check(await page.evaluate(() => !window.__g.speech.list('en').some(v => v.name === 'Lumi') && window.__g.speech.length({ lg: 'en', ids: ['hello'] }) === 0 && window.__g.speech.length({ lg: 'ru', ids: ['hello'] }) > 0),
    'S2.3: без английских записей по-английски говорит голос устройства, Lumi в английском меню нет');
  const direct = [];
  for (const f of ['index.html', ...(await readdir(path.join(ROOT, 'js'), { recursive: true })).filter(f => f.endsWith('.js')).map(f => 'js/' + f)])
    if (f !== 'js/speech.js' && /speechSynthesis|SpeechSynthesisUtterance/.test(await readFile(path.join(ROOT, f), 'utf8'))) direct.push(f);
  check(direct.length === 0, 'S2.0: speechSynthesis — только в js/speech.js', direct.join(' '));

  check(await page.evaluate(() => document.querySelector('#themeBox').hidden && !document.querySelector('#viewSeg')), 'без ?dev переключателя темы полёта в меню нет, ракурса нет совсем (W1: он в окошке локации)');

  // No bots: they move and shoot at random, which makes the run non-deterministic.
  // The choice is saved in localStorage, so it also holds for the «Найди букву» round below.
  await page.click('[data-bots="0"]');
  must(await page.getAttribute('[data-bots="0"]', 'aria-pressed') === 'true', 'боты выключены (Боты: Нет)');

  await page.click('[data-mode="free"]');
  await shot(page, 'menu.png', 'меню перед «Поехали!»');
  await elShot(page, '#cars', 'menu-cars.png', 'выбор машины');
  await page.click('#go');
  must(await waitFor(page, () => !document.body.classList.contains('menu'), null, LOAD_MS),
    'после «Поехали!» меню закрылось');
  await adv(page, .8);
  await shot(page, 'start.png', 'сразу после «Поехали!»');

  const i = await page.evaluate(() => window.__g.letters.findIndex(L => L.state === 'idle'));
  must(i >= 0, 'есть буква в состоянии idle', `индекс ${i}`);

  const { before, after, key } = await page.evaluate(i => {
    const g = window.__g, before = g.score;
    g.hit(i, 0, 1);
    return { before, after: g.score, key: g.letters[i].d[0] };
  }, i);
  must(after === before + 1, 'попадание засчитано: score +1', `${before} → ${after}`);

  const said = ok(await until(page, n => window.__spoken.includes(n), cat.ru.C['letter.' + key], 10));
  const spoken = await page.evaluate(() => window.__spoken);
  must(said, `произнесена буква «${cat.ru.C['letter.' + key]}»`, said ? '' : 'сказано: ' + JSON.stringify(spoken));

  await adv(page, .6);
  await shot(page, 'game.png', 'после попадания по букве');
  await elShot(page, '#score', 'hud-score.png', 'счёт');
  await elShot(page, '#hp', 'hud-hp.png', 'здоровье машины');
  await elShot(page, '#pw', 'hud-ammo.png', 'патроны и бонусы');
  await elShot(page, '#map', 'hud-map.png', 'мини-карта');
  await elShot(page, '#fire', 'hud-fire.png', 'кнопка огня');
  // S3.1: «Катаемся» writes no letter stats.
  must(await page.evaluate(() => Object.keys(window.__g.progress.data.ru).length + Object.keys(window.__g.progress.data.en).length === 0),
    'в «Катаемся» статистика букв не пишется');

  // F2 (release): the station circle by the hut on chicken legs is there without ?dev too (the flight itself is tested below).
  must(await page.evaluate(() => window.__g.stations.list[0].visible), 'без ?dev в «Катаемся» круг у избушки виден');
  await hutShots(page, 'hut-near.png', 'hut-far.png');

  // «Найди букву»: the compass shows after the hint button is pressed.
  await page.click('#menuBtn');
  await page.click('[data-mode="find"]');
  const atF = await page.evaluate(() => window.__spoken.length);
  await page.click('#go');
  must(ok(await until(page, () => !!window.__g.target, null, 15)), 'в «Найди букву» загадана буква');
  // S2.0: the island asks in the flight's format: the letter alone, a pause, then its word; «Повторить» says it again
  const tE = await entryOf(await page.evaluate(() => window.__g.target[0]));
  check(await heard([sayL(tE), sayLike(tE)], atF), `S2.0: остров, задание — «${sayL(tE)}» … «${sayLike(tE)}»`, JSON.stringify(await spokenFrom(atF)));
  await adv(page, 1);
  const atR = await page.evaluate(() => window.__spoken.length);
  await page.click('#repeat');
  check(await heard([sayL(tE), sayLike(tE)], atR) && (await spokenFrom(atR)).length === 2, 'S2.0: остров, кнопка «Повторить» — тот же формат', JSON.stringify(await spokenFrom(atR)));
  // S3.2: a new profile starts with the first letters of the order; only they stand on the island.
  const isl = await page.evaluate(() => {
    const g = window.__g, open = g.learn.open;
    const on = g.letters.filter(L => L.state !== 'off').map(L => L.d[0]);
    return { open, on, bad: on.filter(k => !open.includes(k)), t: g.target[0] };
  });
  must(isl.open.length === 6, 'новый профиль: открыто 6 букв', isl.open.join(' '));
  must(isl.bad.length === 0 && isl.on.length > 0, 'на острове только открытые буквы', `на острове: ${isl.on.join(' ')}`);
  must(isl.open.includes(isl.t), 'загадана открытая буква', isl.t);

  // S1.2: a glowing trail runs on the ground from the car to the letter to find.
  must(ok(await until(page, () => window.__g.trail.visible && window.__g.trail.n >= 2, null, 5)),
    'виден след к букве', JSON.stringify(await page.evaluate(() => { const t = window.__g.trail; return { visible: t.visible, n: t.n }; })));
  // Turn the car toward the letter so the trail is in frame on find.png.
  await page.evaluate(() => { const g = window.__g, t = g.trail; g.car.h = Math.atan2(t.tx - g.car.x, t.tz - g.car.z); g.car.v = 0; g.snap(); });
  await adv(page, .4); // the trail recomputes 5 times a second
  const tr = await page.evaluate(() => {
    const g = window.__g, t = g.trail, L = g.letters.find(l => l.d === g.target), p = t.pts;
    const d = q => Math.hypot(q[0] - L.x, q[2] - L.z);
    const low = p.filter(q => q[1] < Math.max(g.gnd(q[0], q[2]), 0) + .1).length;
    return { n: t.n, first: d(p[0]), last: d(p[p.length - 1]), low };
  });
  must(tr.last < tr.first, 'след ведёт к загаданной букве', `первая точка ${tr.first.toFixed(1)} м, последняя ${tr.last.toFixed(1)} м до буквы`);
  check(tr.low === 0, 'точки следа лежат над рельефом, а не в нём', tr.low ? `под землёй: ${tr.low}` : `точек: ${tr.n}`);
  await page.click('#hintBtn');
  must(ok(await until(page, () => document.querySelector('#compass').classList.contains('on'), null, 3)),
    'после подсказки виден компас');
  await page.waitForTimeout(500); // the compass fades in over .3 s
  await shot(page, 'find.png', '«Найди букву» со следом и компасом');
  await elShot(page, '#compass', 'hud-compass.png', 'компас');
  await elShot(page, '#targetBox', 'hud-target.png', 'загаданная буква');

  // S3.1: ramming a wrong letter is a confusion with the asked one; hitting the asked one is a find.
  const tk = await page.evaluate(() => window.__g.target[0]);
  // The asked letter drops from the sky (2.5 s of game time); finish the fall without waiting.
  const ts = await page.evaluate(() => { const g = window.__g, L = g.letters.find(l => l.d === g.target); g.ltick(3); return L && L.state; });
  must(ts === 'idle' || ts === 'wob', 'загаданная буква стоит на острове', 'состояние ' + ts);
  const atW = await page.evaluate(() => window.__spoken.length);
  const wrong = await page.evaluate(() => {
    const g = window.__g, i = g.letters.findIndex(L => L.state === 'idle' && L.d !== g.target && !(L.cool > 0));
    if (i < 0) return null;
    g.hit(i, 0, 1);
    return g.letters[i].d[0];
  });
  must(!!wrong, 'есть неверная буква для тарана');
  const tW = await entryOf(tk), wE = await entryOf(wrong);
  check(await heard(['Ой!', sayL(tW), sayLike(tW)], atW), `S2.0: остров, ошибка — «Ой!» … «${sayL(tW)}» … «${sayLike(tW)}»`, JSON.stringify(await spokenFrom(atW)));
  check(!(await spokenFrom(atW)).includes(sayL(wE)), `S2.0: остров — ошибочную букву «${wrong}» голос не называет`);
  const atG = await page.evaluate(() => window.__spoken.length);
  await page.evaluate(() => { const g = window.__g; g.hit(g.letters.findIndex(l => l.d === g.target), 0, 1); });
  await until(page, n => window.__spoken.length >= n + 3, atG, 10);
  const gs = await spokenFrom(atG), good = [0, 1, 2, 3, 4].map(i => cat.ru.C['praise.' + i]);
  check(gs[0] === sayL(tW) && gs[1] === (tW[4] ? sayLike(tW) : tW[2] + '!') && good.includes(gs[2]), 'S2.0: остров, верно — буква … слово … похвала', JSON.stringify(gs));
  let pr = await page.evaluate(k => { const d = window.__g.progress.data; return d.ru[k] || d.en[k] || null; }, tk);
  must(pr && pr.n >= 1, `у буквы «${tk}» записан показ`, JSON.stringify(pr));
  must(pr.l >= 1 && pr.t.length >= 1, `у буквы «${tk}» записан успех после ошибки и время`, JSON.stringify(pr));
  must(pr.e >= 1 && pr.c[wrong] >= 1, `таран «${wrong}» записан как путаница с «${tk}»`, JSON.stringify(pr.c));
  must(pr.h >= 1, 'находка с подсказкой отмечена');

  // S3.2: Leitner boxes. A round: wait for the next letter, let it land, ram it quickly.
  const round = () => page.evaluate(() => {
    const g = window.__g;
    for (let i = 0; i < 20 && !g.target; i++) g.botSim(1);
    if (!g.target) return null;
    g.ltick(3);
    const k = g.target[0], i = g.letters.findIndex(l => l.d === g.target);
    const asked = g.learn.open.includes(k);
    g.hit(i, 0, 1);
    return { k, asked, b: g.progress.data.ru[k].b, kk: g.progress.data.ru[k].k };
  });
  const up0 = await page.evaluate(() => window.__g.learn.cfg.up[0]);
  const seen = {}; let promoted = null, offSet = false;
  for (let n = 0; n < 40 && !promoted; n++) {
    const r = await round();
    if (!r) break;
    if (!r.asked) offSet = true;
    seen[r.k] = (seen[r.k] || 0) + 1;
    if (r.b === 1) promoted = { k: r.k, finds: seen[r.k] };
  }
  must(!offSet, 'загадываются только открытые буквы', JSON.stringify(seen));
  must(promoted && promoted.finds === up0, `после ${up0} быстрых находок подряд буква перешла в «учится»`, JSON.stringify({ promoted, seen }));

  // Ramming a wrong letter drops the asked one from «knows» to «learning».
  const dem = await page.evaluate(() => {
    const g = window.__g;
    for (let i = 0; i < 20 && !g.target; i++) g.botSim(1);
    g.ltick(3);
    const k = g.target[0]; g.learn.setBox(k, 2);
    const i = g.letters.findIndex(L => L.state === 'idle' && L.d !== g.target && !(L.cool > 0));
    if (i < 0) return null;
    g.hit(i, 0, 1);
    return { k, b: g.progress.data.ru[k].b };
  });
  must(dem && dem.b === 1, 'таран неверной буквы: загаданная из «знает» в «учится»', JSON.stringify(dem));

  // When at most 3 open letters are below «knows», the next letter opens, is celebrated and asked first.
  const unl = await page.evaluate(() => {
    const g = window.__g, open = g.learn.open;
    open.forEach((k, i) => g.learn.setBox(k, i < 4 ? 2 : 0));
    g.hit(g.letters.findIndex(l => l.d === g.target), 0, 1); // finish the round
    window.__spoken.length = 0;
    for (let i = 0; i < 20 && !g.target; i++) g.botSim(1);
    return { before: open, after: g.learn.open, t: g.target && g.target[0], card: document.querySelector('#card').textContent };
  });
  must(unl.after.length === 7 && unl.after[6] === 'С', 'четыре буквы «знает» → открылась седьмая «С»', unl.after.join(' '));
  must(unl.t === 'С', 'новая буква загадана первой', unl.t);
  must(/Новая буква/.test(unl.card), 'показана карточка «Новая буква!»', unl.card);
  const nE = await entryOf(unl.t);
  check(await heard(['Новая буква!', sayL(nE), sayLike(nE)], 0), `S2.0: остров, новая буква — «Новая буква!» … «${sayL(nE)}» … «${sayLike(nE)}»`,
    JSON.stringify(await page.evaluate(() => window.__spoken)));
  await page.waitForTimeout(300);
  await elShot(page, '#card', 'card-new-letter.png', 'карточка новой буквы');
  await page.evaluate(() => { const p = window.__g.progress; p.toggle(); });
  await page.waitForTimeout(100);
  await elShot(page, '#progressDbg', 'progress-table.png', 'таблица по P с коробками');
  must(await page.evaluate(() => /открыто 7 из 33/.test(document.querySelector('#progressDbg').textContent)), 'в таблице по P «открыто 7 из 33»');
  await page.evaluate(() => window.__g.progress.toggle());

  // «Катаемся» still uses every letter.
  await page.click('#menuBtn');
  await page.click('[data-mode="free"]');
  await page.click('#go');
  await adv(page, .3);
  const freeOn = await page.evaluate(() => { const g = window.__g, open = g.learn.open; return g.letters.filter(L => L.state !== 'off' && !open.includes(L.d[0])).length; });
  must(freeOn > 0, 'в «Катаемся» на острове и неоткрытые буквы', `неоткрытых на острове: ${freeOn}`);
  pr = await page.evaluate(k => window.__g.progress.data.ru[k], tk);


  // The «След к букве» switch turns the trail off and survives a reload.
  await page.click('#menuBtn');
  await page.click('#trailBtn');
  must(await page.getAttribute('#trailBtn', 'aria-pressed') === 'false', 'переключатель «След к букве» выключен');
  await page.click('#go');
  await adv(page, .5);
  must(!(await page.evaluate(() => window.__g.trail.visible)), 'выключенный след не виден');
  await audit(page, '«Катаемся» и «Найди букву»');
  await page.reload();
  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'игра перезагрузилась');
  await page.evaluate(() => { window.__g.runner.cfg.maxRound = 60; });   // F4a: the old whole-round checks fly 60 s: the ceiling ends them
  must(await page.getAttribute('#trailBtn', 'aria-pressed') === 'false', 'после перезагрузки след всё ещё выключен');
  const pr2 = await page.evaluate(k => { const d = window.__g.progress.data; return d.ru[k] || d.en[k] || null; }, tk);
  must(pr2 && pr2.n === pr.n && pr2.l === pr.l && pr2.c[wrong] === pr.c[wrong] && pr2.b === pr.b, 'статистика букв и коробки пережили перезагрузку', JSON.stringify(pr2));
  must(await page.evaluate(() => window.__g.learn.open.length === 7), 'после перезагрузки открыто 7 букв');
  await page.click('#trailBtn');
  must(await page.evaluate(() => JSON.parse(localStorage.getItem('bukvomobil')).trail === true), 'след снова включён и сохранён');

  // F2: letters in flight, as players get it (no ?dev): the circle launches the flight in the flee view and the
  // skyTale look; the voice asks a letter, the right one counts as a find, a wrong one as a mix-up, a missed row
  // repeats the task; a letter opened in flight gets the island's party; the round ends with «Поймано букв: N».
  // F2b: the queue itself, on a fake voice (each utterance lasts 0.3 s): a new task does not cut the phrase being
  // said, drops what still waits, keeps ≥ 0.6 s between phrases and its own pause inside one; a stale part is skipped
  const qt = await page.evaluate(async () => {
    const { createVoiceQueue } = await import('./js/voice-queue.js?v=dev');
    const { createClock } = await import('./js/sim.js?v=dev');
    const c = createClock({ manual: true }), ev = [], r2 = v => +v.toFixed(3);
    const q = createVoiceQueue({ now: c.now, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout,
      speak: (text, rate, done) => { const e = { text, rate, a: r2(c.now()) }; ev.push(e); c.setTimeout(() => { e.b = r2(c.now()); done(); }, 300); } });
    q.push([{ text: 'A1', rate: .8 }, { text: 'A2' }], { replace: true });
    c.advance(.1);
    q.push([{ text: 'B1', rate: .8 }, { text: 'B2' }], { replace: true });
    q.push([{ text: 'C-stale', ok: () => false }]);
    c.advance(10);
    return ev;
  });
  const qtx = qt.map(e => e.text).join(' '), gap = (a, b) => +(a - b).toFixed(3);
  check(qtx === 'A1 B1 B2' && qt[0].b !== undefined && gap(qt[1].a, qt[0].b) >= .6 && gap(qt[2].a, qt[1].b) >= .5 && qt[0].rate === .8,
    'F2b: очередь — фраза не обрывается, ждущее старое выкинуто, пауза ≥ 0,6 с между фразами и 0,5 с внутри, устаревшее пропущено', JSON.stringify(qt));
  await page.evaluate(() => window.__g.progress.reset());
  await page.click('[data-mode="free"]');
  await page.click('#go');
  must(ok(await until(page, () => window.__g.stations.list[0].visible, null, 3)), 'F2: без ?dev круг у избушки виден');
  await page.evaluate(() => {
    window.__spoken.length = 0;
    const g = window.__g, s = g.stations.list[0]; Object.assign(g.car, { x: s.x, z: s.z, v: 0 }); g.snap();
  });
  // T1: on the virtual clock the circle launches exactly after 2 s (± one 0.05 s step), then the fade
  const tLaunch = await until(page, () => window.__g.stations.info().phase !== 'idle', null, 3);
  // W1/W1v: the circle opens the hut's window (no ?dev): one screen, the items round the hero, the goal empty («free
  // flight»); the countdown waits while the host speaks, then the goal starts by itself after 8 s
  const tWin = ok(tLaunch) ? await until(page, () => window.__g.stations.info().phase === 'on' && window.__g.locations.info('yaga').window.open, null, 1) : null;
  must(ok(tLaunch) && Math.abs(tLaunch - 2) <= STEP + 1e-6 && ok(tWin), 'W1: без ?dev 2 с в круге открывают окошко избушки (2 с ± шаг 0,05 с)',
    `в круге ${tLaunch} с, затемнение ${tWin} с`);
  const w0 = await page.evaluate(() => ({ ...window.__g.locations.info('yaga'), runner: window.__g.runner.active,
    labels: [...document.querySelectorAll('#locWin .bub .lbl')].map(e => e.textContent), goal: document.querySelector('#locWin .go .glbl').textContent,
    viewLabels: [...document.querySelectorAll('#locWin .vw span')].map(e => e.textContent), lit: document.querySelector('#locWin .vw.on').dataset.id,
    dashed: [...document.querySelectorAll('#locWin .bub')].every(b => !b.classList.contains('won') && getComputedStyle(b.querySelector('.orb')).borderStyle === 'dashed'),
    star: !!document.querySelector('#locWin .scroll .star') && !document.querySelector('#locWin .scroll b'), cv: !!document.querySelector('#locWin .stage canvas') }));
  check(JSON.stringify(w0.labels) === JSON.stringify(['КОТ', 'ШЛЯПА', 'МЕТЛА', 'ПЛАЩ']) && w0.goal === 'Свободный полёт' && w0.window.item === null && w0.dashed && w0.star
    && JSON.stringify(w0.viewLabels) === JSON.stringify(['Удираем', 'Сзади', 'Атакуем']) && w0.lit === 'flee' && !w0.runner,
    'W1v: окошко — один экран: КОТ, ШЛЯПА, МЕТЛА, ПЛАЩ пунктиром, кнопка «Свободный полёт», в свитке звезда; значки Удираем, Сзади, Атакуем (горит «Удираем»); полёта нет',
    JSON.stringify({ labels: w0.labels, goal: w0.goal, item: w0.window.item, dashed: w0.dashed, star: w0.star, views: w0.viewLabels, lit: w0.lit }));
  check(w0.cv && w0.stage.on && w0.stage.host && JSON.stringify(w0.stage.worn) === '[]', 'W1v: в окошке 3D-герой на облаке и Баба-Яга, на герое ничего нет', JSON.stringify(w0.stage));
  // W1v: the countdown does not run while the host speaks
  const talk0 = await page.evaluate(() => ({ busy: window.__g.voiceQ.busy(), ...window.__g.locations.info('yaga').window }));
  check(await heard(['Ой, кто ко мне прилетел?', 'Что добудем, внучок?'], 0), 'W1: Баба-Яга встречает голосом: «Ой, кто ко мне прилетел?» … «Что добудем, внучок?»', JSON.stringify(await spokenFrom(0)));
  const talk1 = await page.evaluate(() => ({ busy: window.__g.voiceQ.busy(), ...window.__g.locations.info('yaga').window }));
  check(talk0.busy && talk0.paused && talk0.left === 8 && talk1.busy && talk1.paused && talk1.left === 8,
    'W1v: пока звучит фраза Яги, автостарт не начинается (кольцо стоит на 8 с)', JSON.stringify({ talk0, talk1 }));
  await draw(page); await page.waitForTimeout(300);
  await shot(page, 'w1-window.png', 'окошко избушки: ничего не собрано');
  const tQuiet = await until(page, () => !window.__g.voiceQ.busy(), null, 12);
  const tOn = ok(tQuiet) ? await until(page, () => window.__g.runner.active && window.__g.stations.info().phase === 'on', null, 9) : null;
  const on0 = await page.evaluate(() => ({ view: window.__g.runner.view, word: window.__g.locations.info('yaga').word, last: window.__g.progress.loc('yaga').last }));
  check(ok(tQuiet) && ok(tOn) && Math.abs(tOn - 8) <= STEP + 1e-6 && on0.view === 'flee' && on0.word === null && on0.last.item === null,
    'W1v: Яга договорила — через 8 с без нажатий пустая кнопка сама запускает свободный полёт («Удираем», без слова)', JSON.stringify({ tQuiet, tOn, ...on0 }));
  must(ok(tOn), 'F2: окошко запустило полёт');
  // S2.3: the first letters show once the call to the circle has been said
  must(ok(await until(page, () => window.__g.runner.task().armedS !== null, null, 8)), 'F2: в полёте появилось первое задание');
  const f0 = await page.evaluate(() => { const r = window.__g.runner; return { view: r.view, theme: r.theme, task: r.task(), objs: r.objects.filter(o => o.kind === 'letter'), open: window.__g.learn.open, spoken: [...window.__spoken] }; });
  check(f0.view === 'flee' && f0.theme === 'skyTale', 'F2: по умолчанию ракурс «Удираем» и тема «Сказка»', `${f0.view} ${f0.theme}`);
  // F2b: the voice in flight. The letter alone first ("Эм!"), then its anchor word ("Как мяч!"); never a letter after a word
  await page.evaluate(() => { window.__cancels = 0; window.__flightFrom = window.__spoken.length; });
  const tEntry = await entryOf(f0.task.target);
  check(f0.open.includes(f0.task.target) && await heard([sayL(tEntry), sayLike(tEntry)], 0), `F2b: задание голосом: «${sayL(tEntry)}» … «${sayLike(tEntry)}»`, JSON.stringify(await spokenFrom(0)));
  check(await page.evaluate(() => !!document.querySelector('#runAskP') && document.querySelector('#runAskP').textContent.length > 0), 'F2b: на плашке задания — картинка слова-якоря',
    await page.evaluate(() => document.querySelector('#runAsk').textContent));
  const lanes0 = f0.objs.map(o => o.lane);
  check(f0.objs.length >= 2 && f0.objs.length <= 3 && f0.objs.filter(o => o.ok).length === 1 && new Set(lanes0).size === lanes0.length
    && f0.objs.every(o => f0.open.includes(o.ch)), 'F2: ряд-задание — 1 верная и 1–2 обманки из открытых букв, в разных полосах', JSON.stringify(f0.objs));
  check(await page.isVisible('#runAsk') && await page.textContent('#runAskL') === f0.task.target, 'F2: загаданная буква на экране («Лови …»)');
  // F2b: the first task of a flight is coached: a blinking arrow towards the right letter and the ← / → button lit
  const c0 = await page.evaluate(() => { const r = window.__g.runner, t = r.task(), o = r.objects.find(o => o.ok && o.s === t.armedS); return { ui: r.coachUI(), lane: r.lane, at: o && o.lane, first: t.first, coach: t.coach }; });
  const d0 = Math.sign(c0.at - c0.lane);
  check(c0.first && c0.coach && d0 !== 0 && c0.ui.arrow && c0.ui.dir === d0 && c0.ui.l === (d0 < 0) && c0.ui.r === (d0 > 0) && await page.isVisible('#runHint'),
    `F2b: первое задание — мигающая стрелка ${d0 > 0 ? 'вправо' : 'влево'} и подсвечена кнопка ${d0 > 0 ? '→' : '←'}`, JSON.stringify(c0));
  await shot(page, 'runner-hint.png', 'подсказка: стрелка к верной букве и подсвеченная кнопка');
  // S2.3: the steps below hear every phrase out, which takes more than one round: the round is longer for them, and
  // then exactly a round's 60 s are flown on autopilot
  const round60 = await page.evaluate(() => { const c = window.__g.runner.cfg, was = c.maxRound; c.maxRound = 600; return was; });
  must(round60 === 60, 'F2: раунд полёта в этих проверках — 60 с (F4a: потолок maxRound)', String(round60));
  // fly the armed row: into the right letter, a wrong one or an empty lane. Returns what happened.
  const flyRow = (pg, want) => pg.evaluate(want => {
    const g = window.__g, r = g.runner, rec = () => { const t = r.task(); return { right: t.right, wrong: t.wrong, missed: t.missed }; };
    for (let i = 0; i < 600; i++) {
      const tk = r.task(), row = r.objects.filter(o => o.kind === 'letter' && o.s === tk.armedS);
      if (tk.armedS !== null && row.length) {
        let lane = null;
        if (want === 'right') lane = row.find(o => o.ok).lane;
        else if (want === 'wrong') lane = row.find(o => !o.ok).lane;
        else { const used = row.map(o => o.lane); lane = [-1, 0, 1].find(l => !used.includes(l)); if (lane === undefined) lane = row.find(o => o.ok).lane; }
        const skipping = want === 'missed' && row.length === 3;   // no empty lane here: take the right one and wait for the next row
        if (lane !== r.lane) r.move(Math.sign(lane - r.lane));
        const before = rec(), target = tk.target;
        g.adv(.05);
        const after = rec();
        if (JSON.stringify(after) !== JSON.stringify(before) && !skipping) {
          const at = window.__spoken.length, emotion = r.emotion;
          g.adv(.05); const boost = r.boost;   // it swells from 0
          // S2.3: the next letters show when the voice is free; after a wrong one look at once (the "oops!" face)
          if (want !== 'wrong') for (let n = 0; n < 160 && r.task().armedS === null && r.phase === 'fly'; n++) g.adv(.05);
          return { before, after, target, boost, asked: r.task().target, emotion, ch: (row.find(o => o.lane === lane) || {}).ch,
            card: (c => c.classList.contains('on') ? c.textContent : '')(document.querySelector('#card')), /* just shown: its fade-in starts at opacity 0 */ at, spoken: window.__spoken.slice(-3), log: r.task().log.slice(-1)[0] };
        }
      } else g.adv(.05);
    }
    return null;
  }, want);
  const prOf = k => page.evaluate(k => JSON.parse(JSON.stringify(window.__g.progress.data.ru[k] || null)), k);
  // right
  const k1 = f0.task.target, p1 = await prOf(k1);
  const at1 = await page.evaluate(() => window.__spoken.length);
  const rightF = await flyRow(page, 'right');
  must(rightF && rightF.after.right === rightF.before.right + 1, 'F2: верная буква поймана', JSON.stringify(rightF));
  check(rightF.emotion === 'joy', 'F2: верная буква — эмоция «радость»', rightF.emotion);
  const boost = rightF.boost;
  const p1b = await prOf(k1);
  check(p1b.f === p1.f + 1 && p1b.by.flight.f === (p1.by.flight ? p1.by.flight.f : 0) + 1, 'F2: верная буква → found в progress (с первой попытки, источник «полёт»)', JSON.stringify(p1b));
  const nextE = await entryOf(rightF.asked);
  check(await page.evaluate(() => window.__g.runner.task().log.slice(-1)[0].why === 'right') && await heard([sayL(nextE), sayLike(nextE)], at1),
    `F2b: после верной — следующее задание голосом «${sayL(nextE)}» … «${sayLike(nextE)}», похвала без слов`, JSON.stringify(await spokenFrom(at1)));
  check(boost > 0, 'F2: после верной буквы — короткое ускорение', `через 0,05 с: ${boost.toFixed(2)}`);
  // wrong
  const k2 = await page.evaluate(() => window.__g.runner.task().target), p2 = await prOf(k2);
  const wrongF = await flyRow(page, 'wrong');
  must(wrongF && wrongF.after.wrong === wrongF.before.wrong + 1, 'F2: влетели в неверную букву', JSON.stringify(wrongF));
  check(wrongF.emotion === 'oops', 'F2: неверная буква — эмоция «ой!»', wrongF.emotion);
  await page.evaluate(() => { window.__g.adv(.25); window.__g.runner.closeup('hero'); });
  await shot(page, 'runner-oops.png', 'эмоция «ой!» крупно');
  await page.evaluate(() => window.__g.runner.closeup(null));
  const p2b = await prOf(k2), e2 = await entryOf(k2), eW = await entryOf(wrongF.ch);
  check(p2b.e === p2.e + 1 && Object.values(p2b.c).reduce((a, b) => a + b, 0) === Object.values(p2.c).reduce((a, b) => a + b, 0) + 1 && p2b.by.flight.e >= 1,
    'F2: неверная буква → miss в progress (ошибка и путаница, источник «полёт»)', JSON.stringify(p2b));
  check(await heard(['Ой!', sayL(e2), sayLike(e2)], wrongF.at - 1), `F2b: неверная — «Ой!» … «${sayL(e2)}» … «${sayLike(e2)}»`, JSON.stringify(await spokenFrom(wrongF.at - 1)));
  check(!(await spokenFrom(wrongF.at - 1)).some(t => t.includes(sayL(eW)) || t.startsWith('Это ')), `F2b: неверную букву «${wrongF.ch}» голос не называет`, JSON.stringify(await spokenFrom(wrongF.at - 1)));
  check(wrongF.asked === k2, 'F2: после неверной задание то же');
  // a row flies by and nothing is caught: the task is repeated
  // (while the voice was heard out, rows went on; one of them may hit the rider before a row is missed)
  let miss = null;
  for (let n = 0; n < 5 && !(miss && miss.after.missed === miss.before.missed + 1); n++) miss = await flyRow(page, 'missed');
  const missN = await page.evaluate(() => window.__g.runner.task().log.filter(e => e.why === 'missed').length);
  must(miss && miss.after.missed === miss.before.missed + 1, 'F2: ряд пролетел, никто не пойман', JSON.stringify(miss));
  const eM = await entryOf(miss.target);
  check(miss.asked === miss.target && await heard([sayL(eM), sayLike(eM)], miss.at - 1), `F2b: задание повторилось, голос напомнил тем же форматом «${sayL(eM)}» … «${sayLike(eM)}»`, JSON.stringify(await spokenFrom(miss.at - 1)));
  check(ok(await until(page, ([k, n]) => window.__g.runner.task().log.filter(e => e.why === 'missed').slice(Math.max(0, n - 1)).some(e => e.k === k), [miss.target, missN], 4)),
    'F2: следующий ряд-задание — с той же буквой');
  // a letter opened during the flight: the island's party, and it is asked next
  const nl = await page.evaluate(() => window.__g.learn.unlockNext());
  await page.evaluate(() => { window.__spoken.length = 0; window.__spokenAt.length = 0; window.__spokenDur.length = 0; window.__flightFrom = 0; });
  const r3 = await flyRow(page, 'right');
  must(r3 && r3.asked === nl[0], `F2: открытая в полёте буква «${nl && nl[0]}» загадана следующей`, JSON.stringify(r3));
  check(r3.card.includes('Новая буква!'), 'F2: карточка «Новая буква!» прямо в полёте', r3.card);
  await page.waitForTimeout(300);   // the card's CSS fade-in, for the shot
  await shot(page, 'runner-newletter.png', 'новая буква в полёте');
  check(await heard(['Новая буква!', sayL(nl), sayLike(nl)], 0), `F2b: голос «Новая буква!» … «${sayL(nl)}» … «${sayLike(nl)}»`, JSON.stringify(await spokenFrom(0)));
  // F2b: the hint. Letters show with the right one in another lane and the child does not move: after 1.5 s
  // "Лети вправо/влево!" towards it, once; if the child moves first, no hint
  const hintRun = (pg, moveFirst, takeCurrent) => pg.evaluate(([moveFirst, takeCurrent]) => {
    const g = window.__g, r = g.runner, q = g.voiceQ;
    let armedS = takeCurrent ? null : r.task().armedS;
    for (let i = 0; i < 1500; i++) {
      const tk = r.task();
      if (tk.armedS !== null && tk.armedS !== armedS) {          // a new showing
        armedS = tk.armedS;
        const o = r.objects.find(o => o.ok && o.s === tk.armedS), why = tk.log.filter(e => e.why !== 'hint').slice(-1)[0].why;
        // a fresh showing only: just logged, its hint not said yet (a row the rider could not reach in time is no test)
        const last = tk.log.slice(-1)[0], fresh = takeCurrent || (last.why !== 'hint' && r.t - last.t <= .1);
        if (o && o.lane !== r.lane && fresh && (takeCurrent || why === 'first' || why === 'right')) {
          const h0 = tk.hints, n0 = q.log.length, dir = Math.sign(o.lane - r.lane);
          if (moveFirst) r.move(dir);
          let at15 = null;
          for (let k = 1; k <= 40; k++) { g.adv(.05); if (at15 === null && r.task().hints > h0) at15 = +(k * .05).toFixed(2); }
          return { dir, hints: r.task().hints - h0, at: at15, pushed: q.log.slice(n0).map(e => e.texts.join(' ')), log: r.task().log.slice(-1)[0] };
        }
      }
      const tk2 = r.task(), o2 = r.objects.find(o => o.ok && o.s === tk2.armedS);   // meanwhile catch the rows
      if (o2 && o2.lane !== r.lane) r.move(Math.sign(o2.lane - r.lane));
      g.adv(.05);
    }
    return null;
  }, [moveFirst, takeCurrent]);
  const hint = await hintRun(page, false, false);
  must(!!hint, 'F2b: нашлось задание, где верная буква не в полосе героя', '');
  const hintTxt = hint.dir > 0 ? 'Лети вправо!' : 'Лети влево!';
  check(hint.hints === 1 && hint.at >= 1.5 && hint.at <= 1.5 + STEP + 1e-6 && hint.pushed.includes(hintTxt), `F2b: герой не двинулся 1,5 с — подсказка «${hintTxt}» (одна)`, JSON.stringify(hint));
  const noHint = await hintRun(page, true, false);
  check(!!noHint && noHint.hints === 0 && !noHint.pushed.some(t => t.startsWith('Лети')), 'F2b: ребёнок двинулся сам — подсказки нет', JSON.stringify(noHint));
  // F2b: coaching comes back after 2 missed rows in a row and goes out after 2 right letters in a row
  for (let i = 0; i < 8; i++) {
    const t = await page.evaluate(() => window.__g.runner.task());
    if (t.tasks > 3 && !t.back && t.rights >= 2) break;
    await flyRow(page, 'right');
  }
  const cb0 = await page.evaluate(() => window.__g.runner.task());
  must(cb0.tasks > 3 && !cb0.back, 'F2b: первые 3 задания позади, подсказка погасла', JSON.stringify({ tasks: cb0.tasks, back: cb0.back, coach: cb0.coach }));
  check(!cb0.coach && !(await page.evaluate(() => window.__g.runner.coachUI().arrow)), 'F2b: после 3-го задания без неудач подсказки нет', JSON.stringify(cb0.log.slice(-2)));
  const coachNow = () => page.evaluate(() => { const r = window.__g.runner, t = r.task(), o = r.objects.find(o => o.ok && o.s === t.armedS);
    return { coach: t.coach, back: t.back, fails: t.fails, rights: t.rights, ui: r.coachUI(), dir: o ? Math.sign(o.lane - r.lane) : null }; });
  // rows of 2 letters for this part, so there is always an empty lane to miss in (3 letters fill every lane)
  const keepDecoys = await page.evaluate(() => { const c = window.__g.runner.taskCfg, k = [...c.decoys]; c.decoys = [1, 1]; return k; });
  await flyRow(page, 'right');
  const m1 = await flyRow(page, 'missed'), cm1 = await coachNow();
  const m2 = await flyRow(page, 'missed'), cm2 = await coachNow();
  check(!!m1 && !!m2 && !cm1.coach && cm2.coach && cm2.back && cm2.ui.arrow && cm2.ui.dir === cm2.dir && (cm2.dir < 0 ? cm2.ui.l : cm2.ui.r),
    'F2b: после 2 пропусков подряд подсказка вернулась (стрелка и кнопка)', JSON.stringify({ cm1, cm2 }));
  await flyRow(page, 'right'); const cr1 = await coachNow();
  await flyRow(page, 'right'); const cr2 = await coachNow();
  await page.evaluate(k => { window.__g.runner.taskCfg.decoys = k; }, keepDecoys);
  check(cr1.coach && !cr2.coach && !cr2.back && !cr2.ui.arrow && !cr2.ui.l && !cr2.ui.r, 'F2b: после 1 верной подсказка ещё горит, после 2 верных подряд погасла', JSON.stringify({ cr1, cr2 }));
  // the rest of the round on autopilot (right letters, stars on the way): ≥ 10 tasks in 60 s, every one shown ≥ 3 s ahead
  const fr = await page.evaluate(() => {
    const g = window.__g, r = g.runner, from = r.t, asked0 = r.task().asked;
    r.cfg.maxRound = from + 60;
    for (let i = 0; i < 1400 && r.phase === 'fly'; i++) {
      const tk = r.task(), o = r.objects.find(o => o.ok && o.s === tk.armedS);
      if (o && o.lane !== r.lane) r.move(Math.sign(o.lane - r.lane));
      g.adv(.05);
    }
    r.cfg.maxRound = 60;
    return { phase: r.phase, t: +(r.t - from).toFixed(3), asked: r.task().asked - asked0, letters: r.letters, stars: r.stars, task: r.task() };
  });
  must(fr.phase === 'end' && fr.t === 60, 'F2: раунд кончился через 60 с', JSON.stringify({ phase: fr.phase, t: fr.t }));
  check(fr.asked >= 10, 'F2: за 60 с раунда не меньше 10 заданий', `заданий ${fr.asked}, поймано за весь полёт ${fr.letters}`);
  check(fr.task.minShow >= 3, 'F2: буквы ряда-задания появляются ≥ 3 с до героя', `минимум ${fr.task.minShow.toFixed(2)} с`);
  const endT = await page.textContent('#runEndTxt');
  check(endT === `Поймано букв: ${fr.letters}` && await page.textContent('#runEndStars') === `⭐ Звёзд: ${fr.stars}`, 'F2: итог «Поймано букв: N» и звёзды', endT);
  // F2b: the lane rule, the first 3 tasks coached, the first flight's first 5 tasks next to the rider, the voice hint once a task
  check(fr.task.inLane === 0 && fr.task.asked >= 10, `F2b: за раунд верная буква ни разу не появилась в полосе героя (показов ${fr.task.asked})`, `в полосе героя: ${fr.task.inLane}`);
  const head = fr.task.head;
  check(head.filter(e => e.task <= 3).length >= 3 && head.filter(e => e.task <= 3).every(e => e.coach), 'F2b: первые 3 задания полёта — с подсказкой', JSON.stringify(head.slice(0, 6)));
  check(fr.task.first && head.filter(e => e.task <= 5).every(e => e.near && Math.abs(e.lane - e.rider) === 1) && head.some(e => e.task === 5),
    'F2b: первый полёт — первые 5 заданий только в соседней полосе', JSON.stringify(head.map(e => `${e.task}:${e.rider}→${e.lane}`)));
  check(new Set(fr.task.hintTasks).size === fr.task.hintTasks.length, 'F2b: голосовая подсказка — не больше одной на задание', JSON.stringify(fr.task.hintTasks));
  const sayEnd = n => cat.ru.C['end.' + (!n ? 'none' : n > 20 ? 'many' : n)];
  check(ok(await until(page, t => window.__spoken.includes(t), sayEnd(fr.letters), 10)), `F2b: итог голосом коротко «${sayEnd(fr.letters)}», звёзды только на экране`,
    JSON.stringify(await page.evaluate(() => window.__spoken.slice(-2))));
  // F2b: nothing was cut off in the flight, and phrases came at least the pause apart
  const vq = await page.evaluate(() => { const f = window.__flightFrom, at = window.__spokenAt.slice(f), len = window.__spokenDur.slice(f), tx = window.__spoken.slice(f);
    const gaps = at.slice(1).map((t, i) => ({ d: +(t - at[i] - len[i]).toFixed(2), a: tx[i], b: tx[i + 1] })); return { cancels: window.__cancels, n: tx.length, min: gaps.reduce((m, g) => g.d < m.d ? g : m, { d: 99 }) }; });
  // S2.3: the voice sets the pace: every new task's letter sounds as its letters show, and every showing gets its word
  const pace = await page.evaluate(() => {
    const at = window.__spokenAt.slice(window.__flightFrom), tx = window.__spoken.slice(window.__flightFrom), L = [], W = [];
    at.forEach((t, i) => { if (/^Как в слове/.test(tx[i])) W.push(t); });
    tx.forEach((t, i) => { if (Object.entries(window.__g.phrases.catalog.ru).some(([id, v]) => id.startsWith('letter.') && v === t)) L.push(/^Как в слове|^Молодец! |^Ничего! |^Полетали! |^Ох, устала /.test(tx[i + 1] || '') ? '' : `${t} → ${tx[i + 1]}`); });   // the result may replace the last word
    return { letters: L.length, words: W.length, cut: L.filter(Boolean) };
  });
  check(pace.letters >= 10 && pace.cut.length === 0 && pace.words >= pace.letters - 1, 'S2.3: в полёте за каждой названной буквой звучит её слово-якорь', JSON.stringify(pace));
  check(vq.cancels === 0, 'F2b: в полёте голос ни разу не оборван (speechSynthesis.cancel не вызывался)', `cancel: ${vq.cancels}`);
  check(vq.n >= 6 && vq.min.d >= .5, 'F2b: фразы в полёте идут друг за другом с паузой ≥ 0,5 с', JSON.stringify(vq));
  check(!(await page.isVisible('#runAsk')), 'F2: на итоге плашки «Лови» нет');
  await page.waitForTimeout(600);   // the result panel's CSS, for the shot
  await shot(page, 'runner-letters-end.png', 'итог раунда с буквами');
  await page.click('#runNext');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle' && document.querySelector('#runner').hidden, null, 3)), 'F2: «Дальше» вернул на остров');
  // after the flight «Катаемся» writes nothing again; the P table splits the counts by source
  const pn = await page.evaluate(() => JSON.stringify(window.__g.progress.data));
  await page.evaluate(() => { const g = window.__g, i = g.letters.findIndex(L => L.state === 'idle'); g.hit(i, 0, 1); });
  check(await page.evaluate(() => JSON.stringify(window.__g.progress.data)) === pn, 'F2: после полёта «Катаемся» снова не пишет статистику');
  await page.evaluate(() => window.__g.progress.toggle());
  check(await page.evaluate(() => { const t = document.querySelector('#progressDbg').textContent; return t.includes('остров: пок/усп/ош') && t.includes('полёт: пок/усп/ош'); }), 'F2: в таблице по P счётчики острова и полёта');
  await elShot(page, '#progressDbg', 'progress-table.png', 'таблица по P с источниками');
  await page.evaluate(() => window.__g.progress.toggle());
  // S2.0: the race, without a network: other players and robots. A typed name is on the screen, big, and never said
  await page.click('#menuBtn');
  await page.click('[data-bots="3"]');
  await page.click('[data-mode="race"]');
  await page.click('#go');
  await adv(page, 1);
  const raceSay = async (what, by) => {
    const at = await page.evaluate(([what, by]) => {
      const g = window.__g, at = window.__spoken.length, human = by === 'p9';
      if (human) g.remotes.set('p9', { nm: 'Вася', num: 3 });
      if (what === 'win') g.raceWin(by);
      else g.hitFx({ li: g.letters.findIndex(l => l.d[0] === 'М'), ok: true, by, nx: 0, nz: 1, sp: 0, hx: 0, hz: 0, g: 0, score: 0 });
      if (human) g.remotes.delete('p9');   // it has no car to draw
      return at;
    }, [what, by]);
    const seen = await page.evaluate(w => document.querySelector(w === 'win' ? '#win' : '#card .who').textContent, what);
    if (by === 'p9') {   // the name on the screen, while it is there (real time: its CSS transition)
      await page.waitForTimeout(400);
      await shot(page, `race-name-${what}.png`, what === 'win' ? 'гонка: имя победителя' : 'гонка: имя нашедшего букву');
    }
    await adv(page, 9);
    return { said: await spokenFrom(at), seen };
  };
  const gotP = await raceSay('got', 'p9'), gotB = await raceSay('got', 'bot1'), winP = await raceSay('win', 'p9'), winB = await raceSay('win', 'bot2');
  check(gotP.said.includes('Букву нашли!') && gotP.seen.includes('Вася') && winP.said.includes('Есть победитель!') && winP.seen.includes('Вася'),
    'S2.0: гонка, другой игрок — «Букву нашли!», «Есть победитель!», имя на экране', JSON.stringify({ gotP, winP }));
  check(gotB.said.includes('Бип нашёл!') && winB.said.includes('Победила Жужа!'), 'S2.0: гонка, бот — голосом по имени', JSON.stringify({ gotB, winB }));
  check(!(await page.evaluate(() => window.__all.some(t => t.includes('Вася')))), 'S2.0: имя игрока голосом не звучит');
  await page.click('#menuBtn');
  await page.click('[data-bots="0"]');
  await page.click('[data-mode="free"]');
  await audit(page, 'полёт и гонка');
  // without ?dev the view and look stay fixed whatever the URL says
  await page.goto(url + '&view=charge&theme=sky');
  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'игра загрузилась с ?view=charge без ?dev');
  await page.evaluate(() => { window.__g.runner.cfg.maxRound = 60; });   // F4a: the old whole-round checks fly 60 s: the ceiling ends them
  check(await page.evaluate(() => window.__g.runView === null && window.__g.runTheme === null), 'F2: без ?dev ?view= и ?theme= не действуют (W1: ракурс и тему даёт локация)');

  // H1: stations, with ?dev. The circle by the hut on chicken legs opens the broom flight (F1; a placeholder without ?dev).
  await page.goto(url + '&dev');
  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'игра загрузилась с ?dev');
  await page.evaluate(() => { window.__g.runner.cfg.maxRound = 60; });   // F4a: the old whole-round checks fly 60 s: the ceiling ends them
  await page.click('[data-mode="free"]');
  await page.click('#go');
  must(ok(await until(page, () => window.__g.stations.list[0].visible, null, 3)), 'с ?dev в «Катаемся» виден круг у избушки',
    JSON.stringify(await page.evaluate(() => window.__g.stations.list)));
  // Drive straight across the circle at speed: it must not launch.
  await page.evaluate(() => {
    window.__spoken.length = 0;
    const g = window.__g, s = g.stations.list[0], P = g.PADS.find(p => p.id === 'swamp');
    let ux = s.x - P.x, uz = s.z - P.z; const l = Math.hypot(ux, uz); ux /= l; uz /= l;
    const px = uz, pz = -ux;   // across the circle, parallel to the hut front
    Object.assign(g.car, { x: s.x - px * 25, z: s.z - pz * 25, h: Math.atan2(px, pz), v: 0 }); g.snap();
    g.inp.u = 1;
  });
  // Game time, not real time: headless Chromium draws only a few frames a second.
  const pass = await page.evaluate(() => {
    const g = window.__g, s = g.stations.list[0];
    let minD = 1e9, vIn = 0, maxHold = 0;
    for (let t = 0; t < 4; t += .05) {
      g.adv(.05);
      const d = Math.hypot(g.car.x - s.x, g.car.z - s.z);
      if (d < minD) { minD = d; vIn = g.car.v; }
      maxHold = Math.max(maxHold, g.stations.info().hold);
    }
    g.inp.u = 0;
    return { minD, vIn, maxHold, cur: g.stations.current, phase: g.stations.info().phase };
  });
  must(pass.minD < 2, 'машина проехала через круг', `ближе всего ${pass.minD.toFixed(1)} м, скорость ${pass.vIn.toFixed(1)} м/с`);
  must(pass.cur === null && pass.phase === 'idle', 'проезд через круг режим не запустил', JSON.stringify(pass));
  check(await page.evaluate(() => window.__spoken.some(t => t.includes('метле'))), 'голос позвал «Хочешь полетать на метле?»',
    JSON.stringify(await page.evaluate(() => window.__spoken)));
  // A view of the circle and the hut, then stand in the circle.
  await page.evaluate(() => {
    const g = window.__g, s = g.stations.list[0], P = g.PADS.find(p => p.id === 'swamp');
    let ux = s.x - P.x, uz = s.z - P.z; const l = Math.hypot(ux, uz); ux /= l; uz /= l;
    Object.assign(g.car, { x: s.x + ux * 10, z: s.z + uz * 10, h: Math.atan2(-ux, -uz), v: 0 }); g.snap();
  });
  await adv(page, 1.5);
  await shot(page, 'station.png', 'избушка и круг станции (?dev)');
  const half = await page.evaluate(() => {
    const g = window.__g, s = g.stations.list[0]; Object.assign(g.car, { x: s.x, z: s.z, v: 0 }); g.snap();
    g.adv(1.2);
    return g.stations.info().hold;
  });
  check(Math.abs(half - 1.2) <= STEP + 1e-6, 'в круге бежит обводка: за 1,2 с игрового времени — 1,2 с из 2', `${half.toFixed(2)} с из 2`);
  await shot(page, 'station-hold.png', 'машина в круге, обводка заполняется');
  const tRest = await until(page, () => window.__g.stations.info().phase !== 'idle', null, 2);
  must(ok(tRest) && Math.abs(1.2 + tRest - 2) <= STEP + 1e-6 && ok(await until(page, () => window.__g.stations.current === 'yaga' && window.__g.locations.info('yaga').window.open, null, 1)),
    'постояли в круге 2 с (± шаг 0,05 с) → окошко избушки', `ещё ${tRest} с после 1,2 с`);
  // W1v: the window from the keyboard, all the way: ↑ into the bubbles, ← to КОТ, Enter puts it into the goal; ↓ to
  // the goal, ← ← to «Сзади», Enter; → → → to the ×, Enter empties the goal; Enter on the goal starts: a free flight «Сзади»
  const K = async (key, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(key); return page.evaluate(() => window.__g.locations.info('yaga').window); };
  const kb = {};
  kb.up = await K('ArrowUp'); kb.left = await K('ArrowLeft'); kb.enter = await K('Enter');
  kb.down = await K('ArrowDown'); kb.view = await K('ArrowLeft', 2); kb.pick = await K('Enter');
  kb.x = await K('ArrowRight', 3); kb.clr = await K('Enter');
  const kbSaved = await page.evaluate(() => window.__g.progress.loc('yaga').last);
  check(kb.up.focus.row === 'ring' && kb.left.focus.k === 'cat' && kb.enter.item === 'cat' && kb.enter.scroll === '___' && kb.down.focus.k === 'go'
    && kb.view.focus.k === 'view:behind' && kb.pick.view === 'behind' && kb.x.focus.k === 'clr' && kb.clr.item === null && kb.clr.focus.k === 'go' && kb.clr.scroll === null
    && kbSaved.item === null && kbSaved.view === 'behind',
    'W1v: с клавиатуры: ↑ ← Enter — КОТ в кнопке (свиток ___); ↓ ← ← Enter — «Сзади»; → → → Enter — × вернул «Свободный полёт»; выбор сразу в progress',
    JSON.stringify({ ...Object.fromEntries(Object.entries(kb).map(([k, v]) => [k, { f: v.focus.k, item: v.item, view: v.view, scroll: v.scroll }])), kbSaved }));
  await page.keyboard.press('Enter');
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'постояли в круге и выбрали → начался полёт на метле');
  const viewB = await page.evaluate(() => ({ view: window.__g.runner.view, word: window.__g.locations.info('yaga').word, last: window.__g.progress.loc('yaga').last, saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga.last }));
  check(viewB.view === 'behind' && viewB.word === null && viewB.last.view === 'behind' && viewB.last.item === null && viewB.saved.view === 'behind',
    'W1v: Enter на кнопке — свободный полёт в ракурсе «Сзади», выбор сохранён в progress', JSON.stringify(viewB));
  await page.keyboard.press('Escape');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle' && document.querySelector('#runner').hidden, null, 3)),
    'Esc посреди полёта вернул на остров');
  const back = await page.evaluate(() => {
    const g = window.__g, s = g.stations.list[0], c = g.car, d = Math.hypot(c.x - s.x, c.z - s.z);
    const dot = (Math.sin(c.h) * (c.x - s.x) + Math.cos(c.h) * (c.z - s.z)) / d;
    return { d, r: s.r, dot, running: !document.body.classList.contains('menu') };
  });
  must(back.d > back.r && back.d < back.r + 6, 'машина рядом с кругом, вне его', `${back.d.toFixed(1)} м от центра, радиус ${back.r}`);
  must(back.dot > .9, 'машина стоит мордой от круга', `cos = ${back.dot.toFixed(2)}`);
  must(await page.evaluate(() => { const g = window.__g; g.adv(3); return g.stations.info().phase === 'idle'; }),
    'стоя рядом 3 с, режим сам не запускается снова');
  await shot(page, 'station-back.png', 'после возврата из полёта');

  // W1: the view is chosen in the location's window, not in the menu (F1b's menu switch is gone, ?dev too)
  await page.click('#menuBtn');
  check(!(await page.$('#viewSeg')) && !(await page.$('[data-view]')), 'W1: в меню нет «Ракурс полёта» и с ?dev — ракурс выбирают в окошке');
  // V1: the flight look switch stays in the menu with ?dev; the choice is saved
  must(await page.isVisible('#themeSeg'), 'с ?dev в меню есть «Тема полёта»');
  await page.click('[data-rtheme="skyTale"]');
  check(await page.evaluate(() => window.__g.runTheme === 'skyTale' && JSON.parse(localStorage.getItem('bukvomobil')).runTheme === 'skyTale')
    && await page.getAttribute('[data-rtheme="skyTale"]', 'aria-pressed') === 'true', 'тема «Сказка» выбрана в меню и сохранена');
  await page.click('[data-rtheme="sky"]');
  await page.click('#go');

  // F1: the broom flight — three lanes, one key press = one lane, stars, a 60 s round, back to the island.
  // F4a: this block steers at stars, not letters: the missed showings would bring hazards (counted in showings) — it checks the
  // lanes, the stars and the round, so the arsenal is off here (F3's own checks are below)
  await page.evaluate(() => { window.__spoken.length = 0; window.__g.runner.cfg.arsenal.on = false; window.__g.stations.enter('yaga', { item: null }); });
  must(ok(await until(page, () => window.__g.runner.active && window.__g.stations.info().phase === 'on', null, 1)), 'полёт начался');
  const r0 = await page.evaluate(() => { const r = window.__g.runner; return { lane: r.lane, t: r.t, stars: r.stars, n: r.objects.length, lead: r.lead(),
    hud: getComputedStyle(document.querySelector('#score')).display, flying: document.body.classList.contains('flying') }; });
  check(r0.lane === 0 && r0.stars === 0 && ok(await until(page, () => window.__g.runner.objects.length > 0, null, 8)), 'в начале средняя полоса, звёзд 0, впереди ряды', JSON.stringify(r0));
  check(await page.evaluate(() => { const t = window.__g.runner.task(); return !!t && t.first === false && window.__g.progress.data.ru && (window.__g.progress.data.fl.ru || 0) >= 2; }),
    'F2b: второй полёт — уже не «первый» (счётчик полётов в progress)', JSON.stringify(await page.evaluate(() => window.__g.progress.data.fl)));
  check(r0.lead >= 3, 'ряд виден из тумана не меньше чем за 3 с', `${r0.lead.toFixed(2)} с`);
  check(r0.flying && r0.hud === 'none', 'HUD острова спрятан');
  await adv(page, 1.2);
  await shot(page, 'runner-fly.png', 'полёт на метле со стороны камеры');
  // a key press changes the lane right in the key handler, before any frame
  const lanes = [];
  for (const k of ['ArrowLeft', 'ArrowLeft', 'KeyD', 'ArrowRight', 'ArrowRight', 'KeyA']) {
    await page.keyboard.press(k);
    lanes.push(await page.evaluate(() => window.__g.runner.lane));
  }
  check(JSON.stringify(lanes) === '[-1,-1,0,1,1,0]', '← → A D: одно нажатие — одна полоса, на краю лишнее нажатие ничего не ломает', JSON.stringify(lanes));
  const rep = await page.evaluate(() => {
    dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', repeat: true, bubbles: true }));
    return window.__g.runner.lane;
  });
  check(rep === 0, 'автоповтор зажатой клавиши полосу не меняет', `lane ${rep}`);
  const mid = await page.evaluate(() => { const r = window.__g.runner; r.tick(.2); r.move(-1); r.tick(.09); return r.x; });
  check(mid < -.3 && mid > -2.7, 'переход между полосами плавный', `x = ${mid.toFixed(2)}`);
  await shot(page, 'runner-lane.png', 'переход между полосами');
  await page.evaluate(() => window.__g.runner.tick(.3));
  check(await page.evaluate(() => Math.abs(window.__g.runner.x + 3) < .01), 'за ~0,2 с доехали до левой полосы');
  // steer into the nearest star's lane and fly into it
  const got = await page.evaluate(() => {
    const r = window.__g.runner;
    for (let i = 0; i < 1000 && r.stars === 0; i++) {   // F2: stars are rarer bonuses between task rows
      const s = r.objects.find(o => o.kind === 'star' && o.s < -2);
      if (s && s.lane !== r.lane) r.move(Math.sign(s.lane - r.lane));
      window.__g.adv(.05);
    }
    return { stars: r.stars, t: r.t };
  });
  must(got.stars >= 1, 'собрали звезду', JSON.stringify(got));
  check(await page.textContent('#runN') === String(got.stars), 'счётчик звёзд на экране', await page.textContent('#runN'));
  // the rest of the round in game time
  const fin = await page.evaluate(() => { const r = window.__g.runner; for (let i = 0; i < 1400 && r.phase === 'fly'; i++) window.__g.adv(.05); return { phase: r.phase, t: r.t, stars: r.stars, letters: r.letters }; });
  must(fin.phase === 'end' && fin.t === 60, 'раунд кончился через 60 с', JSON.stringify(fin));
  const endTxt = await page.textContent('#runEndTxt');
  check(endTxt === `Поймано букв: ${fin.letters}` && await page.textContent('#runEndStars') === `⭐ Звёзд: ${fin.stars}`, 'итог «Поймано букв: N» и звёзды', endTxt);
  await page.evaluate(() => { window.__g.runner.cfg.arsenal.on = true; });
  check(ok(await until(page, () => window.__spoken.some(t => /^(Молодец! [А-Я][а-я]+ (буква|буквы|букв)!|Молодец! Много букв!|Ничего! В следующий раз получится!)$/.test(t)), null, 10)), 'голос итога: «Молодец! N букв!» (или «Ничего! В следующий раз получится!»)',
    JSON.stringify(await page.evaluate(() => window.__spoken.slice(-3))));
  await page.waitForTimeout(600);   // the result panel's CSS, for the shot
  await shot(page, 'runner-end.png', 'итог раунда');
  await page.click('#runNext');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle' && document.querySelector('#runner').hidden, null, 3)),
    '«Дальше» вернул на остров');
  const back2 = await page.evaluate(() => {
    const g = window.__g, s = g.stations.list[0], c = g.car, d = Math.hypot(c.x - s.x, c.z - s.z);
    return { d, r: s.r, flying: document.body.classList.contains('flying'), hud: getComputedStyle(document.querySelector('#score')).display };
  });
  must(back2.d > back2.r && back2.d < back2.r + 6, 'после полёта машина у круга, вне его', JSON.stringify(back2));
  check(!back2.flying && back2.hud !== 'none', 'HUD острова снова виден');
  // the result screen goes back by itself after 8 s
  await page.evaluate(() => window.__g.stations.enter('yaga', { item: null }));
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'второй полёт начался');
  await page.evaluate(() => { const g = window.__g, r = g.runner; while (r.phase === 'fly') g.adv(.05); });
  // the result screen's own 8 s, then the fade back (0.32 s)
  const tBack = await until(page, () => window.__g.stations.info().phase !== 'on', null, 10);
  check(ok(tBack) && Math.abs(tBack - 8) <= STEP + 1e-6 && ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 1)),
    'итог сам вернул на остров через 8 с (± шаг 0,05 с)', `через ${tBack} с`);

  // F2: between task rows a row holds a bonus star a third of the time (F1b had one star every two rows on every row).
  const rs = await page.evaluate(() => window.__g.runner.rowStats(6000));
  check(rs.perRow > .31 && rs.perRow < .39 && rs.two === 0, 'между рядами-заданиями редкие звёзды: ≈ 0,35 на ряд', JSON.stringify(rs));

  // F1b: a whole round in every view. The face is seen all the time in flee and charge, clouds never show
  // through the lanes near the rider, the broom stays clear of the bottom edge.
  // V1: the same for the skyTale look (its own hero, backdrop layers, gold stars, Baba Yaga in flee).
  // V1: in flee a row in the middle lane stays clear of the rider's body for ≥ 3 s (rays from the camera).
  for (const theme of ['sky', 'skyTale']) {
  const tag = theme === 'sky' ? '' : ' [skyTale]';
  for (const view of ['behind', 'flee', 'charge']) {
    await page.evaluate(([v, th]) => { window.__g.runView = v; window.__g.runTheme = th; window.__g.stations.enter('yaga', { item: null }); }, [view, theme]);
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), `${view}${tag}: полёт начался`);
    const v0 = await page.evaluate(() => { const r = window.__g.runner; return { view: r.view, theme: r.theme, lead: r.lead(), speed: r.speed, box: r.riderBox(), occ: r.occlusion() }; });
    must(v0.view === view && v0.theme === theme, `${view}${tag}: ракурс и тема применились`, `${v0.view} ${v0.theme}`);
    if (view === 'flee') check(v0.occ.clear >= 3, `flee${tag}: ряд в средней полосе не закрыт героем ≥ 3 с`,
      `виден ${v0.occ.clear} с из ${v0.occ.lead} с, закрывается героем за ${v0.occ.hiddenAt} с до него`);
    else console.log(`  · ${view}${tag}: ряд в средней полосе виден ${v0.occ.clear} с, закрывается героем за ${v0.occ.hiddenAt} с до него`);
    if (theme === 'skyTale') {
      const st = await page.evaluate(() => { const r = window.__g.runner; return { layers: r.layers(), yaga: !!(r.chaser && r.chaser.userData.parts), scarf: !!r.hero.update }; });
      check(Object.keys(st.layers || {}).length === 5 && st.scarf, `${view}${tag}: фон из 5 слоёв, герой-малыш со шарфом`, JSON.stringify(st.layers));
      if (view === 'flee') check(st.yaga, 'flee [skyTale]: за героем гонится Баба-Яга в ступе');
      // V1b: the pictures listed in assets/runner/skyTale/layers.json are loaded (a missing file would also be
      // a console error); the cloud layers stay painted, the storm behind Baba Yaga keeps the painted puff
      if (view === 'behind') check(await waitFor(page, () => {
        const a = window.__g.runner.art(), img = n => a[n] === 'image';
        return ['sky', 'ground', 'horizon', 'puff-1', 'puff-2', 'puff-3', 'puff-4', 'puff-5'].every(img)
          && !img('clouds-far') && !img('clouds-near') && !img('puff');
      }, null, LOAD_MS), 'skyTale: картинки из layers.json загружены (небо, земля, горизонт, 5 облаков), облачные слои нарисованы кодом',
        JSON.stringify(await page.evaluate(() => window.__g.runner.art())));
    }
    check(v0.lead >= 3, `${view}${tag}: от появления ряда до героя ≥ 3 с`, `${v0.lead.toFixed(2)} с при ${v0.speed} м/с`);
    if (view === 'flee') check(v0.box.headY < -1 / 3, `flee${tag}: герой в нижней трети экрана`, `голова на ${v0.box.headY}`);
    if (view === 'flee') check(v0.box.heightPct > 20 && v0.box.heightPct < 30, `flee${tag}: герой ≈ 25% высоты экрана`, `${v0.box.heightPct}%, лицо ${v0.box.facePx} px`);
    if (view === 'charge') check(v0.box.headY > 1 / 3, `charge${tag}: герой в верхней трети экрана`, `голова на ${v0.box.headY}`);
    check(v0.box.y0 > -.85, `${view}${tag}: метла и ноги не упираются в нижний край`, `низ героя на ${v0.box.y0}`);
    // F2: the shot shows the task row with its letters on the way to the rider
    await page.evaluate(() => { const r = window.__g.runner; for (let i = 0; i < 200; i++) { const t = r.task(); if (t.armedS !== null && t.armedS > -r.speed * 2.2) break; window.__g.adv(.05); } });
    await shot(page, `runner-${theme}-${view}.png`, `полёт: ракурс ${view}${tag}, ряд-задание`);
    // The background moves, and one frame's contrast depends on what happens to be behind: at every distance the median
    // of 5 moments. The game's rule is a letter that reads for at least 3 s, so the last 4 s of the way are checked;
    // farther points are printed only (S2.3: in flee, skyTale, at 71 m = 4.4 s it is 2.98, and it was so before).
    const lc = await page.evaluate(() => {
      const r = window.__g.runner, a = [], med = v => [...v].sort((x, y) => x - y)[v.length >> 1];
      for (let i = 0; i < 5; i++) { if (i) window.__g.adv(.5); a.push(r.letterContrast(8).samples); }
      return a[0].map((x, i) => ({ m: -x.s, med: med(a.map(f => f[i].ratio)), low: Math.min(...a.map(f => f[i].ratio)), far: -x.s / r.speed > 4 }));
    });
    check(lc.some(x => !x.far) && lc.every(x => x.far || x.med >= 3), `${view}${tag}: буква на пути к герою контрастна к фону (≥ 3 за последние 4 с)`, lc.map(x => `${x.m}м:${x.med}${x.far ? ' (дальше 4 с, не проверяется)' : ''}`).join(' ') + `; худший кадр ${Math.min(...lc.filter(x => !x.far).map(x => x.low))}`);
    const run = await page.evaluate(faces => {
      const g = window.__g, r = g.runner, res = { faceBad: [], clouds: 0, low: 9, joy: false, glance: 0, n: 0, hz: [], things: 0 };
      let i = 0, asked = r.task().asked;
      while (r.phase === 'fly' && i < 2000) {
        // F2: fly at the right letter of the task row; at a star now and then
        const tk = r.task(), o = r.objects.find(o => o.ok && o.s === tk.armedS), s = r.objects.find(o => o.kind === 'star' && o.s < -2);
        // F3: a hazard is never in the right letter's lane or row, nor (at a showing, nearer) in a lane between the rider and it
        const hz = r.objects.filter(h => (h.kind === 'pot' || h.kind === 'shroom') && h.s < 0);
        if (o) for (const h of hz) if (h.lane === o.lane || h.s === o.s) res.hz.push(`${r.t.toFixed(2)} ${h.kind}@${h.lane} у буквы`);
        if (tk.asked > asked && o) { asked = tk.asked; const lo = Math.min(r.lane, o.lane), hi = Math.max(r.lane, o.lane);
          for (const h of hz) if (h.s > o.s && h.lane > lo && h.lane < hi) res.hz.push(`${r.t.toFixed(2)} ${h.kind}@${h.lane} на пути`); }
        if (!r.task().tasks && r.objects.some(h => ['pot', 'shroom', 'apple', 'feather'].includes(h.kind))) res.hz.push(`${r.t.toFixed(2)} помеха до первого задания`);   // F3b
        const go = s && r.stars < 2 && (!o || s.s > o.s) ? s : o;
        if (go && go.lane !== r.lane) r.move(Math.sign(go.lane - r.lane));
        const before = r.stars + r.letters;
        g.adv(.05); i++;
        if (r.stars + r.letters > before && r.emotion === 'joy') res.joy = true;
        res.glance = Math.max(res.glance, Math.abs(g.RUNNER.headPivot.rotation.y));
        if (i % 5 === 0) {
          res.n++;
          if (faces) { const f = r.faceVisible(); if (!f.ok) res.faceBad.push(`${r.t.toFixed(2)}: ${f.bad.join(',')}`); }
          if (i % 10 === 0) { res.clouds += r.cloudHits(); res.low = Math.min(res.low, r.riderBox().y0); }
        }
      }
      return { ...res, phase: r.phase, t: r.t, stars: r.stars, letters: r.letters, asked: r.task().asked, minShow: r.task().minShow, things: r.arsenal().log.length, hearts: r.hearts };
    }, view !== 'behind');
    must(run.phase === 'end' && run.t === 60, `${view}${tag}: раунд пройден до итога`, JSON.stringify({ phase: run.phase, t: run.t }));
    check(run.letters >= 1 && run.joy, `${view}${tag}: поймал букву или звезду — радость`, `букв ${run.letters}, звёзд ${run.stars}`);
    check(run.asked >= 10 && run.minShow >= 3, `${view}${tag}: ≥ 10 заданий за раунд, буквы появляются ≥ 3 с до героя`, `заданий ${run.asked}, минимум ${run.minShow.toFixed(2)} с, предметов ${run.things}`);
    check(run.things > 0 && run.hz.length === 0, `${view}${tag}: F3 — помехи только после первого задания, не в полосе и не в ряду верной буквы, путь к ней свободен`, `предметов ${run.things}, сердечек ${run.hearts}; ${run.hz.slice(0, 4).join('; ')}`);
    if (view !== 'behind') check(run.faceBad.length === 0, `${view}${tag}: лицо видно весь раунд, его ничего не закрывает`,
      `проверок ${run.n}, плохих ${run.faceBad.length}: ${run.faceBad.slice(0, 4).join('; ')}`);
    if (view === 'flee') check(run.glance > .5, `flee${tag}: герой оглядывается через плечо`, `поворот головы до ${run.glance.toFixed(2)} рад`);
    check(run.clouds === 0, `${view}${tag}: облака не попадают на полосы`, `лучей через полосы в облако: ${run.clouds}`);
    check(run.low > -.85, `${view}${tag}: низ героя весь раунд выше нижнего края`, `${run.low}`);
    await adv(page, .6);
    check(await page.evaluate(() => window.__g.runner.emotion) === 'proud', `${view}${tag}: на итоге гордость`);
    await page.waitForTimeout(700);   // the result panel's CSS transition, before its box is read
    if (view === 'charge') {
      const e = await page.evaluate(() => { const b = window.__g.runner.riderBox(), p = document.querySelector('#runEnd .panel').getBoundingClientRect();
        return { heroBottom: Math.round((1 - b.y0) / 2 * innerHeight), panelTop: Math.round(p.top) }; });
      check(e.panelTop > e.heroBottom, `charge${tag}: плашка итога ниже героя, гордость видна`, JSON.stringify(e));
    }
    await shot(page, `runner-${theme}-${view}-end.png`, `итог: ракурс ${view}${tag}`);
    await page.click('#runNext');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), `${view}${tag}: «Дальше» вернул на остров`);
  }
  }
  // narrow (portrait) screen: still three lanes on screen, the rider clear of the bottom edge, rows ≥ 3 s ahead
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['sky', 'skyTale']) for (const view of ['behind', 'flee', 'charge']) {
    const tag = theme === 'sky' ? '' : ' [skyTale]';
    await page.evaluate(([v, th]) => { window.__g.runView = v; window.__g.runTheme = th; window.__g.stations.enter('yaga', { item: null }); }, [view, theme]);
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), `${view}${tag} (узкий экран): полёт начался`);
    const n = await page.evaluate(() => { const r = window.__g.runner; window.__g.adv(.5); return { lead: r.lead(), box: r.riderBox(), face: r.faceVisible().ok, clouds: r.cloudHits() }; });
    check(n.lead >= 3 && n.box.y0 > -.85 && n.clouds === 0 && (view === 'behind' || n.face), `${view}${tag} (узкий экран): ряд ≥ 3 с, герой целиком, лицо видно, облака не на полосах`, JSON.stringify(n));
    await shot(page, `runner-${theme}-${view}-narrow.png`, `полёт на узком экране: ${view}${tag}`);
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), `${view}${tag} (узкий экран): Esc вернул на остров`);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  {
  // F3: Baba Yaga's arsenal (no ?dev needed): hearts on screen, nothing before the first task (F3b), pots −1, apples +1 (at most 3),
  // the feather's shield, fly agaric spells that never touch the controls, and a soft end at 0 hearts.
  // The rules of where things go are checked over whole rounds above (F2 autopilot and every view).
  await page.evaluate(() => { window.__g.runView = 'flee'; window.__g.runTheme = 'skyTale'; window.__g.stations.enter('yaga', { item: null }); });
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'F3: полёт начался');
  const h0 = await page.evaluate(() => ({ hearts: window.__g.runner.hearts, shown: !document.querySelector('#runHearts').hidden, n: document.querySelector('#runHearts').dataset.n, text: document.querySelector('#runHearts').textContent }));
  check(h0.hearts === 3 && h0.shown && h0.n === '3' && h0.text === '❤️❤️❤️', 'F3: на старте 3 сердечка, видны на экране', JSON.stringify(h0));
  // F3b: arsenal.from = 0 — nothing before the first task; after it things may come at once
  const quiet = await page.evaluate(() => {
    const g = window.__g, r = g.runner, seen = [], THINGS = ['pot', 'shroom', 'apple', 'feather'];
    for (let i = 0; i < 400 && !r.task().tasks; i++) { for (const o of r.objects) if (THINGS.includes(o.kind)) seen.push(`${r.t.toFixed(2)}:${o.kind}`); g.adv(.05); }
    const log0 = r.arsenal().log.length, t1 = r.t;
    let first = null;
    for (let i = 0; i < 400 && first === null; i++) { g.adv(.05); const a = r.arsenal(); if (a.log.length) first = a.log[0]; }
    return { seen, log0, first, t1 };
  });
  check(quiet.seen.length === 0 && quiet.log0 === 0, 'F3b: до первого задания помех и бонусов нет', JSON.stringify(quiet.seen.slice(0, 4)));
  check(!!quiet.first && quiet.first.task >= 1 && quiet.first.t < 20, 'F3b: после первого задания помехи появляются, не дожидаясь 20 с', JSON.stringify({ first: quiet.first, firstTask: quiet.t1 }));
  // from here on only the things the test puts itself; let what is on the way go by
  await page.evaluate(() => { const g = window.__g, r = g.runner; r.cfg.arsenal.on = false; for (let i = 0; i < 120; i++) g.adv(.05); r.cfg.maxRound = 9999; r.hearts = 3; });
  // the rider flies through one thing put in its own lane ~1.2 s ahead
  const flyThing = (kind, sec = 1.2) => page.evaluate(([kind, sec]) => {
    const g = window.__g, r = g.runner, b = r.arsenal(), at = window.__spoken.length, s = r.put(kind, r.lane + 1, sec);
    if (s === null) return null;
    let shake = false;
    for (let i = 0; i < 80; i++) { g.adv(.05); if (r.arsenal().shake) shake = true; if (!r.objects.some(o => o.kind === kind && o.s < 0)) break; }
    const a = r.arsenal();
    return { s, before: b.hearts, after: a.hearts, shield: a.shield, blocked: a.blocked - b.blocked, spell: a.spell, shake, said: window.__spoken.slice(at), phase: r.phase };
  }, [kind, sec]);
  const wr = await page.evaluate(() => window.__g.runner.hearts);
  const wf = await flyRow(page, 'wrong');
  check(!!wf && wf.after.wrong === wf.before.wrong + 1 && await page.evaluate(() => window.__g.runner.hearts) === wr, 'F3: неверная буква сердечко не отнимает', `сердечек ${wr} → ${await page.evaluate(() => window.__g.runner.hearts)}`);
  const keepDecoysF3 = await page.evaluate(() => { const c = window.__g.runner.taskCfg, k = c.decoys; c.decoys = [0, 0]; return k; });   // no wrong letter to drop «Бум!» from the queue
  // «Бум!» is said into a free voice (the letters come first): no new letters for a while, the last row gone, silence
  const keepGap = await page.evaluate(() => { const c = window.__g.runner.taskCfg, k = c.minGap; c.minGap = 99; return k; });
  await until(page, () => window.__g.voiceQ.left() === 0 && window.__g.runner.task().armedS === null, null, 15);
  const pot1 = await flyThing('pot', .8);
  await page.evaluate(k => { window.__g.runner.taskCfg.minGap = k; }, keepGap);
  const boomFrom = await page.evaluate(() => window.__spoken.length) - pot1.said.length;
  check(!!pot1 && pot1.after === pot1.before - 1 && pot1.shake && await heard([cat.ru.C.boom], boomFrom, 3), `F3: котелок — −1 сердечко, встряска, голос «${cat.ru.C.boom}»`, JSON.stringify({ ...pot1, said: await spokenFrom(boomFrom) }));
  check(await page.evaluate(() => document.querySelector('#runHearts').dataset.n) === String(pot1.after), 'F3: сердечки на экране обновились', await page.textContent('#runHearts'));
  const ap1 = await flyThing('apple'), ap2 = await flyThing('apple');
  check(!!ap1 && !!ap2 && ap1.after === ap1.before + 1 && ap2.after === 3 && ap2.before === 3, 'F3: яблочко +1 сердечко, больше 3 не бывает', `${ap1 && ap1.before} → ${ap1 && ap1.after} → ${ap2 && ap2.after}`);
  const fe = await flyThing('feather');
  const shownNow = await page.evaluate(() => window.__g.runner.arsenal().shown);
  check(!!fe && fe.shield > 4 && shownNow, 'F3: перо — щит на 5 с, виден на герое', JSON.stringify({ shield: fe && fe.shield, shownNow }));
  const pot2 = await flyThing('pot');
  await flyThing('feather');   // a fresh shield: the fly agaric must meet it well before it fades
  const sh2 = await flyThing('shroom');
  check(!!sh2 && sh2.shield > .5, 'F3: мухомор встретил щит', JSON.stringify(sh2));
  check(!!pot2 && pot2.after === pot2.before && pot2.blocked === 1 && !pot2.shake, 'F3: щит гасит котелок — сердечко цело', JSON.stringify(pot2));
  check(!!sh2 && !sh2.spell && sh2.blocked === 1, 'F3: под щитом мухомор не действует', JSON.stringify(sh2));
  const shOff = await until(page, () => window.__g.runner.arsenal().shield === 0 && !window.__g.runner.arsenal().shown, null, 6);
  check(ok(shOff), 'F3: щит гаснет сам через 5 с', `ещё ${shOff} с`);
  // fly agaric spells: the lanes, the keys, the speed and the letters stay as they are
  const spells = await page.evaluate(() => {
    const g = window.__g, r = g.runner, out = {};
    for (const k of ['spots', 'hiccup', 'bighead']) {
      while (r.lane !== 0) { r.move(-Math.sign(r.lane)); g.adv(.3); }
      r.cast(k); g.adv(.4);
      const a = r.arsenal(), sp = r.speed, l0 = r.lane;
      // F3b: the spots are on the hat (a red cap with white dots), none on the head or the face
      const h = r.hero, onHead = []; h.head.traverse(o => { if (o.name === 'spots') onHead.push(o.name); });
      const cap = h.hat.getObjectByName('spots'), look = { hatRed: h.hat.material.color.getHex() === 0xe0352b, dots: cap ? cap.visible && cap.children.length : 0, onHead: onHead.length };
      const s0 = r.objects.filter(o => o.s < -5).map(o => o.s);   // rows on the way: they must move on at the same pace
      const moved = r.move(1); g.adv(r.cfg.laneTime + .05);
      const x = r.x, l1 = r.lane;
      const dS = sp * (r.cfg.laneTime + .05), row2 = !s0.length || s0.some(a => r.objects.some(o => Math.abs(o.s - (a + dS)) < .02));
      const left = r.move(-1); g.adv(r.cfg.laneTime + .05);
      out[k] = { spell: a.spell, spots: a.spots, head: a.head, look, moved, lane: [l0, l1, r.lane], x: +x.toFixed(3), laneX: l1 * r.cfg.laneW, left, speed: [sp, r.speed], rowsKeepPace: row2,
        occ: k === 'bighead' ? r.occlusion() : null };
      g.adv(3);
      out[k].after = { spell: r.arsenal().spell, spots: r.arsenal().spots, head: r.arsenal().head, hatRed: r.hero.hat.material.color.getHex() === 0xe0352b };
    }
    return out;
  });
  check(spells.spots.spell === 'spots' && spells.spots.spots && spells.hiccup.spell === 'hiccup' && spells.bighead.spell === 'bighead' && spells.bighead.head > 1.2,
    'F3: мухомор — пятнышки, икота, большая голова', JSON.stringify(Object.fromEntries(Object.entries(spells).map(([k, v]) => [k, { spell: v.spell, spots: v.spots, head: v.head }]))));
  check(spells.spots.look.hatRed && spells.spots.look.dots >= 10 && spells.spots.look.onHead === 0 && !spells.hiccup.look.hatRed,
    'F3b: пятнышки мухомора — белые точки на красной шапке, на голове и лице их нет', JSON.stringify(Object.fromEntries(Object.entries(spells).map(([k, v]) => [k, v.look]))));
  check(Object.values(spells).every(v => v.moved && v.left && v.lane[1] === v.lane[0] + 1 && v.lane[2] === v.lane[0] && Math.abs(v.x - v.laneX) < 1e-3 && v.speed[0] === v.speed[1] && v.rowsKeepPace),
    'F3: мухомор не меняет управление: одно нажатие — одна полоса в ту же сторону, скорость та же', JSON.stringify(Object.fromEntries(Object.entries(spells).map(([k, v]) => [k, { lane: v.lane, x: v.x, speed: v.speed, moved: v.moved, left: v.left, pace: v.rowsKeepPace }]))));
  check(spells.bighead.occ && spells.bighead.occ.clear >= 3, 'F3: с большой головой ряд в средней полосе виден ≥ 3 с (буквы не спрятаны)', JSON.stringify(spells.bighead.occ));
  check(Object.values(spells).every(v => !v.after.spell && !v.after.spots && v.after.head === 1 && !v.after.hatRed), 'F3: через 3 с мухомор проходит', JSON.stringify(Object.values(spells).map(v => v.after)));
  // the shot: a pot and a fly agaric on their way, the rider spotted, under the shield
  await page.evaluate(() => {
    const g = window.__g, r = g.runner;
    while (r.lane !== 0) { r.move(-Math.sign(r.lane)); g.adv(.3); }
    r.put('feather', 1, .5);
    for (let i = 0; i < 80 && !r.arsenal().shield; i++) g.adv(.05);
    r.put('pot', 0, 1.4);
    for (let i = 0; i < 60 && r.objects.some(o => o.kind === 'pot' && o.s < -20); i++) g.adv(.05);
    r.put('shroom', 2, 1.6);
    for (let i = 0; i < 60 && r.objects.some(o => o.kind === 'pot' && o.s < -11); i++) g.adv(.05);
    r.cast('spots'); g.adv(.3);
  });
  await shot(page, 'f3-arsenal.png', 'полёт: котелок, мухомор, пятнистый герой под щитом');
  await page.evaluate(() => window.__g.runner.closeup('hero'));
  await shot(page, 'f3-spots.png', 'крупно: герой в пятнышках под щитом');
  await page.evaluate(() => window.__g.runner.closeup(null));
  // no hearts left: the round ends softly, with the usual result
  await page.evaluate(() => { const g = window.__g, r = g.runner; for (let i = 0; i < 140; i++) g.adv(.05); r.hearts = 1; window.__restFrom = window.__spoken.length; });
  const rest = await flyThing('pot');
  const restEnd = await page.evaluate(() => ({ phase: window.__g.runner.phase, why: window.__g.runner.arsenal().endWhy, rest: document.querySelector('#runEndRest').hidden ? null : document.querySelector('#runEndRest').textContent,
    total: document.querySelector('#runEndTxt').textContent, letters: window.__g.runner.letters, panel: !document.querySelector('#runEnd').hidden, all: document.querySelector('#runEnd').textContent }));
  check(!!rest && rest.after === 0 && restEnd.phase === 'end' && restEnd.why === 'rest' && restEnd.panel, 'F3: 0 сердечек — раунд закончился', JSON.stringify({ rest, restEnd }));
  check(restEnd.rest === 'Полетали! Отдохнём!' && restEnd.total === `Поймано букв: ${restEnd.letters}` && !/проигр/i.test(restEnd.all), 'F3: мягкий конец «Полетали! Отдохнём!», итог букв как обычно', JSON.stringify(restEnd));
  const sayEndF3 = n => cat.ru.C['end.' + (!n ? 'none' : n > 20 ? 'many' : n)];
  check(await heard([cat.ru.C.rest, sayEndF3(restEnd.letters)], await page.evaluate(() => window.__restFrom)), `F3: голос «${cat.ru.C.rest}» … «${sayEndF3(restEnd.letters)}»`,
    JSON.stringify(await spokenFrom(await page.evaluate(() => window.__restFrom))));
  await page.evaluate(k => { const r = window.__g.runner; r.cfg.maxRound = 60; r.cfg.arsenal.on = true; r.taskCfg.decoys = k; }, keepDecoysF3);
  await page.waitForTimeout(600);   // the result panel's CSS, for the shot
  await shot(page, 'f3-rest.png', 'мягкий конец раунда по сердечкам');
  await page.click('#runNext');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'F3: «Дальше» вернул на остров');
  }
  // V1: skyTale at «Красиво» (with bloom), every view: the lane ribbons stand out from the ground beside the track,
  // a star on its way from the chaser to the rider stays readable (its dark outline or its gold against what is
  // behind it), and seen from behind the broom keeps off the bottom edge. Contrast is the WCAG luminance ratio
  // read from the drawn frame.
  await page.click('#menuBtn'); await page.click('[data-gfx="1"]'); await page.click('#go');
  for (const view of ['behind', 'flee', 'charge']) {
    await page.evaluate(v => { window.__g.runView = v; window.__g.runTheme = 'skyTale'; window.__g.stations.enter('yaga', { item: null }); }, view);
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), `${view} [skyTale, «Красиво»]: полёт начался`);
    await waitDrawn(page, () => window.__g.runner.bloom.on, null, LOAD_MS);
    const k = await page.evaluate(() => { const r = window.__g.runner; window.__g.adv(1); const a = []; for (let i = 0; i < 5; i++) { if (i) window.__g.adv(.5); a.push(r.laneContrast()); } a.sort((x, y) => x.min - y.min); return { lanes: a[2], star: r.starContrast(8), box: r.riderBox(), bloom: r.bloom }; });
    check(k.lanes.min >= 1.35, `${view} [skyTale]: три ленты полос видны на фоне (контраст ≥ 1,35)`,
      `по полосам ${k.lanes.lanes.map(l => l.med).join(' / ')}, bloom ${k.bloom.on ? 'вкл' : 'выкл'}${k.bloom.hdr ? ' (HDR)' : ''}`);
    const path = k.star.samples.map(x => `${-x.s}м:${x.ratio}`).join(' ');
    if (view === 'flee') check(k.star.min >= 3, 'flee [skyTale]: звезда на пути от Бабы-Яги к герою контрастна (≥ 3)', path);
    else console.log(`  · ${view} [skyTale]: контраст звезды на пути ${path}`);
    if (view === 'behind') check(k.box.y0 > -.65, 'behind [skyTale]: метла не у нижнего края кадра', `низ героя на ${k.box.y0}`);
    await page.waitForTimeout(500);
    await shot(page, `runner-skyTale-${view}-nice.png`, `skyTale «Красиво»: ${view}`);
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), `${view} [skyTale, «Красиво»]: Esc вернул на остров`);
  }
  // V1: bloom (glow) in skyTale — on at «Красиво», off at «Быстро»; sky never uses it
  for (const [gfx, want] of [['1', true], ['0', false]]) {
    await page.click('#menuBtn'); await page.click(`[data-gfx="${gfx}"]`); await page.click('#go');
    await page.evaluate(() => { window.__g.runView = 'flee'; window.__g.runTheme = 'skyTale'; window.__g.stations.enter('yaga', { item: null }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), `bloom: полёт начался (графика ${gfx})`);
    const bl = await waitDrawn(page, w => { const b = window.__g.runner.bloom; return b.on === w && b.wanted === w; }, want, LOAD_MS);
    check(bl, want ? 'skyTale, «Красиво»: свечение (bloom) включено' : 'skyTale, «Быстро»: свечения нет',
      JSON.stringify(await page.evaluate(() => window.__g.runner.bloom)));
    if (want) { await page.waitForTimeout(600); await shot(page, 'runner-skyTale-bloom.png', 'skyTale с bloom'); }
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), `bloom: Esc вернул на остров (графика ${gfx})`);
  }
  await page.evaluate(() => { window.__g.runTheme = 'sky'; window.__g.stations.enter('yaga', { item: null }); });
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'sky: полёт начался');
  await page.evaluate(() => { window.__g.adv(.1); window.__g.render(); });
  check(await page.evaluate(() => !window.__g.runner.bloom.wanted && window.__g.runner.layers() === null), 'sky: без bloom и без слоёв, как в F1b');
  await page.keyboard.press('Escape');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'sky: Esc вернул на остров');
  await page.click('#menuBtn'); await page.click('[data-gfx="auto"]'); await page.click('#go');
  // «Найди букву» has no stations even with ?dev.
  await page.click('#menuBtn');
  await page.click('[data-mode="find"]');
  await page.click('#go');
  await adv(page, .3);
  must(await page.evaluate(() => window.__g.stations.list.every(s => !s.visible)), 'в «Найди букву» круга нет и с ?dev');
  await page.click('#menuBtn');
  await page.click('[data-mode="free"]');

  // ?view= picks the flight view over the saved one
  await audit(page, 'станции и ракурсы (?dev)');
  await page.goto(url + '&dev&view=charge');
  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'игра загрузилась с ?view=charge');
  // W1: ?view= (only with ?dev) wins over the window's choice
  await page.click('#go');
  await page.evaluate(() => window.__g.stations.enter('yaga', { item: null, view: 'flee' }));
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), '?view=charge: полёт начался');
  check(await page.evaluate(() => window.__g.runView === 'charge' && window.__g.runner.view === 'charge'), '?view=charge выбрал ракурс «Атакуем» вместо выбора в окошке');
  await page.keyboard.press('Escape');
  must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), '?view=charge: Esc вернул на остров');

  // V1: a picture listed in assets/runner/skyTale/layers.json replaces the painted layer (served here by a route)
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 64 } });
  await page.route('**/assets/runner/skyTale/layers.json*', r => r.fulfill({ contentType: 'application/json', body: '{"layers":["sky"]}' }));
  await page.route('**/assets/runner/skyTale/sky.png*', r => r.fulfill({ contentType: 'image/png', body: png }));
  await audit(page, 'ракурс charge (?dev)');
  await page.goto(url + '&dev&theme=skyTale');
  must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'игра загрузилась с ?theme=skyTale');
  check(await page.evaluate(() => window.__g.runTheme) === 'skyTale', '?theme=skyTale выбрал тему «Сказка»');
  await page.click('#go');
  await page.evaluate(() => window.__g.stations.enter('yaga', { item: null }));
  must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'skyTale: полёт начался');
  check(await waitFor(page, () => { const l = window.__g.runner.layers(); return l && l.sky === 'image' && l.ground === 'canvas'; }, null, LOAD_MS),
    'картинка из layers.json заменила слой sky, остальные нарисованы кодом', JSON.stringify(await page.evaluate(() => window.__g.runner.layers())));
  await page.unroute('**/assets/runner/skyTale/layers.json*'); await page.unroute('**/assets/runner/skyTale/sky.png*');
  await page.waitForTimeout(1400);
  await audit(page, 'тема skyTale (?dev)');
  // W1: the location engine (last on this page: its flights would shift the seeded sequences of the checks above). The hut's shop: a word is collected letter by letter in order, half a word is kept,
  // a whole word gives the item (progress, on the hero in flight and on the island car); old progress (v1) is migrated;
  // and a toy location added from data alone (another host and voice, another word, no arsenal, one view) works the same.
  {
    // autopilot: fly at the right letter of every task row until stop() holds or the round ends
    const fly = (stop, max = 1400) => page.evaluate(([src, max]) => {
      const g = window.__g, r = g.runner, f = (0, eval)('(' + src + ')'); let i = 0;
      while (r.phase === 'fly' && i < max && !f()) {
        const tk = r.task(), o = tk && r.objects.find(o => o.ok && o.s === tk.armedS);
        if (o && o.lane !== r.lane) r.move(Math.sign(o.lane - r.lane));
        g.adv(.05); i++;
      }
      return { t: +r.t.toFixed(2), phase: r.phase, done: f() };
    }, [stop.toString(), max]);
    const W = id => page.evaluate(id => window.__g.locations.info(id), id);
    // progress from before W1 (v1): letters, boxes, flights and a view chosen in the old menu
    await page.evaluate(() => {
      localStorage.setItem('bukvomobil-progress', JSON.stringify({ v: 1, ru: { 'М': { n: 4, f: 3, l: 1, s: 0, e: 1, c: { 'Н': 1 }, t: [2.5], h: 0, at: 1, b: 2, k: 1, by: {} } }, en: {}, u: { ru: 6 }, fl: { ru: 3 } }));
      const p = JSON.parse(localStorage.getItem('bukvomobil') || '{}'); p.runView = 'charge'; localStorage.setItem('bukvomobil', JSON.stringify(p));
    });
    await page.goto(url);
    must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'W1: игра загрузилась');
    await page.evaluate(() => window.__g.locations.ready);
    const mig = await page.evaluate(() => { const d = window.__g.progress.data; return { v: d.v, m: d.ru['М'], u: d.u, fl: d.fl, loc: d.loc }; });
    check(mig.v === 2 && mig.m.n === 4 && mig.m.b === 2 && mig.m.c['Н'] === 1 && mig.u.ru === 6 && mig.fl.ru === 3 && JSON.stringify(mig.loc) === '{"yaga":{"items":[],"part":{},"last":{"view":"charge"}}}',
      'W1: progress v1 → v2: буквы, коробки и полёты на месте; ракурс из старого меню стал последним выбором избушки', JSON.stringify(mig));
    await page.evaluate(() => window.__g.progress.reset());
    await page.click('[data-mode="free"]');
    await page.click('#go');
    // the window, by mouse: a tap on КОТ puts it into the goal (the host names it, the scroll shows its slots), the goal starts
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga'); });
    must(ok(await until(page, () => window.__g.locations.info('yaga').window.open, null, 1)), 'W1: окошко избушки открылось');
    await heard(['Что добудем, внучок?'], 0);
    const sp0 = (await spokenFrom(0)).length;
    await page.click('#locWin .bub[data-id="cat"]');
    const tc0 = await page.evaluate(() => ({ ...window.__g.locations.info('yaga'), goal: document.querySelector('#locWin .go .glbl').textContent,
      slots: [...document.querySelectorAll('#locWin .scroll b')].map(b => b.textContent || '_').join(''), saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga }));
    check(tc0.window.item === 'cat' && tc0.goal === 'КОТ' && tc0.slots === '___' && tc0.window.scroll === '___' && tc0.window.paused && tc0.saved.last.item === 'cat'
      && await heard(['Кот! Чёрный, красивый. Соберём его буквы?'], sp0),
      'W1v: щелчок по несобранному КОТ — кот в кнопке, Яга: «Кот! Чёрный, красивый. Соберём его буквы?», в свитке три пустых слота; выбор сохранён',
      JSON.stringify({ item: tc0.window.item, goal: tc0.goal, slots: tc0.slots, paused: tc0.window.paused, last: tc0.saved.last, spoken: await spokenFrom(sp0) }));
    check(tc0.stage.worn.length === 0 && tc0.worn.length === 0 && !tc0.window.items.find(x => x.id === 'cat').worn
      && await page.evaluate(() => window.__g.progress.wear('yaga', 'hat', true) === false && window.__g.progress.wornOf('yaga').length === 0),
      'W1v: несобранное надеть нельзя — на герое ничего, worn пуст', JSON.stringify({ stage: tc0.stage.worn, worn: tc0.worn }));
    await draw(page); await page.waitForTimeout(700);
    await shot(page, 'w1v-goal.png', 'окошко: КОТ в кнопке, свиток со слотами');
    await page.click('#locWin .go');
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'W1: КОТ, «Удираем» — полёт начался');
    const w1 = await W('yaga');
    const chipPic = await until(page, () => !document.querySelector('#runAsk').hidden, null, 12) !== null ? await page.evaluate(() => document.querySelector('#runAskP').textContent) : null;
    check(chipPic === '🐈‍⬛', 'W1: на плашке «Лови» — картинка предмета (кот), а не слова-якоря буквы', chipPic);
    check(w1.word && w1.word.letters === 'КОТ' && w1.word.caught === 0 && w1.word.slots === '___' && w1.progress.last.item === 'cat' && w1.progress.last.view === 'flee'
      && await page.evaluate(() => window.__g.runner.hearts === 3 && window.__g.runner.view === 'flee' && window.__g.runner.theme === 'skyTale' && !!window.__g.runner.chaser),
      'W1: слово КОТ — три пустых слота на экране; полёт избушки: «Удираем», «Сказка», Яга, арсенал (3 сердечка); выбор сохранён', JSON.stringify({ word: w1.word, last: w1.progress.last }));
    // two letters, then the flight is left: the letters caught stay
    await fly(() => window.__g.locations.info('yaga').word.caught >= 1);
    await adv(page, .4);
    await shot(page, 'w1-word.png', 'полёт со словом: КОТ, поймана К');
    await fly(() => window.__g.locations.info('yaga').word.caught >= 2);
    const w2 = await page.evaluate(() => ({ ...window.__g.locations.info('yaga'), log: window.__g.runner.task().log.filter(e => e.why !== 'hint').map(e => e.k) }));
    const kL = cat.ru.C['letter.К'], oL = cat.ru.C['letter.О'];
    check(w2.word.caught === 2 && w2.word.slots === 'КО_' && w2.log.slice(0, 2).join('') === 'КО' && w2.progress.part.cat.ru.n === 2 && w2.progress.part.cat.ru.w === 'КОТ'
      && await heard(['Собираем слово кот!', kL, 'Как в слове кот!', oL, 'Как в слове кот!'], 0),
      `W1: буквы слова по порядку: «Собираем слово кот!» … «${kL}» … «Как в слове кот!» … «${oL}» …; пойманные — в слотах и в progress`, JSON.stringify({ slots: w2.word.slots, log: w2.log.slice(0, 4), part: w2.progress.part, spoken: (await spokenFrom(0)).slice(0, 8) }));
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'W1: Esc посреди слова — назад на остров');
    const kept = await page.evaluate(() => ({ ...JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga, slotsHidden: !!document.querySelector('#runWord') && document.querySelector('#runWord').hidden }));
    check(kept.part.cat.ru.n === 2 && !kept.items.length && kept.slotsHidden,
      'W1: не успел — пойманные буквы сохранены (2 из 3), предмета ещё нет', JSON.stringify(kept));
    // back again: КОТ is still in the goal (the last choice), the scroll shows К О _; Space with a bubble lit starts the
    // goal once, the lit bubble is not tapped; the word goes on from Т
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga'); });
    must(ok(await until(page, () => window.__g.locations.info('yaga').window.open, null, 1)), 'W1: окошко снова открылось');
    const back2 = await page.evaluate(() => ({ ...window.__g.locations.info('yaga').window, slots: [...document.querySelectorAll('#locWin .scroll b')].map(b => b.textContent || '_').join(''),
      got: document.querySelectorAll('#locWin .scroll b.got').length }));
    check(back2.item === 'cat' && back2.scroll === 'КО_' && back2.slots === 'КО_' && back2.got === 2, 'W1v: начатое слово — КОТ в кнопке, в свитке пойманные К и О на местах', JSON.stringify(back2));
    await draw(page); await page.waitForTimeout(300);
    await shot(page, 'w1v-word.png', 'окошко: начатое слово КОТ, в свитке К О _');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowRight');   // ШЛЯПА lit
    const litS = await page.evaluate(() => window.__g.locations.info('yaga').window.focus.k);
    const starts = await page.evaluate(() => { const r = window.__g.RUNNER, f = r.start; window.__starts = 0; r.start = (...a) => { window.__starts++; return f.apply(r, a); }; return typeof f; });
    await page.keyboard.press('Space');
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'W1v: пробел — полёт начался');
    const sp1 = await page.evaluate(() => ({ n: window.__starts, word: window.__g.locations.info('yaga').word.letters, last: window.__g.progress.loc('yaga').last, worn: window.__g.progress.wornOf('yaga'), open: window.__g.locations.info('yaga').window.open }));
    check(litS === 'hat' && starts === 'function' && sp1.n === 1 && sp1.word === 'КОТ' && sp1.last.item === 'cat' && sp1.worn.length === 0 && !sp1.open,
      'W1v: пробел при фокусе на ШЛЯПЕ — один старт, в кнопке остался КОТ, worn не изменился', JSON.stringify({ litS, ...sp1 }));
    const lit = sp1.word;
    const res = await fly(() => window.__g.locations.info('yaga').word.done);
    await adv(page, .5);
    const w3 = await page.evaluate(() => ({ ...window.__g.locations.info('yaga'), first: window.__g.runner.task().log[0].k, hero: window.__g.runner.hero.worn, saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga }));
    check(lit === 'КОТ' && w3.first === 'Т' && res.done && w3.word.slots === 'КОТ' && w3.word.party && w3.saved.items.join() === 'cat' && !w3.saved.part.cat,
      'W1: окошко помнит КОТ; слово продолжилось с Т; собрано — праздник, КОТ в progress', JSON.stringify({ lit, first: w3.first, word: w3.word, saved: w3.saved }));
    check(w3.hero.includes('yaga/cat') && await heard(['Собрали слово кот!', 'Забирай, внучок!'], 0), 'W1: кот сразу на герое; «Собрали слово кот!» … Баба-Яга: «Забирай, внучок!»',
      JSON.stringify({ hero: w3.hero, spoken: await spokenFrom(0) }));
    await adv(page, 2);   // the party fades (F4a: the flight ends wordEnd = 3 s after the word)
    await page.evaluate(() => window.__g.runner.closeup('hero'));
    await shot(page, 'w1-hero-items.png', 'герой с котом за плечом');
    await page.evaluate(() => window.__g.runner.closeup(null));
    // F4a: a complete word ends the flight once the party is over (wordEnd s): the usual result, the word's letters counted
    const wEnd = await until(page, () => window.__g.runner.phase === 'end', null, 6);
    const we = await page.evaluate(() => ({ why: window.__g.runner.endWhy, txt: document.querySelector('#runEndTxt').textContent, shown: !document.querySelector('#runEnd').hidden,
      saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga.items }));
    check(ok(wEnd) && we.why === 'word' && we.shown && /^Поймано букв: \d+$/.test(we.txt) && we.saved.join() === 'cat' && ok(await until(page, () => { const s = window.__spoken, i = s.lastIndexOf('Забирай, внучок!'); return i >= 0 && s.slice(i).some(t => t.startsWith('Молодец!')); }, null, 10)),
      'F4a: слово собрано — полёт кончился (праздник, «Забирай, внучок!», обычный итог), кот в progress', JSON.stringify({ wEnd, ...we }));
    await adv(page, .1);
    await page.keyboard.press('Enter');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'W1: «Дальше» — на остров');
    const carW = await W('yaga');
    await page.evaluate(() => { const g = window.__g, s = g.stations.list[0]; Object.assign(g.car, { x: s.x + 16, z: s.z + 16, h: .7, v: 0 }); g.snap(); g.adv(1); });
    check(carW.car.car.join() === 'yaga/cat' && carW.car.carRoof > 1, 'W1: на острове кот едет на крыше машины', JSON.stringify(carW.car));
    await shot(page, 'w1-car.png', 'машина с котом на крыше');
    // W1v: the window shows КОТ won: solid, a tick, «твоё», worn; the goal is empty (a won item is not a goal)
    const openY = async label => { await page.evaluate(() => window.__g.stations.enter('yaga')); must(ok(await until(page, () => window.__g.locations.info('yaga').window.open, null, 1)), label); };
    const escY = async label => { await page.keyboard.press('Escape'); must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), label); };
    const bubOf = id => page.evaluate(id => { const b = document.querySelector(`#locWin .bub[data-id="${id}"]`), cs = getComputedStyle(b.querySelector('.orb')), I = window.__g.locations.info('yaga');
      return { won: b.classList.contains('won'), worn: b.classList.contains('worn'), solid: cs.borderStyle === 'solid', tick: getComputedStyle(b.querySelector('.tick')).display !== 'none',
        mine: getComputedStyle(b.querySelector('.mine')).display !== 'none' && b.querySelector('.mine').textContent, item: I.window.item, stage: I.stage.worn, wornP: I.worn,
        saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc.yaga.worn, car: I.car.car }; }, id);
    await openY('W1: окошко с выигранным котом');
    const won = await bubOf('cat');
    check(won.won && won.worn && won.solid && won.tick && won.mine === 'твоё' && won.item === null && won.stage.join() === 'yaga/cat',
      'W1v: собранный КОТ — пузырь плотный, галочка, «твоё», кот на 3D-герое; кнопка пустая', JSON.stringify(won));
    // a tap on a won thing takes it off and puts it on; kept in progress; everything off stays off after close and open
    await page.click('#locWin .bub[data-id="cat"]');
    const off = await bubOf('cat');
    await escY('W1v: Esc — на остров');
    await openY('W1v: окошко снова');
    const off2 = await bubOf('cat');
    check(!off.worn && off.won && off.stage.length === 0 && JSON.stringify(off.saved) === '[]' && off.car.length === 0 && !off2.worn && off2.stage.length === 0 && JSON.stringify(off2.saved) === '[]'
      && await page.evaluate(() => window.__g.locations.info('yaga').window.item === null),
      'W1v: щелчок по собранному КОТ снимает его (герой, машина, worn: []); закрыли и открыли — всё ещё снят', JSON.stringify({ off, off2 }));
    await page.click('#locWin .bub[data-id="cat"]');
    const onA = await bubOf('cat');
    check(onA.worn && onA.stage.join() === 'yaga/cat' && onA.saved.join() === 'cat' && onA.car.join() === 'yaga/cat', 'W1v: ещё щелчок — КОТ снова надет и сохранён', JSON.stringify(onA));
    // W1v: any tap on the window (the hero, the sky) and any key start the countdown again, choosing and starting nothing
    const W8 = () => page.evaluate(() => { const I = window.__g.locations.info('yaga'); return { left: I.window.left, open: I.window.open, item: I.window.item, view: I.window.view, focus: I.window.focus.k,
      worn: I.worn.join(), flight: window.__g.runner.active }; });
    const quiet8 = ok(await until(page, () => !window.__g.voiceQ.busy(), null, 12));
    await adv(page, 2); const r0 = await W8();
    const heroAt = await page.evaluate(() => { const r = document.querySelector('#locWin .stage').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * .45 }; });
    const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e && (e.closest('[data-act]') ? 'button' : e.closest('.stage') ? 'stage' : e.id || e.className); }, [heroAt.x, heroAt.y]);
    await page.mouse.click(heroAt.x, heroAt.y); const r1 = await W8();
    await adv(page, 2); const r2a = await W8();
    await page.mouse.click(1240, 330); const r2 = await W8();
    await adv(page, 2); const r3a = await W8();
    await page.keyboard.press('KeyQ'); const r3 = await W8();
    const same = r => r.open && !r.flight && r.item === r0.item && r.view === r0.view && r.focus === r0.focus && r.worn === r0.worn;
    check(quiet8 && Math.abs(r0.left - 6) <= STEP + 1e-6 && r1.left === 8 && r2a.left < 8 && r2.left === 8 && r3a.left < 8 && r3.left === 8 && [r1, r2, r3].every(same),
      'W1v: тап по герою, тап по небу и посторонняя клавиша (Q) возвращают отсчёт к 8 с, ничего не выбирая и не стартуя', JSON.stringify({ hit, r0, r1, r2a, r2, r3a, r3 }));
    // the ×: an empty goal is kept like an item
    await page.click('#locWin .bub[data-id="hat"]');
    const xBox = await page.evaluate(() => { const r = document.querySelector('#locWin .clr').getBoundingClientRect(), g = document.querySelector('#locWin .go').getBoundingClientRect();
      const gap = Math.hypot(r.left + r.width / 2 - (g.left + g.width / 2), r.top + r.height / 2 - (g.top + g.height / 2)) - g.width / 2 - r.width / 2; return { w: r.width, h: r.height, gap: +gap.toFixed(1) }; });
    await page.click('#locWin .clr');
    const cleared = await page.evaluate(() => ({ ...window.__g.locations.info('yaga').window, goal: document.querySelector('#locWin .go .glbl').textContent, x: !document.querySelector('#locWin .clr').hidden }));
    await escY('W1v: Esc — на остров');
    await openY('W1v: окошко после ×');
    const cl2 = await page.evaluate(() => ({ item: window.__g.locations.info('yaga').window.item, goal: document.querySelector('#locWin .go .glbl').textContent, last: window.__g.progress.loc('yaga').last }));
    check(xBox.w >= 48 && xBox.h >= 48 && xBox.gap >= 8 && cleared.item === null && cleared.goal === 'Свободный полёт' && !cleared.x && cl2.item === null && cl2.goal === 'Свободный полёт' && cl2.last.item === null,
      'W1v: × (≥ 48 px, в стороне от кнопки) вернул «Свободный полёт»; закрыли и открыли — кнопка пустая', JSON.stringify({ xBox, cleared: { item: cleared.item, goal: cleared.goal, x: cleared.x }, cl2 }));
    await escY('W1: Esc в окошке — назад на остров');
    // W1v: an old record without worn: everything won is worn; a new win writes the old ones down first and adds itself
    const mw = await page.evaluate(() => {
      const P = window.__g.progress; P.data.loc.old = { items: ['a', 'b'], part: {}, last: {} };
      const before = P.wornOf('old'); P.own('old', 'c'); const after = P.wornOf('old'), rec = P.data.loc.old.worn.slice();
      delete P.data.loc.old; P.save(); return { before, after, rec };
    });
    check(mw.before.join() === 'a,b' && mw.after.join() === 'a,b,c' && mw.rec.join() === 'a,b,c', 'W1v: старое сохранение без worn + новый выигрыш — надето всё старое и новое', JSON.stringify(mw));

    // a second location from data alone: another host (its own voice), word, no arsenal, one view, its own thing to wear
    const TOY = {
      id: 'toy', host: { name: { ru: 'Гном', en: 'Gnome' }, speaker: 'gnome', voice: { name: 'Puck', style: 'A cheerful little gnome.' }, lines: { hello: 'toy.hello', give: 'toy.give' } },
      station: { pad: 'mill', at: [0, 16], icon: '🍄', label: 'st_yaga', call: 'toy.call' },
      flight: { ride: 'broom', theme: 'sky', chaser: null, arsenal: null, views: ['behind'], view: 'behind' },
      shop: [{ id: 'cap', word: { ru: 'ДОМ', en: 'HOME' }, pic: '🧢', wear: 'cap', gives: 'look' }],
    };
    const TOY_TEXT = { ru: { 'toy.hello': 'Привет, я гном!', 'toy.give': 'Держи колпак!', 'toy.call': 'Заходи к гному!', 'collect.toy.cap': 'Собираем слово дом!', 'inword.toy.cap': 'Как в слове дом!', 'done.toy.cap': 'Собрали слово дом!', 'item.toy.cap': 'Колпак! Для красоты.' },
      en: { 'toy.hello': "Hi, I'm a gnome!", 'toy.give': 'Here is your cap!', 'toy.call': 'Come see the gnome!', 'collect.toy.cap': "Let's spell home!", 'inword.toy.cap': 'Like in home!', 'done.toy.cap': 'We spelled home!', 'item.toy.cap': 'A cap! Just for looks.' } };
    for (const lg in TOY_TEXT) Object.values(TOY_TEXT[lg]).forEach(t => TEST_TEXTS.add(t));
    await page.evaluate(([L, texts]) => {
      const g = window.__g;
      // its models: a green cone cap; no chaser
      const models = { chasers: {}, wear: { cap: { slot: 'head', make: T => { const m = new T.Mesh(new T.ConeGeometry(.45, .7, 10), new T.MeshBasicMaterial({ color: 0x22aa44 })); m.position.y = .3; return m; } } } };
      g.locations.register(L, models, texts);
    }, [TOY, TOY_TEXT]);
    await page.evaluate(() => window.__g.locations.ready);
    must(ok(await until(page, () => window.__g.stations.list.some(s => s.id === 'toy' && s.visible), null, 1)), 'W1: игрушечная локация — круг на острове у мельницы');
    await page.evaluate(() => { window.__spoken.length = 0; const g = window.__g, s = g.stations.list.find(s => s.id === 'toy'); Object.assign(g.car, { x: s.x, z: s.z, v: 0 }); g.snap(); });
    must(ok(await until(page, () => window.__g.locations.info('toy').window.open, null, 4)), 'W1: игрушечная локация — 2 с в круге открывают её окошко');
    const tw = await page.evaluate(() => ({ labels: [...document.querySelectorAll('#locWin .bub .lbl')].map(e => e.textContent), views: document.querySelectorAll('#locWin .vw').length,
      info: window.__g.locations.info('toy').window, stage: window.__g.locations.info('toy').stage }));
    check(JSON.stringify(tw.labels) === '["ДОМ"]' && tw.views === 0 && tw.info.views.join() === 'behind' && !tw.stage.host && await heard(['Привет, я гном!'], 0),
      'W1v: игрушечная — своё окошко (ДОМ), один ракурс — значков ракурса нет, хозяина-модели нет; свой хозяин голосом', JSON.stringify({ tw, spoken: await spokenFrom(0) }));
    await page.click('#locWin .bub[data-id="cap"]');
    check(await heard(['Колпак! Для красоты.'], 0), 'W1v: игрушечная — щелчок по ДОМ: гном говорит свою фразу предмета (item.toy.cap)', JSON.stringify(await spokenFrom(0)));
    await draw(page); await page.waitForTimeout(700);
    await shot(page, 'w1v-gnome.png', 'окошко гнома: один ракурс, без значков');
    await page.keyboard.press('Space');
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'W1: игрушечная — пробел, сразу полёт');
    const tf = await page.evaluate(() => { const r = window.__g.runner; return { view: r.view, theme: r.theme, hearts: r.hearts, heartsShown: !document.querySelector('#runHearts').hidden, chaser: !!r.chaser, word: window.__g.locations.info('toy').word }; });
    check(tf.view === 'behind' && tf.theme === 'sky' && tf.hearts === null && !tf.heartsShown && tf.word.letters === 'ДОМ',
      'W1: игрушечная — ракурс «Сзади», тема «Небо», без арсенала (сердечек нет), слово ДОМ', JSON.stringify(tf));
    // its things never come: a whole round, no pot or apple
    await fly(() => window.__g.locations.info('toy').word.done);
    const td = await page.evaluate(() => ({ ...window.__g.locations.info('toy'), hero: window.__g.runner.hero.worn, things: window.__g.runner.objects.filter(o => ['pot', 'shroom', 'apple', 'feather'].includes(o.kind)).length,
      saved: JSON.parse(localStorage.getItem('bukvomobil-progress')).loc }));
    check(td.word.done && td.saved.toy.items.join() === 'cap' && td.saved.yaga.items.join() === 'cat' && td.hero.includes('toy/cap') && td.hero.includes('yaga/cat') && !td.things
      && await heard(['Собираем слово дом!', 'Как в слове дом!', 'Собрали слово дом!', 'Держи колпак!'], 0),
      'W1: игрушечная — слово ДОМ собрано, колпак в progress (отдельно от избушки) и на герое вместе с котом; помех нет', JSON.stringify({ word: td.word, saved: td.saved, hero: td.hero, things: td.things }));
    // F4a: without an arsenal the word ends the flight too (no hearts to lose)
    const tEnd = await until(page, () => window.__g.runner.phase === 'end', null, 6);
    check(ok(tEnd) && await page.evaluate(() => window.__g.runner.endWhy === 'word'), 'F4a: игрушечная без арсенала — слово собрано, полёт кончился', JSON.stringify({ tEnd }));
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'W1: игрушечная — Esc, назад на остров');
    // F4a: «Просто полетать» without an arsenal: no hearts, so only the soft ceiling ends it; the host has no line of its own
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('toy', { item: null }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'F4a: игрушечная, просто полетать — полёт начался');
    const tc = await page.evaluate(() => { const g = window.__g, r = g.runner, at60 = []; for (let i = 0; i < 5200 && r.phase === 'fly'; i++) { g.adv(.05); if (Math.abs(r.t - 60.05) < 1e-6) at60.push(r.phase); }
      return { t: +r.t.toFixed(2), why: r.endWhy, at60: at60[0], max: r.cfg.maxRound }; });
    check(tc.at60 === 'fly' && tc.t === tc.max && tc.max === 240 && tc.why === 'tired' && await heard(['Полетали! Отдохнём!'], 0),
      'F4a: игрушечная, просто полетать — на 60 с полёт идёт, кончается только потолком 240 с; своей реплики нет — «Полетали! Отдохнём!»', JSON.stringify(tc));
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'F4a: игрушечная — назад на остров');
    // its host's voice comes from its data (tools/tts.mjs): voice, style and speaker are in the recording's hash
    const toySp = speakersOf([TOY]).get('toy.hello'), yagaSp = SPEAKERS.get('hut.hello');
    check(toySp && toySp.voice === 'Puck' && toySp.speaker === 'gnome' && yagaSp && yagaSp.voice && yagaSp.speaker === 'yaga' && !SPEAKERS.has('task')
      && hashOf('ru', 'Привет, я гном!', toySp) !== hashOf('ru', 'Привет, я гном!') && hashOf('ru', 'Привет, я гном!', toySp) !== hashOf('ru', 'Привет, я гном!', { ...toySp, speaker: 'yaga' }),
      'W1: tools/tts.mjs берёт голос хозяина из данных локации (гном — Puck, Баба-Яга — из yaga.js), говорящий входит в хеш; буквы и задания — Lumi', JSON.stringify({ toySp, yagaSp }));
  }
  await audit(page, 'W1: локации');
  // L1: the hint fades. The task chip shows the letter (show), '?' until the hint time (late) or an ear (hide), from the
  // letter's box and streak; a mistake or a missed row shows it again; a new letter is always shown; the voice is the same.
  {
    await page.goto(url);
    must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'L1: игра загрузилась');
    await page.evaluate(() => window.__g.locations.ready);
    await page.evaluate(() => window.__g.progress.reset());
    // the level from the box and the streak (LEARN_CFG.ask)
    const lv = await page.evaluate(() => {
      const L = window.__g.learn, k = L.open[0];
      return [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [2, 2], [2, 5]].map(([b, s]) => { L.setBox(k, b, s); return `${b}/${s}:${L.levelOf(k)}`; }).join(' ');
    });
    check(lv === '0/0:show 0/1:show 1/0:show 1/1:late 2/0:late 2/1:late 2/2:hide 2/5:hide', 'L1: уровень по прогрессу — новая и «учится» без серии: показ; «учится» с серией и «знает»: позже; «знает» и 2 быстрых подряд: скрыта', lv);
    const all = (b, s) => page.evaluate(([b, s]) => { const L = window.__g.learn; for (const k of L.open) L.setBox(k, b, s); }, [b, s]);
    // waits for the next fresh showing (a new task, not a repeat): its time, letter and chip
    const nextShowing = (sec = 30) => until(page, () => {
      const t = window.__g.runner.task(), e = t && t.log.filter(e => e.why !== 'hint').slice(-1)[0];
      return !!(t && t.armedS !== null && e && (e.why === 'first' || e.why === 'right') && Math.abs(e.t - window.__g.runner.t) < 1e-6);
    }, null, sec);
    // the screen follows a frame later: one step after a showing
    const chip = () => page.evaluate(() => { const t = window.__g.runner.task(), e = document.querySelector('#runAskL');
      return { k: t.target, level: t.level, shown: t.shown, txt: e.textContent, ask: e.classList.contains('ask'), pic: document.querySelector('#runAskP').textContent, hints: t.hints, t: +window.__g.runner.t.toFixed(2) }; });
    // catch the armed row's right letter (or, with wrong: true, ram another one)
    const flyTo = (wrong) => page.evaluate(wrong => {
      const g = window.__g, r = g.runner;
      for (let i = 0; i < 400; i++) {
        const tk = r.task(), o = r.objects.find(o => o.ok && o.s === tk.armedS), x = wrong ? r.objects.find(x => x.s === tk.armedS && x.kind === 'letter' && !x.ok) : o;
        if (!x) { g.adv(.05); continue; }
        if (x.lane !== r.lane) r.move(Math.sign(x.lane - r.lane));
        const before = tk.right + tk.wrong; g.adv(.05);
        if (r.task().right + r.task().wrong > before) return true;
      }
      return false;
    }, wrong);
    await page.click('[data-mode="free"]');
    await page.click('#go');

    // late: every open letter is «learning» with one fast find
    await all(1, 1);
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga', { item: null }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'L1: полёт начался');
    must(ok(await nextShowing()), 'L1: первое задание показано');
    await adv(page, STEP);
    const c0 = await chip(), d0 = await entryOf(c0.k);
    await shot(page, 'l1-late.png', 'плашка «Лови ?» (позже)');
    check(c0.level === 'late' && !c0.shown && c0.txt === '?' && c0.ask && c0.pic === d0[3], 'L1: позже — на плашке «Лови ?» и картинка слова-якоря, буквы нет', JSON.stringify(c0));
    // counted in steps from the showing (one step is already behind)
    const tL = await page.evaluate(() => { const g = window.__g; for (let k = 2; k <= 60; k++) { g.adv(.05); if (g.runner.task().shown) return +(k * .05).toFixed(2); } return null; });
    await adv(page, STEP);
    const c1 = await chip();
    check(ok(tL) && tL >= 1.5 && tL <= 1.5 + STEP + 1e-6 && c1.txt === c0.k && !c1.ask && c1.hints === c0.hints + 1,
      'L1: позже — герой не двинулся 1,5 с: буква появилась (1,5 с ± шаг), это одна подсказка', JSON.stringify({ tL, c1 }));
    check(await heard([sayL(d0), sayLike(d0)], 0), `L1: голос задания тот же: «${sayL(d0)}» … «${sayLike(d0)}»`, JSON.stringify(await spokenFrom(0)));
    await shot(page, 'l1-show.png', 'плашка «Лови» с буквой');
    must(await flyTo(false), 'L1: верная буква поймана');
    // the next late task: the child moves at once — the letter does not come
    must(ok(await nextShowing()), 'L1: следующее задание показано');
    await adv(page, STEP);
    const m0 = await chip();
    if (m0.level === 'late') {
      await page.evaluate(() => { const r = window.__g.runner; r.move(r.lane < 1 ? 1 : -1); });
      await adv(page, 2);
      const m1 = await chip();
      check(!m1.shown && m1.txt === '?', 'L1: позже — ребёнок двинулся сам: буква так и не появилась', JSON.stringify({ m0, m1 }));
    } else check(false, 'L1: позже — ребёнок двинулся сам: буква так и не появилась', `уровень ${m0.level}`);
    // a wrong letter on it: the letter is on the chip again, and the next tasks of it show it (LEARN_CFG.ask.again)
    must(await flyTo(true), 'L1: неверная буква');
    must(ok(await until(page, () => window.__g.runner.task().armedS !== null, null, 8)), 'L1: после ошибки буквы снова показаны');
    await adv(page, STEP);
    const w1 = await page.evaluate(k => ({ ...(({ level, shown }) => ({ level, shown }))(window.__g.runner.task()), txt: document.querySelector('#runAskL').textContent,
      sh: window.__g.progress.data.ru[k].sh, b: window.__g.progress.data.ru[k].b, lv: window.__g.learn.levelOf(k) }), m0.k);
    check(w1.level === 'show' && w1.shown && w1.txt === m0.k && w1.sh === 2 && w1.b === 1 && w1.lv === 'show',
      'L1: ошибка при «позже» — буква снова на плашке, следующие 2 задания с ней тоже «показ» (коробка как обычно)', JSON.stringify(w1));
    const take = await page.evaluate(k => { const L = window.__g.learn, R = () => window.__g.progress.data.ru[k];
      const a = [L.level(k, true), R().sh, L.level(k, true), R().sh]; R().k = 1; a.push(L.level(k, true)); return a.join(' '); }, m0.k);
    check(take === 'show 1 show 0 late', 'L1: «показ» после ошибки — ровно на 2 задания этой буквы, дальше уровень снова по коробке и серии', take);
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'L1: Esc — на остров');

    // hide: every open letter is known with a streak; a new letter opens and is asked first — shown. Then no more letters
    // open for this test (unlockBelow), so the next tasks are known ones
    await all(2, 2);
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga', { item: null }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'L1: полёт (скрыта) начался');
    must(ok(await nextShowing()), 'L1: новая буква показана');
    await adv(page, STEP);
    const n0 = await chip(), nl = await page.evaluate(() => window.__g.runner.task().log[0]);
    check(n0.level === 'show' && n0.shown && n0.txt === n0.k && !(await page.evaluate(k => window.__g.learn.open.slice(0, 6).includes(k), n0.k)),
      `L1: новая буква (${n0.k}) — всегда «показ»`, JSON.stringify({ n0, nl }));
    const UB = await page.evaluate(() => { const L = window.__g.learn, u = L.cfg.unlockBelow; L.cfg.unlockBelow = -1; return u; });
    must(await flyTo(false), 'L1: новая буква поймана');
    await page.evaluate(k => window.__g.learn.setBox(k, 2, 2), n0.k);
    must(ok(await nextShowing()), 'L1: задание «скрыта» показано');
    await adv(page, STEP);
    const h0 = await chip(), dh = await entryOf(h0.k), at = await page.evaluate(() => window.__spoken.length);
    await adv(page, .3);
    await shot(page, 'l1-hide.png', 'плашка «Лови 👂» (скрыта)');
    await adv(page, 2);
    const h1 = await chip();
    check(h0.level === 'hide' && h0.txt === '👂' && h0.pic === dh[3] && !h1.shown && h1.txt === '👂',
      'L1: скрыта — на плашке «Лови 👂» и картинка слова-якоря, буквы нет и через 2 с без движения', JSON.stringify({ h0, h1 }));
    check(await heard([sayL(dh), sayLike(dh)], 0), `L1: скрыта — голос задания тот же: «${sayL(dh)}» … «${sayLike(dh)}»`, JSON.stringify(await spokenFrom(0)));
    // the row goes by: missed — shown again
    // the child does not move: the row goes by (missed), or a decoy in the rider's lane is hit (wrong)
    must(ok(await until(page, () => window.__g.runner.task().missed + window.__g.runner.task().wrong > 0, null, 8)), 'L1: ряд прошёл без верной буквы');
    must(ok(await until(page, () => window.__g.runner.task().armedS !== null, null, 8)), 'L1: буквы показаны снова');
    await adv(page, STEP);
    const p1 = await page.evaluate(k => ({ ...(({ level, shown, missed }) => ({ level, shown, missed }))(window.__g.runner.task()), txt: document.querySelector('#runAskL').textContent, sh: window.__g.progress.data.ru[k].sh, b: window.__g.progress.data.ru[k].b }), h0.k);
    check(p1.level === 'show' && p1.shown && p1.txt === h0.k && p1.sh === 2 && p1.b === (p1.missed ? 2 : 1),
      `L1: ${p1.missed ? 'пропуск' : 'ошибка'} при «скрыта» — буква снова на плашке, 2 задания «показ»; коробка как обычно (пропуск её не трогает, ошибка — в «учится»)`, JSON.stringify(p1));
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'L1: Esc — на остров (скрыта)');

    // a word (W1): the same rule for its letters; the item's picture and the slots stay
    await page.evaluate(() => { const L = window.__g.learn; for (const k of 'КОТ') L.setBox(k, 2, 2); window.__g.stations.enter('yaga', { item: 'cat' }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'L1: полёт со словом начался');
    must(ok(await nextShowing()), 'L1: буква слова показана');
    await adv(page, STEP);
    const wd = { ...await chip(), slots: await page.evaluate(() => window.__g.locations.info('yaga').word.slots) };
    check(wd.k === 'К' && wd.level === 'hide' && wd.txt === '👂' && wd.pic === '🐈‍⬛' && wd.slots === '___', 'L1: слово — буква подчиняется тем же правилам (👂), картинка предмета и слоты на месте', JSON.stringify(wd));
    await page.keyboard.press('Escape');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'L1: Esc — на остров (слово)');

    // the P table shows each letter's level
    await page.keyboard.press('KeyP');
    const tbl = await page.evaluate(() => { const b = document.querySelector('#progressDbg'); return { head: [...b.querySelectorAll('th')].map(x => x.textContent), rows: [...b.querySelectorAll('tr')].slice(1).map(r => [r.cells[0].textContent, r.cells[2].textContent]) }; });
    await page.keyboard.press('KeyP');
    const cell = k => (tbl.rows.find(r => r[0] === k) || [])[1] || '';
    check(tbl.head.includes('подсказка') && cell('К') === 'скрыта' && cell(h0.k) === 'показ · ещё 2',
      'L1: таблица P — колонка «подсказка» у каждой буквы (скрыта; «показ · ещё 2» после ошибки или пропуска)', JSON.stringify(tbl.rows));

    // the island, «Найди букву»: late — '?' until the hint (the compass after 25 s); hide — an ear, the button brings the letter
    await page.evaluate(() => window.__g.progress.reset());
    await page.click('#menuBtn'); await page.click('[data-mode="find"]');
    await all(1, 1);
    await page.click('#go');
    must(ok(await until(page, () => !!window.__g.target, null, 3)), 'L1: остров — загадана буква');
    const iL = await page.evaluate(() => ({ k: window.__g.target[0], txt: document.querySelector('#tgtL').textContent, lv: document.querySelector('#targetBox').dataset.level }));
    const tI = await until(page, () => document.querySelector('#tgtL').textContent !== '?', null, 30);
    check(iL.txt === '?' && iL.lv === 'late' && ok(tI) && tI > 25 - STEP && tI < 25 + 2 * STEP + 1e-6 && await page.evaluate(k => document.querySelector('#tgtL').textContent === k, iL.k),
      'L1: остров, позже — «Найди ?», буква приходит с компасом через 25 с', JSON.stringify({ iL, tI }));
    await all(2, 2);
    const iH = await page.evaluate(ub => { const g = window.__g, L = g.learn; L.cfg.unlockBelow = ub; g.nextTarget(); const a = { k: g.target[0], txt: document.querySelector('#tgtL').textContent };   // a new letter opens first: shown
      L.cfg.unlockBelow = -1; L.setBox(a.k, 2, 2); g.nextTarget(); L.cfg.unlockBelow = ub; return [a, { k: g.target[0], txt: document.querySelector('#tgtL').textContent, lv: document.querySelector('#targetBox').dataset.level }]; }, UB);
    await adv(page, 26);
    const iH25 = await page.evaluate(() => document.querySelector('#tgtL').textContent);
    await shot(page, 'l1-island-hide.png', 'остров: «Найди 👂» (скрыта)');
    await page.click('#hintBtn'); await adv(page, .1);
    const iHb = await page.evaluate(() => ({ txt: document.querySelector('#tgtL').textContent, compass: document.querySelector('#compass').classList.contains('on') }));
    check(iH[0].txt === iH[0].k && iH[1].txt === '👂' && iH[1].lv === 'hide' && iH25 === '👂' && iHb.txt === iH[1].k && iHb.compass,
      'L1: остров — новая буква с буквой; скрыта — «Найди 👂», и через 25 с тоже; кнопка «Подсказка» даёт букву и компас', JSON.stringify({ iH, iH25, iHb }));
    await shot(page, 'l1-island.png', 'остров: «Найди» после подсказки');
    await page.click('#menuBtn'); await page.click('[data-mode="free"]'); await page.click('#go');

    // a word's part keeps the word: a renamed word (or an old bare count) starts again, the same word goes on
    const caughtAfter = async p => {
      await page.evaluate(p => { const d = JSON.parse(localStorage.getItem('bukvomobil-progress') || '{"v":2}'); d.loc = { yaga: { items: [], part: { cat: { ru: p } }, last: {} } }; localStorage.setItem('bukvomobil-progress', JSON.stringify(d)); }, p);
      await page.goto(url);
      await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS);
      await page.evaluate(() => window.__g.locations.ready);
      await page.click('[data-mode="free"]'); await page.click('#go');
      await page.evaluate(() => window.__g.stations.enter('yaga', { item: 'cat' }));
      await until(page, () => window.__g.runner.active, null, 1);
      const r = await page.evaluate(() => ({ caught: window.__g.locations.info('yaga').word.caught, part: window.__g.progress.loc('yaga').part }));
      await page.keyboard.press('Escape'); await until(page, () => window.__g.stations.info().phase === 'idle', null, 3);
      return r;
    };
    const pOld = await caughtAfter(2), pRen = await caughtAfter({ w: 'КИТ', n: 2 }), pSame = await caughtAfter({ w: 'КОТ', n: 2 });
    check(pOld.caught === 0 && !pOld.part.cat && pRen.caught === 0 && !pRen.part.cat && pSame.caught === 2 && pSame.part.cat.ru.w === 'КОТ',
      'L1: начатое слово хранит само слово — другое слово (переименовали) и старая запись числом начинаются заново, то же слово продолжается', JSON.stringify({ pOld, pRen, pSame }));
  }
  await audit(page, 'L1: подсказка уходит');
  // F4a: the flight to the end. No 60 s timer: a free flight ends with no hearts or at the soft ceiling (maxRound, the host
  // is tired); a word ends with the word or no hearts (the caught letters stay); the longer the flight, the more hazards.
  {
    await page.goto(url);
    must(await waitFor(page, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'F4a: игра загрузилась');
    await page.evaluate(() => window.__g.locations.ready);
    await page.evaluate(() => window.__g.progress.reset());
    await page.click('[data-mode="free"]'); await page.click('#go');
    // a free flight at the hut on autopilot (it catches the letters, so it never loses a heart): no end at 60 s, the ceiling
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga', { item: null }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'F4a: полёт у избушки начался');
    check(await page.evaluate(() => !document.querySelector('#runTime') && !document.querySelector('#runWord:not([hidden])')), 'F4a: в свободном полёте полоски времени нет');
    const fc = await page.evaluate(() => {
      const g = window.__g, r = g.runner; let at60 = null;
      for (let i = 0; i < 5200 && r.phase === 'fly'; i++) {
        const tk = r.task(), o = r.objects.find(o => o.ok && o.s === tk.armedS);
        if (o && o.lane !== r.lane) r.move(Math.sign(o.lane - r.lane));
        g.adv(.05); if (at60 === null && r.t >= 60.05) at60 = r.phase;
      }
      // the hazards' spacing in showings: early (before 60 s) and late (after 120 s, the ramp's end)
      const hz = r.arsenal().log.filter(e => e.kind === 'pot' || e.kind === 'shroom'), gap = (a, b) => { const g = hz.filter(e => e.t >= a && e.t < b).map(e => e.asked);
        const d = g.slice(1).map((x, i) => x - g[i]); return d.length ? +(d.reduce((p, q) => p + q, 0) / d.length).toFixed(2) : null; },
        haz = (a, b) => hz.filter(e => e.t >= a && e.t < b).length;
      return { t: +r.t.toFixed(2), why: r.endWhy, at60, hearts: r.hearts, first: haz(0, 60), last: haz(180, 240), gapEarly: gap(0, 60), gapLate: gap(120, 240), max: r.cfg.maxRound, asked: r.task().asked,
        shown: !document.querySelector('#runEnd').hidden, txt: document.querySelector('#runEndTxt').textContent, stars: document.querySelector('#runEndStars').textContent };
    });
    check(fc.at60 === 'fly', 'F4a: таймера 60 с нет — на 60 с полёт идёт дальше', JSON.stringify(fc));
    check(fc.t === 240 && fc.max === 240 && fc.why === 'tired' && fc.shown && /^Поймано букв: \d+$/.test(fc.txt) && /^⭐ Звёзд: \d+$/.test(fc.stars),
      'F4a: потолок 240 с — полёт кончился, обычный итог: буквы и звёзды', JSON.stringify(fc));
    check(await heard(['Ох, устала я, внучок! Полетали!'], 0) && ok(await until(page, () => { const s = window.__spoken, i = s.indexOf('Ох, устала я, внучок! Полетали!'); return i >= 0 && s.slice(i).some(t => t.startsWith('Молодец!')); }, null, 10)),
      'F4a: потолок — Баба-Яга: «Ох, устала я, внучок! Полетали!», потом итог голосом', JSON.stringify(await spokenFrom(0)));
    check(fc.gapEarly >= 2 && fc.gapEarly <= 3 && fc.gapLate >= 1 && fc.gapLate <= 2 && fc.gapLate < fc.gapEarly,
      `F4a: помехи учащаются — до 60 с одна в ${fc.gapEarly} показа, после 120 с одна в ${fc.gapLate} (не чаще раза в 1–2)`, JSON.stringify({ gapEarly: fc.gapEarly, gapLate: fc.gapLate, first: fc.first, last: fc.last, asked: fc.asked }));
    await shot(page, 'f4a-tired.png', 'потолок: «Баба-Яга устала», итог');
    await page.keyboard.press('Enter');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'F4a: «Дальше» — на остров');
    // a word: two letters, then the hearts run out — the flight ends softly, the two letters stay
    await page.evaluate(() => { window.__spoken.length = 0; window.__g.stations.enter('yaga', { item: 'hat' }); });
    must(ok(await until(page, () => window.__g.runner.active, null, 1)), 'F4a: полёт за шляпой начался');
    check(await page.evaluate(() => { const w = document.querySelector('#runWord'); return !!w && !w.hidden && w.parentElement.id === 'runTop'; }), 'F4a: в режиме слова слоты стоят в верхней строке, на месте полоски времени');
    await shot(page, 'f4a-word-top.png', 'слоты слова в верхней строке');
    const wh = await page.evaluate(() => {
      const g = window.__g, r = g.runner;
      for (let i = 0; i < 2000 && r.phase === 'fly' && g.locations.info('yaga').word.caught < 2; i++) {
        const tk = r.task(), o = r.objects.find(o => o.ok && o.s === tk.armedS);
        if (o && o.lane !== r.lane) r.move(Math.sign(o.lane - r.lane));
        g.adv(.05);
      }
      r.cfg.arsenal.on = false; r.hearts = 1;
      const caught = g.locations.info('yaga').word.caught;
      for (let i = 0; i < 400 && r.phase === 'fly'; i++) {
        if (!r.objects.some(o => o.kind === 'pot' && o.s < 0)) r.put('pot', r.lane + 1, 1.2);
        g.adv(.05);
      }
      r.cfg.arsenal.on = true;
      return { caught, phase: r.phase, why: r.endWhy, hearts: r.hearts, part: g.progress.loc('yaga').part, items: g.progress.loc('yaga').items };
    });
    check(wh.caught === 2 && wh.phase === 'end' && wh.why === 'rest' && wh.hearts === 0 && wh.part.hat && wh.part.hat.ru.n === 2 && wh.part.hat.ru.w === 'ШЛЯПА' && !wh.items.includes('hat')
      && await heard(['Полетали! Отдохнём!'], 0),
      'F4a: слово, 0 сердечек — полёт кончился мягко («Полетали! Отдохнём!»), пойманные 2 буквы ШЛЯПЫ сохранены, шляпы ещё нет', JSON.stringify(wh));
    await page.keyboard.press('Enter');
    must(ok(await until(page, () => window.__g.stations.info().phase === 'idle', null, 3)), 'F4a: назад на остров после слова');
  }
  await audit(page, 'F4a: полёт до конца');
  await page.close();

  // T1: the game as a child plays it: no seed, real time, the page's own frames, the real voice. Everything above
  // runs on the virtual clock, so this only makes sure the ordinary mode is not broken: soft thresholds, no measurements.
  // a small window: software rendering in headless Chromium is slow, and the game time here comes from the frames
  const live = await browser.newPage({ viewport: { width: 320, height: 240 } });
  live.setDefaultNavigationTimeout(LOAD_MS); live.setDefaultTimeout(LOAD_MS);
  live.on('console', m => { if (m.type() === 'error') errors.push('console (обычный режим): ' + m.text()); });
  live.on('pageerror', e => errors.push('pageerror (обычный режим): ' + (e.stack || e.message)));
  await live.addInitScript(() => {
    window.__spoken = window.__all = [];
    // frames the page actually drew; while the test waits at the circle, the car's top speed and farthest distance
    window.__frames = 0; window.__w = null;
    const tick = () => {
      window.__frames++;
      const w = window.__w, g = window.__g;
      if (w && g && !w.launched) {
        const s = g.stations.list[0];
        w.maxV = Math.max(w.maxV, Math.abs(g.car.v)); w.maxD = Math.max(w.maxD, Math.hypot(g.car.x - s.x, g.car.z - s.z));
        w.maxHold = Math.max(w.maxHold, g.stations.info().hold);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.addEventListener('game-voice', e => window.__spoken.push(e.detail.text));
  });
  await live.goto(base);
  must(await waitFor(live, () => window.__g && window.__g.phrases.ready && window.__g.letters.length > 0, null, LOAD_MS), 'обычный режим (без seed и clock): игра загрузилась');
  check(await live.evaluate(() => !window.__g.clock.manual && window.__g.seed === null), 'обычный режим: реальные часы и Math.random');
  // DOM clicks: Playwright's click waits for the page's frames to show a still element, and on a loaded machine a
  // software-drawn frame takes very long. «Быстро» graphics for the same reason; no bots, so nobody pushes the car.
  await live.evaluate(() => { for (const s of ['[data-gfx="0"]', '[data-bots="0"]', '[data-mode="free"]', '#go']) document.querySelector(s).click(); });
  must(await waitFor(live, () => !document.body.classList.contains('menu'), null, LOAD_MS), 'обычный режим: «Поехали!» закрыл меню');
  const p0 = await live.evaluate(() => { const g = window.__g; g.inp.u = 1; return { x: g.car.x, z: g.car.z }; });
  check(await waitFor(live, p => Math.hypot(window.__g.car.x - p.x, window.__g.car.z - p.z) > 3, p0, LOAD_MS), 'обычный режим: машина едет по острову сама, кадрами страницы');
  // Stand still in the circle. Game time here comes only from the page's frames (≤ 0.05 s a frame), so wait by game
  // time: until the flight starts or 3 game seconds went by in the circle; real time only as a ceiling (600 s).
  // Diagnostics: frames, game and real seconds since the wait began, the station's hold and phase, the car's distance
  // to the circle's centre and speed (now and the most during the wait).
  const LIVE_MAX_MS = 600000;
  const liveDiag = () => live.evaluate(() => {
    const g = window.__g, s = g.stations.list[0], w = window.__w, i = g.stations.info(), r2 = v => +v.toFixed(2);
    return { frames: window.__frames - w.f0, game: r2(g.time - w.g0), real: r2((performance.now() - w.r0) / 1000),
      hold: r2(i.hold), maxHold: r2(w.maxHold), phase: i.phase, r: s.r, d: r2(Math.hypot(g.car.x - s.x, g.car.z - s.z)), maxD: r2(w.maxD),
      v: r2(Math.abs(g.car.v)), maxV: r2(w.maxV), flight: g.runner.active && i.phase === 'on', win: g.locations.info('yaga').window.open, heard: window.__spoken.some(t => t.startsWith('Как в слове')) };
  });
  const liveWait = async (done, gameSec) => {
    for (const end = Date.now() + LIVE_MAX_MS; ;) {
      const d = await liveDiag();
      if (done(d) || d.game >= gameSec || Date.now() > end) return d;
      await live.waitForTimeout(500);
    }
  };
  const liveMark = () => live.evaluate(() => { const g = window.__g, w = window.__w;
    Object.assign(w, { f0: window.__frames, g0: g.time, r0: performance.now() }); });
  await live.evaluate(() => {
    const g = window.__g, s = g.stations.list[0];
    for (const k in g.inp) g.inp[k] = 0;
    Object.assign(g.car, { x: s.x, z: s.z, v: 0 }); g.snap();
    window.__w = { f0: window.__frames, g0: g.time, r0: performance.now(), maxV: 0, maxD: 0, maxHold: 0, launched: false };
  });
  // W1v: the circle opens the hut's window: Enter on the lit goal («free flight») starts
  let st = await liveWait(d => d.flight || d.win, 3);
  if (st.win && !st.flight) {
    await live.keyboard.press('Enter');
    await liveMark(); st = { ...await liveWait(d => d.flight, 3), maxV: st.maxV, maxD: st.maxD };
  }
  await live.evaluate(() => { window.__w.launched = true; });
  check(st.flight && st.maxV < 5 && st.maxD < st.r, 'обычный режим: постояли в круге (скорость < 5, не выезжая) → окошко → Enter → начался полёт', JSON.stringify(st));
  await liveMark();
  // a "not broken" check, not a measurement: on a slow CI machine the recordings may still be loading (S2.3c: 3 s was too tight)
  const vo = await liveWait(d => d.heard, 10);
  check(vo.heard, 'обычный режим: задание полёта прозвучало',
    JSON.stringify({ ...vo, spoken: await live.evaluate(() => window.__spoken) }));
  await live.keyboard.press('Escape');
  await audit(live, 'обычный режим');
  await live.close();
  // S2.3: real sound, real time, without the game: a recording is loaded, decoded and played to its end; a file that
  // does not load gives way to the device's voice
  const snd = await browser.newPage();
  await snd.route('**/audio/ru/oops.mp3*', r => r.fulfill({ status: 404, body: '' }));
  await snd.goto(new URL('/js/sim.js', base).href);
  const real = await snd.evaluate(async () => {
    const { createSpeech } = await import('/js/speech.js'), ev = [], ss = window.speechSynthesis, ac = new AudioContext(), f = window.fetch;
    window.fetch = (u, o) => f(String(u).replace('./', '/'), o);   // this page is not at the root
    ss.speak = u => setTimeout(() => u.onend(), 50);
    const s = createSpeech({ code: () => 'ru-RU', want: () => undefined, onVoices() {}, audio: () => ac, onStart: e => ev.push(e.by) });
    await s.ready; await ac.resume();
    const say = id => new Promise(ok => { const t = performance.now(); s.speak({ ids: [id], text: id, lg: 'ru' }, 1, () => ok((performance.now() - t) / 1000)); });
    const long = await say('hello'), again = await say('hello'), lost = await say('oops');
    const cut = say('hello'); setTimeout(() => s.stop(), 300);
    return { ev, long, again, lost, cut: await cut, dur: s.manifest.ru.hello.dur };
  });
  check(real.ev.join(' ') === 'lumi lumi device lumi' && real.long >= real.dur - .1 && real.again >= real.dur - .1 && real.again < real.dur + 3 && real.cut < real.dur - .5,
    'S2.3: запись играет до конца, незагруженный файл заменяет голос устройства, выход в меню обрывает', JSON.stringify(real));
  await snd.close();
} catch (e) {
  if (!(e instanceof Stop)) check(false, 'тест упал с исключением', e.message.split('\n')[0]);
} finally {
  check(errors.length === 0, 'нет ошибок в консоли и pageerror', errors.join('\n  '));
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
