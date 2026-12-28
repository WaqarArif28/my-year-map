import { loadCities, searchCities, country, parseTimeline, tripFromTimeline, tripFromCities } from './geo.js';
import { Reel, liveStyle, loadMap, setCities, tileState, W, H, FPS } from './render.js';
import { openStreets, streetsOpen, streetsSharp } from './streets.js';
import { compose, decode, mix, speak } from './sound.js';

const $ = id => document.getElementById(id);
// anonymous counts only: never cities, routes, files or titles
const count = name => { try { window.goatcounter?.count?.({ path: name, title: name, event: true }); } catch {} };
let typedOnce = false;
const S = { mode: 'file', trip: null, demo: true, timeline: null, list: [], style: 'streets', color: 'legs', music: 'drive', song: null, voice: null, voiceKey: '', edited: false };
const view = $('view'), vc = view.getContext('2d');
let reel, demoTrip, clock = 0, last = 0, playing = true, busy = false, audio = null;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const say = (el, t, bad) => { el.textContent = t; el.classList.toggle('bad', !!bad); };

const SAT = new Set(['satellite', 'trails']);

/* ---------- choices ---------- */
function chips(id, items, key, paint) {
  for (const [value, label, extra] of items) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.v = value; paint(b, label, extra);
    b.setAttribute('aria-pressed', S[key] === value);
    b.onclick = () => { S[key] = value; for (const x of $(id).children) x.setAttribute('aria-pressed', x === b); $(id).dispatchEvent(new Event('pick')); };
    $(id).append(b);
  }
}
chips('style', [['streets', 'Streets', 'linear-gradient(135deg,#f8f4ee 40%,#ffd38a 40% 55%,#f8f4ee 55% 70%,#a9cdf0 70%)'], ['nightstreets', 'Night streets', 'linear-gradient(135deg,#0c1626 40%,#7f9cc4 40% 52%,#0c1626 52% 70%,#24344d 70%)'], ['trails', 'Color trails', 'linear-gradient(135deg,#0a1a33 35%,#ff3b5c 35% 50%,#ffd21f 50% 65%,#2ee6a6 65% 80%,#33a7ff 80%)'], ['atlas', 'Classic', 'linear-gradient(135deg,#b5dbe8 50%,#f2f3e6 50%)'], ['satellite', 'Satellite', 'linear-gradient(135deg,#0a1a33 50%,#4d6b3a 50%)'], ['night', 'Night', 'linear-gradient(135deg,#0d2440 50%,#2a5078 50%)'], ['neon', 'Neon', 'linear-gradient(135deg,#0c0720 50%,#5b3fd6 50%)'], ['vintage', 'Old paper', 'linear-gradient(135deg,#cdb98f 50%,#ead9b0 50%)']], 'style', (b, l, bg) => { const i = document.createElement('i'); i.style.background = bg; b.append(i, l); });
chips('color', [['legs', 'A new color for every trip'], ['#e5243b', 'Red'], ['#1f6fe5', 'Blue'], ['#ffb800', 'Yellow'], ['#ff3fa4', 'Pink'], ['#00c2a8', 'Teal'], ['months', 'A new color each month']], 'color', (b, l) => { b.setAttribute('aria-label', l); b.title = l; b.style.setProperty('--c', b.dataset.v === 'legs' ? 'linear-gradient(135deg,#ff3b5c 25%,#ffd21f 25% 50%,#2ee6a6 50% 75%,#33a7ff 75%)' : b.dataset.v === 'months' ? 'conic-gradient(#e5243b,#f7a80d,#5fb336,#12a5b8,#4a56d6,#c936b4,#e5243b)' : b.dataset.v); });
chips('music', [['drive', 'Highway'], ['dance', 'Dance'], ['sunrise', 'Sunrise'], ['lofi', 'Lo-fi'], ['epic', 'Epic'], ['drums', 'Drums'], ['desert', 'Desert'], ['drift', 'Calm'], ['none', 'No music']], 'music', (b, l) => b.append(l));

