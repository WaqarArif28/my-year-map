import { pickStops } from './geo.js';
import { drawStreets, hideNames, streetsReady } from './streets.js';
export const W = 1080, H = 1920, FPS = 30;
const INTRO = 1.8, OUTRO = 3.6;
const FONT = 'Overpass, "Helvetica Neue", Arial, sans-serif';
const SIGN = '#006341';
const STYLES = {
  streets: { live: 'liberty', light: true, sea: '#b5dbe8', land: '#f2f3e6', border: '#b9b79f', ice: '#f2f3e6', ink: '#12261d', inkHalo: '#fff' },
  nightstreets: { live: 'dark', clean: true, sea: '#0b1626', land: '#131c2b', border: '#33465f', ice: '#131c2b' },
  atlas: { light: true, sea: '#b5dbe8', land: '#f2f3e6', edge: '#8fb9c6', border: '#b9b79f', text: '#4d5a50', halo: '#f2f3e6', ice: '#f2f3e6' },
  night: { sea: '#0d2440', land: '#1d3d5c', edge: '#4f7da0', border: '#3c648a', text: '#a9c4da', halo: '#12304c', ice: '#1d3d5c' },
  vintage: { light: true, sea: '#cdb98f', land: '#ead9b0', edge: '#8a6a3b', border: '#a58450', text: '#6b4a22', halo: '#ead9b0', ice: '#ead9b0', ink: '#43290e', inkHalo: '#f3e6c4' },
  neon: { sea: '#0c0720', land: '#170f33', edge: '#5b3fd6', border: '#4a35a8', text: '#9c8ce0', halo: '#170f33', ice: '#170f33', glow: true },
  trails: { sat: true, clean: true, sea: '#0a1a33', text: '#ffffff', halo: 'rgba(0,0,0,.65)', border: 'rgba(255,255,255,.28)', ice: '#0a1a33' },
  satellite: { sat: true, sea: '#0a1a33', text: '#ffffff', halo: 'rgba(0,0,0,.65)', border: 'rgba(255,255,255,.4)', ice: '#0a1a33' }
};
const LEGS_LIGHT = ['#e5243b', '#1f6fe5', '#0a9d5a', '#c936b4', '#f2701d', '#6a3df0', '#0a9fb5', '#a3134f', '#4c8a00', '#d49000'];
const LEGS = ['#ff3b5c', '#ffd21f', '#2ee6a6', '#33a7ff', '#ff8a1f', '#c86bff', '#7dff3b', '#ff5fc4', '#1fe5f2', '#ffb3a1'];
const MONTHS = ['#e5243b', '#f2701d', '#f7a80d', '#c9c400', '#5fb336', '#0f9d6b', '#12a5b8', '#1f7fe0', '#4a56d6', '#8a43cf', '#c936b4', '#e82a7c'];

/* ---------- map data ---------- */
const shapes = { low: [], high: [] };
let cities = [];
export function setCities(c) { cities = c.slice(0, 9000); }
export async function loadMap(which) {
  const topo = await (await fetch(`countries-${which === 'low' ? '50m' : '10m'}.json`)).json();
  const R = Math.PI / 180, out = [];
  for (const f of window.topojson.feature(topo, topo.objects.countries).features) {
    if (!f.geometry) continue;
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const p = new Path2D(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const ring of poly) {
        ring.forEach(([lng, lat], i) => {
          const s = Math.sin(Math.max(-85, Math.min(85, lat)) * R), x = (lng + 180) / 360, y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
          i ? p.lineTo(x, y) : p.moveTo(x, y);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        });
        p.closePath();
      }
      out.push({ p, x0, x1, y0, y1 });
    }
  }
  shapes[which] = out;
}

