// Reads Google Timeline files and turns them into a trip. Everything stays in the browser.
const R = Math.PI / 180;
export function km(a, b) {
  const dLat = (b.lat - a.lat) * R, dLng = (b.lng - a.lng) * R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const merc = (lat, lng) => {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * R);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
};

/* ---------- cities ---------- */
let cities = [];
const grid = new Map();
const key = (a, b) => a + ',' + b;
export async function loadCities() {
  const raw = await (await fetch('cities.json')).json();
  cities = raw.map(([name, cc, lat, lng, pop]) => ({ name, cc, lat, lng, pop, low: fold(name), ...merc(lat, lng) }));
  for (const c of cities) {
    const k = key(Math.floor(c.lat), Math.floor(c.lng));
    (grid.get(k) || grid.set(k, []).get(k)).push(c);
  }
  return cities;
}
export const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const regions = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
export const country = cc => { try { return regions?.of(cc) || cc; } catch { return cc; } };
export function searchCities(q) {
  q = fold(q.trim());
  if (q.length < 2) return [];
  const [n, c] = q.split(',').map(s => s.trim());
  const out = [];
  for (const x of cities) {
    if (x.low.startsWith(n) && (!c || fold(country(x.cc)).startsWith(c))) out.push(x);
    if (out.length >= 6) break;
  }
  if (out.length < 3) for (const x of cities) {
    if (x.low.includes(n) && !x.low.startsWith(n) && (!c || fold(country(x.cc)).startsWith(c))) out.push(x);
    if (out.length >= 6) break;
  }
  return out;
}
const nearCache = new Map();
// Big cities win over their own suburbs, so stops read as "Lahore" and never as a street or a neighbourhood.
function nearest(p, far) {
  const ck = p.lat.toFixed(2) + ',' + p.lng.toFixed(2) + far;
  if (nearCache.has(ck)) return nearCache.get(ck);
  const a = Math.floor(p.lat), b = Math.floor(p.lng), span = far ? 2 : 1;
  const wide = Math.min(6, Math.ceil(span / Math.max(0.2, Math.cos(p.lat * R))));
  let best = null, score = 0, near = null, nd = 1e9;
  for (let i = a - span; i <= a + span; i++) for (let j = b - wide; j <= b + wide; j++)
    for (const c of grid.get(key(i, ((j + 540) % 360) - 180)) || []) {
      const d = km(p, c);
      if (d < nd) { nd = d; near = c; }
      if (d < 40) { const s = (c.pop + 5) ** 0.6 / (1 + (d / 8) ** 2); if (s > score) { score = s; best = c; } }
    }
  const r = best || (far && nd < 70 ? near : null);
  nearCache.set(ck, r);
  return r;
}

/* ---------- reading the file ---------- */
function coord(v) {
  if (!v) return null;
  if (typeof v === 'string') {
    const m = v.match(/-?\d+(?:\.\d+)?/g);
    return m && m.length >= 2 ? ok(+m[0], +m[1]) : null;
  }
  if (v.latLng || v.LatLng) return coord(v.latLng || v.LatLng);
  const la = v.latitudeE7 ?? v.latE7, ln = v.longitudeE7 ?? v.lngE7;
  return la != null && ln != null ? ok(la / 1e7, ln / 1e7) : null;
}
const ok = (lat, lng) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (Math.abs(lat) > 0.01 || Math.abs(lng) > 0.01) ? { lat, lng } : null;
const when = s => (typeof s === 'string' && /^\d+$/.test(s) ? +s : Date.parse(s));