/* ---------- trip ---------- */
const opts = () => ({ style: S.style, color: S.color, title: $('title').value.trim() || 'My year', unit: $('unit').value, seconds: Math.max(+$('seconds').value, S.voiceOn && S.voice ? Math.ceil(S.voice.duration + 1.6) : 0) });
function rebuild(restart) {
  if (!demoTrip) return;
  S.demo = !S.trip; reel = new Reel(S.trip || demoTrip, opts());
  $('tag').hidden = !S.demo;
  if (restart) clock = 0;
  if (!S.edited) $('script').value = autoScript();
  clock = Math.min(clock, reel.duration); if (!busy) paint();
}
function autoScript() {
  const t = S.trip || demoTrip, names = [...new Set(reel.stops.map(s => s.city?.name).filter(Boolean))], pick = names.slice(1, 5);
  const v = $('unit').value === 'mi' ? t.total * 0.621371 : t.total, n = v >= 1000 ? Math.round(v / 100) * 100 : Math.round(v), u = $('unit').value === 'mi' ? 'miles' : 'kilometers';
  const list = pick.length > 1 ? pick.slice(0, -1).join(', ') + ' and ' + pick.at(-1) : pick[0];
  return `This was my year on the map. ${list ? `I started in ${names[0]}, then went to ${list}.` : `I spent it in ${names[0] || 'one place'}.`} That is ${n} ${u} and ${t.cities} ${t.cities === 1 ? 'city' : 'cities'}${t.countries > 1 ? ` in ${t.countries} countries` : ''}.`;
}
function useTimeline(keep) {
  const y = +$('year').value, trip = tripFromTimeline(S.timeline, y, { detail: !!liveStyle(S.style), hideHome: $('hideHome').checked });
  if (!trip) return say($('fileMsg'), `There is not enough travel in ${y} to draw a route. Try another year or type your cities.`, true);
  S.trip = trip; if (keep !== true) $('title').value = `My ${y}`; $('homeRow').hidden = !liveStyle(S.style);
  say($('fileMsg'), `Found ${trip.cities} ${trip.cities === 1 ? 'city' : 'cities'}${trip.countries > 1 ? ` in ${trip.countries} countries` : ''}.`);
  rebuild(keep !== true);
}
async function readFile(f) {
  if (!f) return;
  say($('fileMsg'), 'Reading your file. Big ones take a few seconds.');
  await new Promise(r => setTimeout(r, 40));
  try {
    if (/\.zip$/i.test(f.name)) throw Error('This is a zip file. Open it first, then choose the .json file inside.');
    let j; try { j = JSON.parse(await f.text()); } catch { throw Error('This is not a Timeline file. Look for Timeline.json or location-history.json.'); }
    const tl = parseTimeline(j || {});
    if (!tl.pts.length) throw Error('No places in this file. Timeline may have been switched off. You can type your cities instead.');
    S.timeline = tl; $('year').replaceChildren(...tl.years.map(y => new Option(y, y)));
    if (tl.years.includes(2026)) $('year').value = 2026;
    $('yearRow').hidden = tl.years.length < 2; useTimeline(); count('trip-file-opened');
  } catch (e) { say($('fileMsg'), e.message, true); count('trip-file-failed'); }
}
$('file').onchange = e => { readFile(e.target.files[0]); e.target.value = ''; };
$('year').onchange = () => useTimeline();
$('hideHome').onchange = () => useTimeline(true);
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); readFile(e.dataTransfer.files[0]); };
function tab(m) {
  S.mode = m; const f = m === 'file';
  $('tabFile').setAttribute('aria-selected', f); $('tabType').setAttribute('aria-selected', !f); $('paneFile').hidden = !f; $('paneType').hidden = f;
  S.trip = null; if (f && S.timeline) useTimeline(); else if (!f) typed(); else rebuild(true);
}
$('tabFile').onclick = () => tab('file'); $('tabType').onclick = () => tab('type');