/* ---------- satellite tiles: NASA Blue Marble ---------- */
const tiles = new Map();
export const tileState = { failed: 0, loaded: 0 };
function tile(z, x, y) {
  const k = `${z}/${y}/${x}`;
  let t = tiles.get(k);
  if (!t) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    t = { img, ok: false };
    t.done = new Promise(r => {
      const end = ok => { if (t.over) return; t.over = true; t.ok = ok; ok ? tileState.loaded++ : tileState.failed++; r(); };
      img.onload = () => end(true); img.onerror = () => end(false); setTimeout(() => end(false), 12000);
    });
    img.src = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${k}.jpeg`;
    tiles.set(k, t);
  }
  return t;
}
function eachTile(cam, fn) {
  const z = Math.max(1, Math.min(8, Math.floor(cam.z + 0.3))), n = 2 ** z, s = 256 * 2 ** cam.z;
  const x0 = Math.floor((cam.x - W / 2 / s) * n), x1 = Math.floor((cam.x + W / 2 / s) * n);
  const y0 = Math.max(0, Math.floor((cam.y - H / 2 / s) * n)), y1 = Math.min(n - 1, Math.floor((cam.y + H / 2 / s) * n));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(z, x, y, n, s);
}

/* ---------- the reel ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = f => f * f * (3 - 2 * f);
const num = n => Math.round(n).toLocaleString('en-US');

export const liveStyle = s => STYLES[s].live;
export class Reel {
  constructor(trip, opt) {
    this.trip = trip; this.opt = opt;
    this.duration = opt.seconds;
    this.plan();
  }
  plan() {
    const { path } = this.trip, D = this.duration, J = D - INTRO - OUTRO;
    const live = !!STYLES[this.opt.style].live, staying = path.some(p => p.day != null);
    this.live = live;
    this.stops = pickStops(this.trip.stops, staying ? Math.floor((J / 0.8 + 1) / 2) : Math.floor(J / (live ? 1.05 : 0.75)) + 1);
    if (live) hideNames(this.stops.map(s => s.city?.name).filter(Boolean));
    const legs = [];
    for (let i = 1; i < this.stops.length; i++) {
      const a = this.stops[i - 1].i, b = this.stops[i].i;
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (let k = a; k <= b; k++) { const p = path[k]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const stay = staying && this.stops[i].city === this.stops[i - 1].city;
      legs.push({ a, b, w: (stay ? 0.75 : 0.5) + Math.pow(Math.hypot(x1 - x0, y1 - y0) * 400, 0.45) * 0.25 });
    }
    const sum = legs.reduce((s, l) => s + l.w, 0);
    let t = INTRO;
    for (const l of legs) { l.t0 = t; t += J * l.w / sum; l.t1 = t; }
    this.legs = legs;
    // one color per trip, and one per day while moving around inside a city
    this.hue = new Uint16Array(path.length); let trips = -1, days = 4, was = null, li = 0;
    for (let k = 1; k < path.length; k++) { while (li < legs.length - 1 && k > legs[li].b) li++; const id = path[k].day != null ? 'd' + path[k].day : 'l' + li; if (id !== was) id[0] === 'l' ? trips++ : days++; was = id; this.hue[k] = id[0] === 'l' ? trips : days; }
    if (path.length > 1) this.hue[0] = this.hue[1];
    // camera: frame what is just behind and just ahead of the traveller, then smooth it
    const n = Math.round(D * FPS) + 1, raw = [];
    let x0 = 99, x1 = -99, y0 = 9, y1 = -9;
    for (const p of path) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const whole = frame(x0, x1, y0, y1, live ? 12.5 : 10.4), back = live ? 0.4 : 0.7, ahead = live ? 0.5 : 0.9;
    for (let i = 0; i < n; i++) {
      const s = i / FPS;
      if (s < INTRO - 0.5 || s > D - OUTRO + 0.2) { raw.push(whole); continue; }
      let a0 = 99, a1 = -99, b0 = 9, b1 = -9;
      const from = this.at(s - back).k, to = this.at(s + ahead).k;
      const step = Math.max(1, Math.floor((to - from) / 60));
      const inc = p => { a0 = Math.min(a0, p.x); a1 = Math.max(a1, p.x); b0 = Math.min(b0, p.y); b1 = Math.max(b1, p.y); };
      for (let k = from; k <= to; k += step) inc(path[k]);
      inc(this.at(s)); inc(this.at(s + ahead));
      raw.push(frame(a0, a1, b0, b1, live ? 12.7 : Math.min(Math.max(8.4, whole.z), whole.z + 3.2)));
    }
    const rad = live ? 34 : 20, ker = Array.from({ length: rad * 2 + 1 }, (_, i) => Math.exp(-((i - rad) ** 2) / (live ? 380 : 128))), ks = ker.reduce((a, b) => a + b);
    this.cam = raw.map((_, i) => {
      let x = 0, y = 0, z = 0;
      for (let k = -rad; k <= rad; k++) { const r = raw[clamp(i + k, 0, n - 1)], w = ker[k + rad] / ks; x += r.x * w; y += r.y * w; z += r.z * w; }
      const s = i / FPS, S = 256 * 2 ** z;
      if (s > INTRO && s < D - OUTRO) { const h = this.at(s), mx = W * 0.36 / S, my = H * 0.2 / S; x = clamp(x, h.x - mx, h.x + mx); y = clamp(y, h.y - my, h.y + my); }
      return { x, y, z };
    });
  }
  at(t) {
    const { path } = this.trip, legs = this.legs;
    if (!legs.length || t <= legs[0].t0) return { ...path[legs[0]?.a || 0], k: legs[0]?.a || 0, stop: 0, moving: false };
    const end = legs[legs.length - 1];
    if (t >= end.t1) return { ...path[end.b], k: end.b, stop: legs.length, moving: false };
    const li = legs.findIndex(l => t < l.t1), l = legs[li];
    const f = ease(clamp((t - l.t0) / (l.t1 - l.t0) * (this.live ? 1.3 : 1.12), 0, 1));
    const d = path[l.a].u + (path[l.b].u - path[l.a].u) * f;
    let lo = l.a, hi = l.b;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; path[m].u <= d ? lo = m : hi = m; }
    const p = path[lo], q = path[hi], g = q.u > p.u ? (d - p.u) / (q.u - p.u) : 0;
    return { x: p.x + (q.x - p.x) * g, y: p.y + (q.y - p.y) * g, d: p.d + (q.d - p.d) * g, k: lo, n: hi, t: p.t && q.t ? p.t + (q.t - p.t) * g : p.t, fly: q.fly, ang: Math.atan2(q.y - p.y, q.x - p.x), stop: f >= 1 ? li + 1 : li, moving: f > 0 && f < 1 };
  }
  camera(t) {
    const f = clamp(t * FPS, 0, this.cam.length - 1), i = Math.floor(f), a = this.cam[i], b = this.cam[Math.min(i + 1, this.cam.length - 1)], g = f - i;
    return { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, z: a.z + (b.z - a.z) * g };
  }
  async ready(t) {
    if (this.live) return streetsReady(this.camera(t));
    if (!STYLES[this.opt.style].sat) return;
    const w = []; eachTile(this.camera(t), (z, x, y, n) => w.push(tile(z, ((x % n) + n) % n, y).done));
    await Promise.all(w);
  }
  draw(c, t) {
    const o = this.opt, st = STYLES[o.style], cam = this.camera(t), S = 256 * 2 ** cam.z, { path } = this.trip;
    const X = x => (x - cam.x) * S + W / 2, Y = y => (y - cam.y) * S + H / 2;
    c.save(); c.lineJoin = c.lineCap = 'round';
    c.fillStyle = st.sea; c.fillRect(0, 0, W, H);
    const south = Y(0.999); if (south < H) { c.fillStyle = st.ice; c.fillRect(0, south, W, H - south); }
    if (st.sat) {
      eachTile(cam, (z, x, y, n, s) => {
        const wx = ((x % n) + n) % n, sz = s / n + 1, px = X(x / n), py = Y(y / n), a = tile(z, wx, y);
        if (a.ok) return c.drawImage(a.img, px, py, sz, sz);
        for (let u = 1; u <= 5 && z - u >= 0; u++) {
          const m = 2 ** u, q = tiles.get(`${z - u}/${y >> u}/${wx >> u}`);
          if (q?.ok) return c.drawImage(q.img, (wx % m) * 256 / m, (y % m) * 256 / m, 256 / m, 256 / m, px, py, sz, sz);
        }
      });
    }
    if (st.clean && st.sat) { c.fillStyle = 'rgba(4,8,28,.3)'; c.fillRect(0, 0, W, H); }
    const set = cam.z > 4.6 && shapes.high.length ? shapes.high : shapes.low;
    const vx0 = cam.x - W / 2 / S, vx1 = cam.x + W / 2 / S, vy0 = cam.y - H / 2 / S, vy1 = cam.y + H / 2 / S;
    for (let k = Math.floor(vx0); k <= Math.floor(vx1); k++) {
      c.save(); c.translate(W / 2 - (cam.x - k) * S, H / 2 - cam.y * S); c.scale(S, S);
      for (const s of set) {
        if (s.x1 + k < vx0 || s.x0 + k > vx1 || s.y1 < vy0 || s.y0 > vy1) continue;
        if (st.land) { c.fillStyle = st.land; c.fill(s.p); }
        c.strokeStyle = st.border; c.lineWidth = 2 / S; c.stroke(s.p);
      }
      c.restore();
    }
    if (st.live) drawStreets(c, cam, W, H);
    // route
    const head = this.at(t), live = t < this.duration - OUTRO;
    const seg = (from, to, tip) => { c.beginPath(); c.moveTo(X(path[from].x), Y(path[from].y)); for (let i = from + 1; i <= to; i++) c.lineTo(X(path[i].x), Y(path[i].y)); if (tip) c.lineTo(X(head.x), Y(head.y)); };
    const start = this.legs[0]?.a || 0;
    if (t > INTRO) {
      c.lineWidth = 20; c.strokeStyle = st.light ? '#fff' : 'rgba(0,0,0,.5)';
      if (st.glow) { c.lineWidth = 34; c.globalAlpha = 0.3; c.strokeStyle = /^#/.test(o.color) ? o.color : '#b06cff'; }
      seg(start, head.k, true); c.stroke(); c.globalAlpha = 1;
      c.lineWidth = 11;
      if (o.color === 'legs') {
        const pal = st.light ? LEGS_LIGHT : LEGS, last = head.n ?? head.k;
        for (let pass = st.clean ? 0 : 1; pass < 2; pass++) for (let a = start; a < last;) {
          const hue = this.hue[a + 1]; let b = a + 1; while (b < last && this.hue[b + 1] === hue) b++;
          const day = path[b].day != null; c.strokeStyle = pal[hue % pal.length];
          if (pass) c.lineWidth = day ? 9 : 12; else { c.lineWidth = 32; c.globalAlpha = 0.3; }
          if (b < last) seg(a, b, false); else seg(a, Math.max(a, head.k), true);
          c.stroke(); c.globalAlpha = 1; a = b;
        }
      } else if (o.color === 'months') {
        const m = p => (p.t ? new Date(p.t).getMonth() : 0);
        let a = start;
        for (let i = start + 1; i <= head.k; i++) if (i === head.k || m(path[i]) !== m(path[a])) { c.strokeStyle = MONTHS[m(path[a])]; seg(a, i, false); c.stroke(); a = i; }
        c.strokeStyle = MONTHS[m(path[head.k])]; seg(head.k, head.k, true); c.stroke();
      } else { c.strokeStyle = o.color; seg(start, head.k, true); c.stroke(); }
    }
    // labels: visited places first, then the map's own cities where there is room
    const boxes = [], named = [];
    const label = (txt, x, y, size, weight, color, halo, dy) => {
      c.font = `${weight} ${size}px ${FONT}`;
      const w = c.measureText(txt).width, b = [x - w / 2 - 10, y + dy - size, x + w / 2 + 10, y + dy + 10];
      if (boxes.some(q => q[0] < b[2] && q[2] > b[0] && q[1] < b[3] && q[3] > b[1])) return false;
      boxes.push(b); c.textAlign = 'center'; c.lineWidth = size / 4; c.strokeStyle = halo; c.strokeText(txt, x, y + dy); c.fillStyle = color; c.fillText(txt, x, y + dy); return true;
    };
    const seen = new Set(), reached = t >= INTRO - 0.4 ? this.stops.slice(0, head.stop + 1) : [];
    const ink = st.ink || (o.style === 'atlas' ? '#12261d' : '#fff'), hal = st.inkHalo || (o.style === 'atlas' ? '#fff' : 'rgba(0,0,0,.7)');
    for (const s of reached.slice().reverse()) {
      if (!s.city || seen.has(s.city)) continue; seen.add(s.city);
      const x = X(s.x), y = Y(s.y);
      if (x < -200 || x > W + 200 || y < -50 || y > H + 50) continue;
      c.beginPath(); c.arc(x, y, 13, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 7; c.strokeStyle = '#12261d'; c.stroke();
      boxes.push([x - 18, y - 18, x + 18, y + 18]); named.push([s.city.name, x, y]);
    }
    for (const [n, x, y] of named) {
      c.font = `800 40px ${FONT}`; const half = c.measureText(n).width / 2 + 24, lx = x < 0 || x > W ? x : clamp(x, half, W - half);
      label(n, lx, y, 40, 800, ink, hal, -34) || label(n, lx, y, 40, 800, ink, hal, 62);
    }
    let shown = 0;
    const minPop = 9000 / 2 ** ((cam.z - 2) * 1.35);
    for (const p of cities) {
      if (st.live || p.pop < minPop || shown > 16) break;
      if (seen.has(p)) continue;
      const x = X(p.x + Math.round(cam.x - p.x)), y = Y(p.y);
      if (x < 60 || x > W - 60 || y < 60 || y > H - 60) continue;
      c.globalAlpha = clamp((p.pop / minPop - 1) * 2.5, 0, 0.9);
      if (label(p.name, x, y, 27, 500, st.text, st.halo, 9)) shown++;
      c.globalAlpha = 1;
    }
    // traveller
    if (t > INTRO - 0.4 && live) {
      const x = X(head.x), y = Y(head.y);
      c.save(); c.translate(x, y);
      if (head.fly && head.moving && !st.clean) {
        c.rotate(head.ang); c.scale(1.5, 1.5); c.beginPath();
        for (const [a, b] of [[34, 0], [26, 5], [9, 5], [-6, 30], [-14, 30], [-6, 5], [-20, 5], [-27, 14], [-33, 14], [-29, 0], [-33, -14], [-27, -14], [-20, -5], [-6, -5], [-14, -30], [-6, -30], [9, -5], [26, -5]]) c.lineTo(a, b);
        c.closePath(); c.lineWidth = 9; c.strokeStyle = '#12261d'; c.stroke(); c.fillStyle = '#fff'; c.fill();
      } else if (st.clean) {
        const g = c.createRadialGradient(0, 0, 6, 0, 0, 78), k = this.tint(t, head); g.addColorStop(0, '#fff'); g.addColorStop(0.25, k); g.addColorStop(1, k + '00');
        c.fillStyle = g; c.beginPath(); c.arc(0, 0, 78, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 17, 0, 7); c.fill();
      } else {
        c.beginPath(); c.arc(0, 0, 30, 0, 7); c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 16; c.fill(); c.shadowBlur = 0;
        c.beginPath(); c.arc(0, 0, 20, 0, 7); c.fillStyle = this.tint(t, head); c.fill();
      }
      c.restore();
    }
    st.clean ? this.clean(c, t, head) : this.signs(c, t, head);
    if (st.sat) { c.font = `500 20px ${FONT}`; c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,.75)'; c.fillText('Imagery: NASA Blue Marble', W - 24, 40); }
    if (st.live) { c.font = `500 20px ${FONT}`; c.textAlign = 'right'; c.fillStyle = st.light ? 'rgba(18,38,29,.8)' : 'rgba(255,255,255,.75)'; c.fillText('OpenFreeMap © OpenMapTiles Data from OpenStreetMap', W - 24, 40); }
    c.restore();
  }
  tint(t, head) {
    const o = this.opt;
    if (o.color === 'legs') { const pal = STYLES[o.style].light ? LEGS_LIGHT : LEGS; return pal[this.hue[head.n ?? head.k] % pal.length]; }
    return o.color === 'months' ? MONTHS[head.t ? new Date(head.t).getMonth() : 0] : o.color;
  }
  // text straight on the map: title, running distance, place and date
  clean(c, t, head) {
    const D = this.duration, o = this.opt, T = this.trip, mi = o.unit === 'mi', unit = mi ? 'mi' : 'km', dist = v => num(mi ? v * 0.621371 : v);
    const total = T.path[T.path.length - 1].d || 1;
    const text = (s, y, size, weight) => { c.font = `${weight} ${size}px ${FONT}`; while (size > 24 && c.measureText(s).width > 900) c.font = `${weight} ${size -= 2}px ${FONT}`; c.textAlign = 'center'; c.fillText(s, 540, y); };
    const shade = (y0, y1, a) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, `rgba(3,6,20,${a})`); g.addColorStop(1, 'rgba(3,6,20,0)'); c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); c.fillStyle = '#fff'; };
    const a = clamp((INTRO - 0.1 - t) / 0.35, 0, 1), e = clamp((t - (D - OUTRO + 0.5)) / 0.35, 0, 1), b = Math.min(1 - a, 1 - e);
    c.save(); shade(0, 760, 0.8);
    if (a > 0) { c.globalAlpha = a; text(o.title, 460, 150, 800); }
    if (b > 0) {
      c.globalAlpha = b; text(o.title, 270, 52, 600); text(`${dist(T.total * head.d / total)} ${unit}`, 400, 124, 800);
      const s = this.stops[head.stop], dt = date(head.t, T.typed); text([s.city?.name || 'On the road', dt].filter(Boolean).join(', '), 474, 50, 600);
    }
    if (e > 0) { c.globalAlpha = e; text(o.title, 270, 64, 600); text(`${dist(T.total)} ${unit}`, 420, 150, 800); text(`${num(T.cities)} ${T.cities === 1 ? 'city' : 'cities'}${T.countries > 1 ? `, ${num(T.countries)} countries` : ''}`, 510, 64, 600); }
    c.restore();
  }
  signs(c, t, head) {
    const D = this.duration, o = this.opt, T = this.trip;
    const board = (x, y, w, h, r) => {
      c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 30; c.shadowOffsetY = 8;
      c.fillStyle = SIGN; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
      c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
      c.strokeStyle = '#fff'; c.lineWidth = 6; c.beginPath(); c.roundRect(x + 11, y + 11, w - 22, h - 22, r - 9); c.stroke();
    };
    const text = (s, x, y, size, weight, align, max) => { c.font = `${weight} ${size}px ${FONT}`; while (max && size > 22 && c.measureText(s).width > max) c.font = `${weight} ${size -= 2}px ${FONT}`; c.textAlign = align; c.fillStyle = '#fff'; c.fillText(s, x, y); };
    const unit = o.unit === 'mi' ? 'mi' : 'km', dist = v => num(o.unit === 'mi' ? v * 0.621371 : v);
    const totalD = T.path[T.path.length - 1].d || 1;
    // opening sign
    const a = clamp((INTRO - 0.1 - t) / 0.35, 0, 1);
    if (a > 0) { c.save(); c.globalAlpha = a; board(110, 700, 860, 300, 40); text(o.title, 540, 890, 120, 800, 'center', 760); c.restore(); }
    // travelling sign, kept clear of Instagram's buttons
    const b = Math.min(clamp((t - INTRO + 0.1) / 0.3, 0, 1), clamp((D - OUTRO + 0.2 - t) / 0.3, 0, 1));
    if (b > 0) {
      c.save(); c.globalAlpha = b; board(70, 260, 940, 210, 32);
      const s = this.stops[head.stop];
      text(s.city?.name || 'On the road', 120, date(head.t, T.typed) ? 358 : 388, 68, 800, 'left', 500);
      const dt = date(head.t, T.typed); if (dt) text(dt, 120, 424, 42, 500, 'left');
      text(`${dist(T.total * head.d / totalD)} ${unit}`, 960, 388, 68, 800, 'right', 330);
      c.restore();
    }
    // closing distance sign
    const e = clamp((t - (D - OUTRO + 0.5)) / 0.35, 0, 1);
    if (e > 0) {
      const rows = [['Distance', `${dist(T.total)} ${unit}`], ['Cities', num(T.cities)], ...(T.countries > 1 ? [['Countries', num(T.countries)]] : [])];
      c.save(); c.globalAlpha = e; c.translate(0, (1 - ease(e)) * -60); board(90, 250, 900, 220 + rows.length * 100, 40);
      text(o.title, 150, 370, 84, 800, 'left', 780);
      c.fillRect(150, 408, 780, 6);
      rows.forEach(([k, v], i) => { text(k, 150, 500 + i * 100, 62, 500, 'left'); text(v, 930, 500 + i * 100, 62, 800, 'right', 460); });
      c.restore();
    }
  }
}
function date(t, typed) { if (!t) return ''; return new Date(t).toLocaleDateString('en-GB', typed ? { month: 'long' } : { day: 'numeric', month: 'long' }); }
function frame(x0, x1, y0, y1, max) {
  const w = Math.max(x1 - x0, 1e-7), h = Math.max(y1 - y0, 1e-7);
  const z = clamp(Math.min(Math.log2(W * 0.72 / 256 / w), Math.log2(H * 0.44 / 256 / h)), 1.9, max);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - 90 / (256 * 2 ** z), z };
}