export function parseTimeline(json) {
  const pts = [], moves = [];
  const add = (c, t, visit) => { const p = coord(c); if (p && t > 0) pts.push({ ...p, t, visit: !!visit }); };
  const segs = Array.isArray(json) ? json : json.semanticSegments;
  if (segs) for (const s of segs) {
    const a = when(s.startTime), b = when(s.endTime);
    if (s.visit) {
      const c = s.visit.topCandidate?.placeLocation;
      add(c, a, true); add(c, b, true);
    }
    if (s.activity) {
      add(s.activity.start, a); add(s.activity.end, b);
      const d = +s.activity.distanceMeters;
      if (d > 0) moves.push({ t: a, km: d / 1000 });
    }
    for (const p of s.timelinePath || [])
      add(p.point, p.time ? when(p.time) : a + (+p.durationMinutesOffsetFromStartTime || 0) * 6e4);
  }
  for (const o of json.timelineObjects || []) {
    const v = o.placeVisit, m = o.activitySegment, d = (v || m)?.duration;
    if (!d) continue;
    const a = when(d.startTimestamp || d.startTimestampMs), b = when(d.endTimestamp || d.endTimestampMs);
    if (v) { add(v.location, a, true); add(v.location, b, true); }
    if (m) {
      add(m.startLocation, a);
      const w = m.waypointPath?.waypoints || [];
      w.forEach((p, i) => add(p, a + (b - a) * (i + 1) / (w.length + 1)));
      add(m.endLocation, b);
      if (m.distance > 0) moves.push({ t: a, km: m.distance / 1000 });
    }
  }
  for (const l of json.locations || []) if (!(l.accuracy > 2000)) add(l, when(l.timestamp || l.timestampMs));
  if (!pts.length && json.rawSignals) for (const s of json.rawSignals) if (s.position) add(s.position, when(s.position.timestamp));
  pts.sort((a, b) => a.t - b.t);
  const years = {};
  for (const p of pts) { const y = new Date(p.t).getFullYear(); years[y] = (years[y] || 0) + 1; }
  return { pts, moves, years: Object.keys(years).map(Number).sort((a, b) => b - a) };
}

/* ---------- building the trip ---------- */
// The place with the most hours is home. The hidden circle is shifted at random so its middle does not give the address away.
function hiddenZone(pts) {
  const hrs = new Map(); let best = null, top = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!a.visit || !b.visit || km(a, b) > 0.05) continue;
    const k = a.lat.toFixed(3) + a.lng.toFixed(3), v = (hrs.get(k) || 0) + Math.min(b.t - a.t, 864e5); hrs.set(k, v);
    if (v > top) { top = v; best = a; }
  }
  if (!best) return () => false;
  const w = Math.random() * 6.283, d = 0.3 + Math.random() * 0.5, c = { lat: best.lat + Math.sin(w) * d / 111, lng: best.lng + Math.cos(w) * d / 111 / Math.cos(best.lat * R) };
  return p => km(p, c) < 1.5;
}
export function tripFromTimeline(tl, year, { detail = false, hideHome = true } = {}) {
  const inYear = o => new Date(o.t).getFullYear() === year;
  const pts = tl.pts.filter(inYear);
  if (pts.length < 2) return null;
  const hasVisits = pts.some(p => p.visit), hidden = detail && hideHome ? hiddenZone(pts) : () => false;
  const local = p => ({ lat: p.lat, lng: p.lng, t: p.t, day: Math.floor((p.t - new Date(p.t).getTimezoneOffset() * 6e4) / 864e5) });
  // group the year into stays in one city and the travel between them
  let runs = [];
  for (const p of pts) {
    const city = nearest(p, p.visit), last = runs[runs.length - 1];
    if (last && last.city === city) last.pts.push(p); else runs.push({ city, pts: [p] });
  }
  const merged = [];
  for (const r of runs) {
    const prev = merged[merged.length - 1], base = merged[merged.length - 2];
    if (r.city && prev && base && base.city === r.city && prev.pts.every(p => km(p, r.city) < 80) && (!prev.city || span(prev) < 432e5)) {
      merged.pop(); base.pts.push(...r.pts);
    } else if (prev && prev.city === r.city) prev.pts.push(...r.pts);
    else merged.push(r);
  }
  const isStay = r => r.city && span(r) >= 72e5 && (!hasVisits || r.pts.some(p => p.visit));
  const path = [], stops = [];
  merged.forEach((r, i) => {
    if (isStay(r) || (r.city && (i === 0 || i === merged.length - 1))) {
      const seen = detail ? r.pts.filter(p => !hidden(p)) : [];
      if (seen.length > 1) {
        stops.push({ i: path.length, city: r.city }); path.push(...seen.map(local)); stops.push({ i: path.length - 1, city: r.city });
        return;
      }
      const at = { lat: r.city.lat, lng: r.city.lng };
      path.push({ ...at, t: r.pts[0].t });
      stops.push({ i: path.length - 1, city: r.city });
      path.push({ ...at, t: r.pts[r.pts.length - 1].t });
    } else path.push(...r.pts.map(p => ({ lat: p.lat, lng: p.lng, t: p.t })));
  });
  const moved = tl.moves.filter(inYear).reduce((s, m) => s + m.km, 0);
  if (new Set(stops.map(s => s.city)).size < 2) {
    // a year in one place: show the local routes instead
    const c = stops[0]?.city || nearest(pts[0], true);
    const open = pts.filter(p => !hidden(p)), use = (open.length > 1 ? open : pts).map(local);
    return finish(use, [{ i: 0, city: c }, { i: use.length - 1, city: c }], moved, false);
  }
  return finish(path, stops, moved, false);
}
const span = r => r.pts[r.pts.length - 1].t - r.pts[0].t;