/* ---------- typed cities ---------- */
let hits = [], hi = 0;
function showHits() {
  hits = searchCities($('city').value); hi = 0;
  $('hits').replaceChildren(...hits.map((c, i) => { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === hi); li.textContent = `${c.name}, ${country(c.cc)}`; li.onpointerdown = e => { e.preventDefault(); addCity(c); }; return li; }));
  if (!hits.length && $('city').value.trim().length > 2) { const li = document.createElement('li'); li.textContent = 'No match. Try the nearest bigger town.'; $('hits').append(li); }
  $('hits').hidden = !$('hits').children.length; $('city').setAttribute('aria-expanded', !$('hits').hidden);
}
$('city').oninput = showHits;
$('city').onblur = () => { $('hits').hidden = true; };
$('city').onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); if (hits[hi]) addCity(hits[hi]); }
  else if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; [...$('hits').children].forEach((l, i) => l.setAttribute('aria-selected', i === hi)); }
  else if (e.key === 'Escape') $('hits').hidden = true;
};
function addCity(c) { S.list.push({ city: c, month: S.list.at(-1)?.month ?? '' }); $('city').value = ''; hits = []; $('hits').hidden = true; typed(); $('city').focus(); }
function typed() {
  $('stops').replaceChildren(...S.list.map((s, i) => {
    const li = document.createElement('li'), b = document.createElement('b'), m = document.createElement('select'), up = document.createElement('button'), x = document.createElement('button');
    b.textContent = s.city.name; m.append(new Option('Month', ''), ...months.map((n, k) => new Option(n, k))); m.value = s.month; m.setAttribute('aria-label', `Month in ${s.city.name}`);
    m.onchange = () => { s.month = m.value; typed(); };
    up.type = x.type = 'button'; up.textContent = '↑'; up.disabled = !i; up.setAttribute('aria-label', `Move ${s.city.name} up`); up.onclick = () => { S.list.splice(i - 1, 0, S.list.splice(i, 1)[0]); typed(); };
    x.textContent = '×'; x.setAttribute('aria-label', `Remove ${s.city.name}`); x.onclick = () => { S.list.splice(i, 1); typed(); };
    li.append(b, m, up, x); return li;
  }));
  S.trip = new Set(S.list.map(s => s.city)).size > 1 ? tripFromCities(S.list, 2026) : null; if (S.trip && !typedOnce) { typedOnce = true; count('trip-typed'); } rebuild(true);
}

/* ---------- look and sound ---------- */
const stop = () => { if (audio) { audio.src.onended = null; try { audio.src.stop(); } catch {} audio.ctx.close(); audio = null; } $('play').textContent = 'Play with sound'; };
$('style').addEventListener('pick', () => { if (S.style === 'trails' && S.color !== 'legs') $('color').querySelector('[data-v=legs]').click(); if (S.timeline && S.mode === 'file') useTimeline(true); else rebuild(); fineCoast(); if (liveStyle(S.style)) streets(); else if (SAT.has(S.style)) checkTiles(); else say($('makeMsg'), ''); });
let coast;
const fineCoast = () => { if (!liveStyle(S.style)) coast ||= loadMap('high').catch(() => { coast = null; }); };
async function streets() {
  const want = S.style, name = liveStyle(want); if (streetsOpen(name)) return true;
  say($('mapMsg'), 'Loading the street map.');
  try { await openStreets(name); say($('mapMsg'), ''); if (S.style === want && !busy) paint(); return true; }
  catch (e) { console.error(e); if (S.style === want) { $('style').querySelector(want === 'streets' ? '[data-v=atlas]' : '[data-v=night]').click(); say($('mapMsg'), 'The street map is not loading right now, so the map switched to a simpler one.', true); } return false; }
}
async function checkTiles() { await reel.ready(clock); if (SAT.has(S.style) && !tileState.loaded) { $('style').querySelector('[data-v=night]').click(); say($('makeMsg'), 'Satellite pictures are not loading right now, so the map switched to Night.', true); } }
$('color').addEventListener('pick', () => rebuild());
$('music').addEventListener('pick', () => { S.song = null; $('songName').textContent = 'Use my own song'; playSound(); });
$('title').oninput = () => rebuild();
$('unit').onchange = () => rebuild();
$('seconds').onchange = () => { stop(); rebuild(true); };
$('song').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { S.song = await decode(f); S.music = 'song'; for (const x of $('music').children) x.setAttribute('aria-pressed', false); $('songName').textContent = f.name; playSound(); }
  catch { $('songName').textContent = 'That file did not open. Try an MP3 or M4A'; }
};
$('voiceOn').onchange = e => { S.voiceOn = e.target.checked; $('voiceBox').hidden = !S.voiceOn; stop(); rebuild(); };
$('script').oninput = () => { S.edited = $('script').value.trim() !== ''; };
async function ensureVoice() {
  if (!S.voiceOn) return;
  const text = $('script').value.trim(), k = $('voice').value + text; if (!text || (S.voice && S.voiceKey === k)) { if (!text) S.voice = null; return; }
  say($('voiceMsg'), 'Getting the voice ready.');
  try { S.voice = await speak(text, $('voice').value, p => say($('voiceMsg'), p < 100 ? `Downloading the voice: ${Math.round(p)}%` : 'Creating the voice. This can take up to a minute.')); }
  catch (e) { console.error(e); say($('voiceMsg'), 'The voice could not load. Check your connection, or switch it off and carry on.', true); throw Error('voice'); }
  S.voiceKey = k; say($('voiceMsg'), 'Voice is ready.');
}
async function soundtrack() {
  const d = reel.duration, m = S.music === 'none' ? null : S.music === 'song' ? S.song : await compose(S.music, d);
  return mix(m, S.voiceOn ? S.voice : null, d);
}
let turn = 0;
async function playSound(at = 0) {
  const me = ++turn; stop();
  const ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume();
  const buf = await soundtrack();
  if (me !== turn || busy) return ctx.close();
  clock = at; playing = true;
  if (!buf) { ctx.close(); return; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(0, at);
  audio = { ctx, src, t0: ctx.currentTime - at }; src.onended = stop; $('play').textContent = 'Stop';
}
$('play').onclick = () => { if (audio) { stop(); playing = false; } else playSound(); };
$('seek').oninput = () => { stop(); turn++; playing = false; clock = $('seek').value / 1000 * reel.duration; paint(); };
$('hear').onclick = async () => { $('hear').disabled = true; try { await ensureVoice(); rebuild(true); await playSound(); } catch {} $('hear').disabled = false; };

/* ---------- preview ---------- */
function paint() { vc.setTransform(view.width / W, 0, 0, view.height / H, 0, 0); reel.draw(vc, clock); $('seek').value = clock / reel.duration * 1000; }
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (reel && !busy && playing) { clock = audio ? Math.min(reel.duration, audio.ctx.currentTime - audio.t0) : (clock + dt) % reel.duration; paint(); }
  requestAnimationFrame(loop);
}

