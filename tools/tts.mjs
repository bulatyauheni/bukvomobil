// S2.3: records the phrase catalogue (phrases/*.json) with the voice Lumi (Gemini TTS) into audio/<lang>/<id>.mp3.
// Not published (deploy.yml skips tools/). Needs ffmpeg and GEMINI_API_KEY in .env (the repo root or one folder above it);
// the key goes only into a request header and is never printed.
//
//   node tools/tts.mjs                     new and changed phrases, both languages
//   node tools/tts.mjs --only oops,hello   these ids again, whatever the manifest says (--lang ru: one language)
//   node tools/tts.mjs --dry               only list what would be recorded
//   node tools/tts.mjs --sample list.json outdir   a trial: [{name, lg, text, temperature?}] → files + index.html
//
// W1: a location's host lines are said in the host's voice (js/locations/<id>.js host.voice, see loadSpeakers);
// everything else is Lumi's.
//
// audio/<lang>/manifest.json (published): id → {file, dur: s, hash: of text + style + model + voice + temperature (+ speaker),
// v: of the file itself, for the browser's cache}. tools/tts-report.json (not published): what tools/review.html shows.
//
// Every take is checked: does the sound break off at the end, is there a hole or clipping, is the length plausible, and
// does a listening model (LISTENER) hear the text — for a Russian consonant, the bare sound without a vowel. A bad take
// is recorded again, up to RETAKES times; the best take stays, and its problems go to the report.
// Quota: requests go out at a pace that slows down on every 429; a used-up daily quota stops the run, and the next
// run goes on from there.