export function tripFromCities(list, year) {
  const path = list.map(s => ({ lat: s.city.lat, lng: s.city.lng, t: s.month === '' || s.month == null ? null : +new Date(year, +s.month, 1) }));
  return finish(path, list.map((s, i) => ({ i, city: s.city })), 0, true);
}

function finish(src, stops, moved, typed) {
  // thin out, then fill long gaps with a flight arc
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const p of src) { minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat); minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng); }
  const size = km({ lat: minLat, lng: minLng }, { lat: maxLat, lng: maxLng });
  const gap = Math.max(0.15, Math.min(6, size / 500));
  const keep = new Set(stops.map(s => s.i)); keep.add(src.length - 1);
  let fine = 0.12; const near = src.filter(p => p.day != null).length; if (near > 7000) fine = 0.12 * near / 7000;
  const path = [], map = new Map();
  src.forEach((p, i) => {
    const q = path[path.length - 1];
    if (q && !keep.has(i) && km(p, q) < (p.day != null ? fine : gap)) return;
    if (q) {
      const d = km(q, p);
      if (d > 500) {
        const n = Math.min(80, Math.ceil(d / 60));
        for (let k = 1; k < n; k++) path.push({ ...arc(q, p, k / n), t: q.t && p.t ? q.t + (p.t - q.t) * k / n : q.t, fly: true });
        p = { ...p, fly: true };
      }
    }
    path.push({ ...p });
    map.set(i, path.length - 1);
  });
  let off = 0;
  path.forEach((p, i) => {
    if (i) { const d = p.lng - path[i - 1].lng; if (d > 180) off -= 1; else if (d < -180) off += 1; }
    const m = merc(p.lat, p.lng); p.x = m.x + off; p.y = m.y;
    const step = i ? km(path[i - 1], p) : 0;
    p.d = i ? path[i - 1].d + step : 0; p.u = i ? path[i - 1].u + step * (p.day != null ? 0.08 : 1) : 0;
  });
  const st = [];
  for (const s of stops) {
    const q = st[st.length - 1], i = map.get(s.i);
    if (q && q.city === s.city && i - q.i <= 1) continue;
    st.push({ i, city: s.city, x: path[i].x, y: path[i].y });
  }
  const uniq = new Set(st.map(s => s.city));
  return {
    path, stops: st, typed,
    total: moved > 0 ? moved : path[path.length - 1].d,
    cities: uniq.size, countries: new Set([...uniq].filter(Boolean).map(c => c.cc)).size
  };
}
function arc(a, b, f) {
  const v = p => [Math.cos(p.lat * R) * Math.cos(p.lng * R), Math.cos(p.lat * R) * Math.sin(p.lng * R), Math.sin(p.lat * R)];
  const A = v(a), B = v(b), w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  if (w < 1e-6 || w > 3.1) return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
  const p = Math.sin((1 - f) * w) / Math.sin(w), q = Math.sin(f * w) / Math.sin(w);
  const x = p * A[0] + q * B[0], y = p * A[1] + q * B[1], z = p * A[2] + q * B[2];
  return { lat: Math.atan2(z, Math.hypot(x, y)) / R, lng: Math.atan2(y, x) / R };
}
// Too many stops for the length: keep the ones that change the route the most.
export function pickStops(stops, max) {
  const s = [];
  for (const x of stops) { const q = s[s.length - 1]; if (q && q.city === x.city) q.out = x; else s.push({ ...x }); }
  while (s.length > Math.max(2, max)) {
    let bi = 1, bv = 1e9;
    for (let i = 1; i < s.length - 1; i++) {
      const a = s[i - 1].city, b = s[i].city, c = s[i + 1].city;
      const v = km(a, b) + km(b, c) - km(a, c);
      if (v < bv) { bv = v; bi = i; }
    }
    s.splice(bi, 1);
  }
  return s.flatMap(({ out, ...x }) => out ? [x, out] : [x]);
}