/* ---------- making the file ---------- */
let output, url, file;
$('make').onclick = async () => {
  if (busy) { output?.cancel(); busy = false; return; }
  if (S.demo) { say($('makeMsg'), S.mode === 'file' ? 'Choose your Timeline file first, or type at least two cities.' : 'Add at least two cities first.', true); return; }
  stop(); turn++; $('done').hidden = true; $('make').textContent = 'Cancel'; $('bar').hidden = false; $('bar').value = 0;
  count('reel-started');
  let lock; busy = true; const running = () => { if (!busy) throw Error('cancelled'); };
  try {
    await ensureVoice(); running(); rebuild();
    if (liveStyle(S.style)) { if (!await streets()) throw Error('streets'); streetsSharp(true); }
    say($('makeMsg'), liveStyle(S.style) ? 'Making your reel. Street maps take a minute or two. Keep this page open.' : 'Making your reel. Keep this page open.');
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    const mb = await import('mediabunny'); if (!('VideoEncoder' in window)) throw Error('codec');
    let k = 1; if (!await mb.canEncodeVideo('avc', { width: W, height: H, bitrate: 8e6 })) { k = 2 / 3; if (!await mb.canEncodeVideo('avc', { width: 720, height: 1280, bitrate: 5e6 })) throw Error('codec'); }
    const buf = await soundtrack(); running();
    if (buf && !await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 44100, bitrate: 160000 })) (await import('./aac-encoder.mjs')).registerAacEncoder();
    const cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k; const c = cv.getContext('2d', { alpha: false }); c.scale(k, k);
    const target = new mb.BufferTarget(); output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const vs = new mb.CanvasSource(cv, { codec: 'avc', bitrate: k === 1 ? 8e6 : 5e6 }); output.addVideoTrack(vs, { frameRate: FPS });
    let as; if (buf) { as = new mb.AudioBufferSource({ codec: 'aac', bitrate: 160000 }); output.addAudioTrack(as); }
    await output.start(); if (as) { await as.add(buf); as.close(); }
    const n = Math.round(reel.duration * FPS);
    for (let i = 0; i < n; i++) {
      running(); const t = i / FPS; await reel.ready(t); reel.draw(c, t); await vs.add(t, 1 / FPS);
      if (i % 5 === 0) { $('bar').value = i / n; vc.setTransform(1, 0, 0, 1, 0, 0); vc.drawImage(cv, 0, 0, view.width, view.height); await new Promise(r => setTimeout(r)); }
    }
    vs.close(); await output.finalize();
    if (url) URL.revokeObjectURL(url);
    file = new File([target.buffer], `${$('title').value.replace(/[^\w ]+/g, '').trim() || 'My year'}.mp4`, { type: 'video/mp4' }); url = URL.createObjectURL(file);
    $('result').src = url; $('save').href = url; $('save').download = file.name; $('share').hidden = !navigator.canShare?.({ files: [file] });
    $('done').hidden = false; say($('makeMsg'), ''); count('reel-finished'); count('map-' + S.style); count('music-' + S.music); if (S.voiceOn && S.voice) count('voice-used'); $('done').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    if (e.message === 'cancelled' || !busy) say($('makeMsg'), 'Cancelled.');
    else if (e.message === 'streets') say($('makeMsg'), 'The street map did not load. Tap Make my reel to use the simpler map.', true);
    else if (e.message === 'voice') say($('makeMsg'), 'The voice did not load. Switch it off or try again.', true);
    else { console.error(e); count(e.message === 'codec' ? 'reel-failed-old-browser' : 'reel-failed'); say($('makeMsg'), e.message === 'codec' ? 'This browser cannot make videos. Open this page in Chrome or Safari and update it if needed.' : 'The reel stopped partway. Close other tabs and try again, or pick a shorter length.', true); }
  }
  busy = false; streetsSharp(false); lock?.release?.(); $('make').textContent = 'Make my reel'; $('bar').hidden = true;
};
$('save').onclick = () => count('reel-downloaded');
$('share').onclick = () => { count('reel-shared'); navigator.share({ files: [file] }).catch(() => {}); };