import {readFile, writeFile, mkdir, rm, rename} from 'node:fs/promises';
import {existsSync, writeFileSync, readFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = 'gemini-3.8-flash-tts', VOICE = 'Lumi', TEMPERATURE = .5, LISTENER = 'gemini-3.8-flash';
const STYLE = name => `Warm, patient, and encouraging teacher speaking to a 4-year-old child, modeling clear ${name} letter sounds. Gentle, calm pace, short pauses between phrases. No filler words.`;
const STYLES = { ru: STYLE('Russian'), en: STYLE('English') };
const PRICE = { in: .5, out: 9 };            // $ per 1M tokens of the voice until 2026-12-31, then twice as much
const TRIES = 8, TIMEOUT = 60000, RETAKES = 3, WORKERS = 12;
const REPORT = path.join(ROOT, 'tools', 'tts-report.json');
/* a retake of a short consonant gets this on top of the style: the model likes to say the letter's name instead */
const SOUND = ' Says one single short consonant sound only, crisp, the way it begins a word. Never the name of the letter, no vowel after it.';
/* Russian consonants are recorded as sounds: what the listener must hear (IPA, marks removed) */
const IPA = { Б: 'b', В: 'vʋ', Г: 'gɡ', Д: 'd', Ж: 'ʐʒ', З: 'z', Й: 'j', К: 'k', Л: 'lɫ', М: 'm', Н: 'n', П: 'p', Р: 'rɾ', С: 's', Т: 't', Ф: 'f', Х: 'xχh', Ц: ['ts'], Ч: ['tɕ', 'tʃ'], Ш: 'ʂʃ', Щ: 'ɕʃ' };

/* W1: who says a phrase. Letters, words, tasks and praise are Lumi's; a location's host says its own lines (host.lines)
   in its own voice (host.voice: a Gemini voice name and a style), and names its items (W1v). Read from the data files in js/locations/ (plain data,
   no imports, so they load here as they are). → Map id → {speaker, voice, style} */
export async function loadSpeakers(list) {
  if (!list) {
    const dir = path.join(ROOT, 'js', 'locations');
    list = [];
    for (const f of readdirSync(dir).filter(f => /^[a-z0-9_-]+\.js$/.test(f) && f !== 'index.js' && !f.endsWith('-models.js')))
      list.push((await import('data:text/javascript,' + encodeURIComponent(readFileSync(path.join(dir, f), 'utf8')))).default);
  }
  return speakersOf(list);
}
export function speakersOf(list) {
  const out = new Map();
  // W1v: the host also names each item of its shop in the window: item.<location>.<item> (js/locations.js itemLine)
  for (const L of list) for (const id of [...Object.values(L.host.lines), ...(L.shop || []).map(it => `item.${L.id}.${it.id}`)])
    out.set(id, { speaker: L.host.speaker, voice: L.host.voice.name, style: L.host.voice.style });
  return out;
}
/* what a recording was made from (the smoke test checks it against the catalogue). A host's line (sp: its speaker)
   also counts the speaker, the voice and the style; Lumi's lines are hashed as before W1, so they need no new takes. */
export const hashOf = (lg, text, sp) => createHash('sha256').update(JSON.stringify(sp ? [text, sp.style, MODEL, sp.voice, TEMPERATURE, sp.speaker] : [text, STYLES[lg], MODEL, VOICE, TEMPERATURE])).digest('hex').slice(0, 12);

const argv = process.argv.slice(2), flag = n => argv.includes(n), opt = n => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const sleep = ms => new Promise(ok => setTimeout(ok, Math.max(0, ms)));
const r2 = x => +x.toFixed(2);
let KEY = '', tokIn = 0, tokOut = 0, takes = 0;
const scrub = s => KEY ? String(s).split(KEY).join('***') : String(s);

async function readKey() {
  for (const f of [path.join(ROOT, '.env'), path.join(ROOT, '..', '.env')]) {
    if (!existsSync(f)) continue;
    const m = (await readFile(f, 'utf8')).match(/^\s*(?:export\s+)?GEMINI_API_KEY\s*=\s*(.+?)\s*$/m);
    const k = m && m[1].replace(/^(['"])(.*)\1$/, '$2');
    if (k) return k;
  }
  throw new Error('no GEMINI_API_KEY in .env');
}

/* a pace for each model: the voice has 10 requests a minute; a 429 stops everybody for a while and widens the gap */
const PACE = { [MODEL]: { gap: 6100, at: 0 }, [LISTENER]: { gap: 1000, at: 0 } };
let spent = false, deaf = false;       // the day's quota is used up: of the voice (the run stops), of the listener (it goes on unchecked)
async function turn(p) { const t = Math.max(Date.now(), p.at); p.at = t + p.gap; await sleep(t - Date.now()); }
/* → parts of the answer. Retries rate limits, server errors and empty answers, each time after a longer wait */
async function ask(model, body, want, count) {
  const pace = PACE[model];
  for (let n = 1; ; n++) {
    if (model === MODEL ? spent : deaf) throw new Error('daily quota is used up');
    await turn(pace);
    let why, fatal = false;
    const wait = Math.min(90000, 2000 * 2 ** n) * (1 + Math.random() * .3);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        if (count) { tokIn += j.usageMetadata?.promptTokenCount || 0; tokOut += j.usageMetadata?.candidatesTokenCount || 0; }
        const parts = (j.candidates?.[0]?.content?.parts || []).filter(want);
        if (parts.length) return parts;
        why = 'empty answer: ' + (j.candidates?.[0]?.finishReason || j.promptFeedback?.blockReason || '?');
      } else {
        why = `${r.status} ${j.error?.message || ''}`; fatal = r.status < 500 && r.status !== 429;
        if (r.status === 429) {
          const d = JSON.stringify(j.error?.details || ''), after = parseFloat(/"retryDelay":"([\d.]+)s/.exec(d)?.[1] || 0) * 1000;
          if (/PerDay/.test(d)) { if (model === MODEL) spent = true; else deaf = true; throw new Error('daily quota is used up'); }
          pace.gap = Math.min(12000, pace.gap * 1.2); pace.at = Math.max(pace.at, Date.now() + Math.max(wait, after + 500));
        }
      }
    } catch (e) { if (model === MODEL ? spent : deaf) throw e; why = e.message; }
    if (fatal || n >= TRIES) throw new Error(scrub(why));
    if (!/^429/.test(why)) await sleep(wait);
  }
}
/* one phrase → raw PCM {pcm: Int16Array, rate} */
async function synth(text, style, temperature = TEMPERATURE, voice = VOICE) {
  takes++;
  const parts = await ask(MODEL, {
    contents: [{ role: 'user', parts: [{ text, speechMetadata: { style } }] }],
    generationConfig: { temperature, responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  }, p => p.inlineData?.data, true);
  return toPcm(Buffer.concat(parts.map(p => Buffer.from(p.inlineData.data, 'base64'))), parts[0].inlineData.mimeType || '');
}
/* what is really heard in the file → a complaint or '' */
async function listen(file, text, lg, id) {
  const X = lg === 'ru' && id.startsWith('letter.') && IPA[id.slice(7)], data = (await readFile(file)).toString('base64');
  const q = X ? 'A very short Russian recording: one speech sound or a letter name. Listen literally, do not guess what was intended. Answer with the narrow IPA of everything you hear and nothing else.'
    : `A very short ${lg === 'ru' ? 'Russian' : 'English'} recording for children. Listen literally. Write exactly the words you hear (numbers as words, a letter name as it sounds) and nothing else.`;
  const got = (await ask(LISTENER, { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/mp3', data } }, { text: q }] }], generationConfig: { temperature: 0 } }, p => p.text)).map(p => p.text).join(' ').trim().slice(0, 80);
  if (X) {
    const ipa = got.normalize('NFD').replace(/[\u0300-\u036f\u02b0-\u02ff\[\]\/.]/g, '').trim();
    return [...X].some(x => ipa.startsWith(x)) && !/[aeiouyæɐɑɒɔəɘɛɜɨɪʉʊʌɵ\s]/.test(ipa) ? '' : `heard ${got}`;
  }
  if (id.startsWith('letter.')) return '';      // names of letters and vowels: the spelling says nothing, only the ear
  const norm = t => t.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');
  return norm(got) === norm(text) ? '' : `heard «${got}»`;
}
function toPcm(b, mime) {
  let rate = +(/rate=(\d+)/.exec(mime)?.[1] || 24000);
  if (b.toString('latin1', 0, 4) === 'RIFF') {
    let at = 12, data = null;
    while (at + 8 <= b.length) {
      const id = b.toString('latin1', at, at + 4), len = b.readUInt32LE(at + 4);
      if (id === 'fmt ') rate = b.readUInt32LE(at + 12);
      if (id === 'data') { data = b.subarray(at + 8, Math.min(b.length, at + 8 + len)); break; }
      at += 8 + len + (len & 1);
    }
    if (!data) throw new Error('WAV without data');
    b = data;
  }
  const pcm = new Int16Array(b.length >> 1);
  for (let i = 0; i < pcm.length; i++) pcm[i] = b.readInt16LE(i * 2);
  return { pcm, rate };
}

/* cut the silence at the ends to 50 ms before and 130 ms after (added if the take has less), fade out softly, bring
   the speech to one loudness. → {pcm, rate, dur, info} */
function polish({ pcm, rate }) {
  const W = Math.round(rate / 100), n = Math.floor(pcm.length / W), rms = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * W; k < (i + 1) * W; k++) s += pcm[k] * pcm[k]; rms.push(Math.sqrt(s / W)); }
  const top = Math.max(0, ...rms), loud = rms.map(v => v > Math.max(40, top * .015));
  const a = loud.indexOf(true), z = loud.lastIndexOf(true);
  if (a < 0) throw new Error('silence');
  const from = a * W, to = Math.min(pcm.length, (z + 1) * W), pre = 5 * W, post = 13 * W;
  let e = 0; const E = 2 * W; for (let k = pcm.length - E; k < pcm.length; k++) e += pcm[k] * pcm[k];
  const end = Math.sqrt(e / E) / top;                                // the last 20 ms against the loudest moment
  const act = rms.filter(v => v > top * .1), level = Math.sqrt(act.reduce((s, v) => s + v * v, 0) / act.length);
  let peak = 0, clip = 0;
  for (let i = from; i < to; i++) { const v = Math.abs(pcm[i]); if (v > peak) peak = v; if (v >= 32700) clip++; }
  const gain = Math.min(32768 * 10 ** (-18 / 20) / level, 32768 * 10 ** (-1.5 / 20) / peak);
  const out = new Int16Array(pre + to - from + post), soft = Math.round(rate * .08), up = Math.round(rate * .005), last = to - from + Math.min(post, pcm.length - to);
  // the model's own quiet tail is kept under the fade; if it has none, the fade takes the last 25 ms of the sound
  const f0 = Math.min(to - from - Math.round(rate * .025), last - soft);
  for (let i = -Math.min(pre, from); i < last; i++) {
    const g = i < f0 ? 1 : .5 + .5 * Math.cos(Math.PI * (i - f0) / (last - f0));
    out[pre + i] = Math.round(pcm[from + i] * gain * g * Math.min(1, (i + Math.min(pre, from)) / up));
  }
  let gap = 0, run = 0; for (let i = a; i <= z; i++) { run = loud[i] ? 0 : run + 1; gap = Math.max(gap, run); }
  return { pcm: out, rate, dur: r2(out.length / rate), info: { raw: r2(pcm.length / rate), lead: r2(a / 100), tail: r2((n - 1 - z) / 100), gap: r2(gap / 100), clip, end: +end.toFixed(3) } };
}
const CUT = .05;                               // louder than this in the last 20 ms: the sound was broken off
const warn = (i, dur, text) => [i.end > CUT && `breaks off at the end (${Math.round(i.end * 100)}%)`, i.clip > 3 && `clipping ×${i.clip}`, i.gap > .7 && `pause inside ${i.gap} s`,
  dur > 1.2 + text.length * .13 && 'too long for the text', dur < .25 + text.length * .025 && 'too short for the text'].filter(Boolean);

function encode({ pcm, rate }, file) {
  return new Promise((ok, no) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', rate, '-ac', 1, '-i', '-', '-c:a', 'libmp3lame', '-b:a', '48k', '-map_metadata', '-1', file].map(String), { stdio: ['pipe', 'ignore', 'inherit'] });
    p.on('error', no); p.on('close', c => c ? no(new Error('ffmpeg: ' + c)) : ok());
    p.stdin.on('error', () => {}); p.stdin.end(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  });
}
/* takes until one is clean, at most 1 + RETAKES; the best one becomes the file */
async function record(text, lg, file, id, temperature, voice = VOICE, style = STYLES[lg]) {
  let best = null;
  const consonant = lg === 'ru' && id.startsWith('letter.') && id.slice(7) in IPA, tmp = file + '.tmp.mp3';
  for (let n = 0; n <= RETAKES; n++) {
    let s;
    try { s = polish(await synth(text, style + (consonant && n % 2 ? SOUND : ''), temperature, voice)); }
    catch (e) { if (best) break; throw e; }     // no retake today: the best take so far is kept with its warnings
    s.warn = warn(s.info, s.dur, text); s.takes = n + 1;
    await encode(s, tmp);
    let h = '', unheard = false;
    try { h = await listen(tmp, text, lg, id); } catch { unheard = true; }
    if (h) s.warn.unshift(h);
    s.bad = (h ? 10 : 0) + (s.info.end > CUT ? 3 + s.info.end : 0) + s.warn.length;
    if (!best || s.bad < best.bad) { best = s; await rename(tmp, file); } else await rm(tmp, { force: true });
    if (unheard) best.warn.push('not checked by the listener');
    if (!best.bad) break;
    best.takes = n + 1;
  }
  return best;
}
const cost = () => `takes: ${takes}; voice tokens: ${tokIn} in, ${tokOut} out ≈ $${((tokIn * PRICE.in + tokOut * PRICE.out) / 1e6).toFixed(4)} (2026 price)`;

async function sample(list, dir) {
  const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), rows = [];
  await mkdir(dir, { recursive: true });
  for (const e of JSON.parse(await readFile(list, 'utf8'))) {
    try {
      const s = await record(e.text, e.lg, path.join(dir, e.name + '.mp3'), e.id || e.name, e.temperature, e.voice, e.style);
      console.log(`${e.name}  "${e.text}"  ${s.dur} s  ${JSON.stringify(s.info)}  ${s.warn.join('; ')}`);
      rows.push(`<tr><td>${esc(e.name)}<td>${esc(e.voice || VOICE)}<td>${esc(e.text)}<td>${e.temperature ?? TEMPERATURE}<td>${s.dur} s<td><audio controls preload="auto" src="${esc(encodeURIComponent(e.name))}.mp3"></audio><td>${esc(s.warn.join('; '))}`);
    } catch (x) { console.log(`${e.name}  FAILED: ${x.message}`); process.exitCode = 1; }
  }
  await writeFile(path.join(dir, 'index.html'), `<!DOCTYPE html><meta charset="utf-8"><title>Lumi</title><style>body{font:18px system-ui;margin:24px}td{padding:6px 12px}</style><table>${rows.join('\n')}</table>`);
}

async function catalogue() {
  const SP = await loadSpeakers();
  const only = opt('--only')?.split(',').map(s => s.trim()).filter(Boolean), found = new Set();
  const report = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : {};
  for (const lg of opt('--lang') ? [opt('--lang')] : ['ru', 'en']) {
    const cat = JSON.parse(await readFile(path.join(ROOT, 'phrases', lg + '.json'), 'utf8')), dir = path.join(ROOT, 'audio', lg), mf = path.join(dir, 'manifest.json');
    if (!flag('--dry')) await mkdir(dir, { recursive: true });
    const man = existsSync(mf) ? JSON.parse(await readFile(mf, 'utf8')) : {};
    const file = id => `${id}.mp3`.normalize('NFC');
    const save = () => writeFileSync(mf, JSON.stringify(Object.fromEntries(Object.keys(cat).filter(i => man[i]).map(i => [i, man[i]])), null, 1) + '\n');
    const hash = (t, id) => hashOf(lg, t, SP.get(id));
    for (const id of Object.keys(cat)) if (only?.includes(id)) found.add(id);
    const rank = id => ['letter', 'like', 'new', 'oops', 'start', 'hello', 'hint', 'station', 'praise', 'word', 'end'].indexOf(id.split('.')[0]) + 1 || 99;   // a day's quota goes first to what is heard most
    const todo = Object.keys(cat).sort((a, b) => rank(a) - rank(b)).filter(id => only ? only.includes(id) : man[id]?.hash !== hash(cat[id], id) || !existsSync(path.join(dir, man[id].file)));
    console.log(`${lg}: ${todo.length} of ${Object.keys(cat).length} to record`);
    if (flag('--dry')) { todo.forEach(id => console.log(`  ${id}  "${cat[id]}"${SP.has(id) ? '  (' + SP.get(id).speaker + ': ' + SP.get(id).voice + ')' : ''}`)); continue; }
    for (const id of Object.keys(man)) if (!(id in cat)) { await rm(path.join(dir, man[id].file), { force: true }); delete man[id]; }
    report[lg] = Object.fromEntries(Object.entries(report[lg] || {}).filter(([id]) => id in cat));
    const line = [...todo];
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let id; !spent && (id = line.shift());) {
        try {
          const f = path.join(dir, file(id)), sp = SP.get(id), s = await record(cat[id], lg, f, id, undefined, sp?.voice, sp?.style);
          man[id] = { file: file(id), dur: s.dur, hash: hash(cat[id], id), v: createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 8) };
          report[lg][id] = { takes: s.takes, warn: s.warn, ...s.info };
          console.log(`  ${id}  "${cat[id]}"  ${s.dur} s${s.takes > 1 ? `  takes ${s.takes}` : ''}  ${s.warn.join('; ')}`);
        } catch (x) { if (!spent) console.log(`  ${id}  FAILED: ${x.message}`); process.exitCode = 1; }
        save(); writeFileSync(REPORT, JSON.stringify(report, null, 1) + '\n');       // a stopped run loses nothing
      }
    }));
    save(); writeFileSync(REPORT, JSON.stringify(report, null, 1) + '\n');
    if (spent) { console.log('the daily quota is used up: run the same command again tomorrow'); break; }
  }
  const lost = (only || []).filter(i => !found.has(i));
  if (lost.length) { console.log('not in the catalogue: ' + lost.join(', ')); process.exitCode = 1; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try {
  if (!flag('--dry')) KEY = await readKey();
  const i = argv.indexOf('--sample');
  if (i >= 0) await sample(argv[i + 1], argv[i + 2]); else await catalogue();
  if (!flag('--dry')) console.log(cost());
} catch (e) { console.error(scrub(e.message)); process.exitCode = 1; }