/* ---------- start ---------- */
if (/Instagram|FBAN|FBAV|TikTok/i.test(navigator.userAgent)) {
  const n = document.createElement('p'); n.textContent = 'To save your reel, tap the menu dots at the top and choose Open in external browser.';
  n.style.cssText = 'margin:0;padding:14px 18px;background:#ffc629;color:#12261d;font-weight:700'; document.body.prepend(n);
}
if (/Instagram|FBAN|FBAV|TikTok/i.test(navigator.userAgent)) say($('makeMsg'), 'To save your reel, open this page in Safari or Chrome instead of inside the app.', true);
try {
  const [c] = await Promise.all([loadCities(), loadMap('low'), document.fonts.load('800 40px Overpass'), document.fonts.load('500 40px Overpass')]);
  setCities(c);
  // the example trip stays inside the visitor's own country when there is one for it
  const EX = {
    PK: 'Lahore,Islamabad,Naran,Hunza,Skardu,Peshawar,Multan,Karachi,Lahore', IN: 'Delhi,Jaipur,Udaipur,Mumbai,Bengaluru,Chennai,Kolkata,Varanasi,Delhi',
    US: 'New York City,Chicago,Denver,Las Vegas,Los Angeles,San Francisco,Seattle,Miami,New York City', GB: 'London,Bristol,Cardiff,Liverpool,Manchester,Edinburgh,Newcastle upon Tyne,Brighton,London'
  };
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })();
  const home = /Karachi/.test(tz) ? 'PK' : /Kolkata|Calcutta/.test(tz) ? 'IN' : /London/.test(tz) ? 'GB' : /New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Indiana/.test(tz) ? 'US' : '';
  if (home === 'US' || home === 'GB') $('unit').value = 'mi';
  const f = (n, cc) => c.find(x => x.name === n && (!cc || x.cc === cc));
  const names = (EX[home] || 'London,Paris,Rome,Istanbul,Dubai,Bangkok,Tokyo,London').split(',');
  demoTrip = tripFromCities(names.map((n, i) => ({ city: f(n, home), month: Math.round(i * 11 / (names.length - 1)) })).filter(s => s.city), 2026);
  rebuild(true);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { playing = false; clock = reel.duration - 1; paint(); }
  requestAnimationFrame(loop);
  if (liveStyle(S.style)) streets();
  fineCoast();
} catch (e) { console.error(e); say($('fileMsg'), 'The map did not load. Refresh the page.', true); }
