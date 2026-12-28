// Detailed street maps from OpenFreeMap, drawn by MapLibre on a hidden canvas and copied into each frame.
const CSS_W = 432, CSS_H = 768, OFFSET = 1 + Math.log2(1080 / CSS_W);
const NAMES = ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
let lib, map, current, box, hidden = [], applied = '';
// the reel labels visited cities itself, so the map leaves those names out
export function hideNames(names) { hidden = [...new Set(names.flatMap(n => [n, n.replace(/ City$/, '')]))]; applyHidden(); }
function applyHidden() {
  const k = current + hidden.join('|'); if (!map || k === applied || !map.style?._loaded) return; applied = k;
  const own = ['to-string', NAMES];
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && l['source-layer'] === 'place') map.setLayoutProperty(l.id, 'text-field', ['case', ['in', own, ['literal', hidden]], '', own]);
}
const styled = () => new Promise(r => { const t = setTimeout(() => r(false), 12000); map.once('style.load', () => { clearTimeout(t); r(true); }); });
function library() {
  return lib ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'maplibre.js'; s.onload = () => ok(window.maplibregl); s.onerror = () => { lib = null; no(Error('map')); }; document.head.append(s); });
}
async function style(name) {
  const r = await fetch(`https://tiles.openfreemap.org/styles/${name}`); if (!r.ok) throw Error('map');
  const s = await r.json();
  for (const l of s.layers) {
    if (l.type === 'symbol' && l.layout?.['text-field'] && !/shield|ref|housenumber/i.test(l.id)) l.layout['text-field'] = NAMES;
    if (name === 'dark' && l.type === 'line' && /highway|road|bridge|tunnel/i.test(l.id) && !/casing|rail|area/i.test(l.id))
      l.paint = { ...l.paint, 'line-color': /motorway|major|trunk|primary/i.test(l.id) ? '#7f9cc4' : '#465a78' };
  }
  return s;
}
export async function openStreets(name) {
  if (map && current === name) return;
  const [ml, st] = await Promise.all([library(), style(name)]);
  if (map) { const ok = styled(); map.setStyle(st, { diff: false }); current = name; await ok; applied = ''; return applyHidden(); }
  box = document.createElement('div'); box.setAttribute('aria-hidden', 'true');
  box.style.cssText = `position:fixed;left:-3000px;top:0;width:${CSS_W}px;height:${CSS_H}px;overflow:hidden;pointer-events:none`;
  document.body.append(box);
  try {
    map = new ml.Map({ container: box, style: st, center: [70, 30], zoom: 4, minZoom: -2, maxPitch: 0, pixelRatio: 1.25, interactive: false, fadeDuration: 0, attributionControl: false, trackResize: false, canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true } });
  } catch (e) { box.remove(); map = null; throw Error('map'); }
  current = name;
  map.on('error', () => {});
  if (await styled()) applyHidden(); else { map.remove(); box.remove(); map = null; current = null; throw Error('map'); }
}
export const streetsOpen = name => !!map && current === name;
export const streetsSharp = on => { if (map) map.setPixelRatio(on ? 2.5 : 1.25); };
function settle(ms) { return new Promise(r => { const t = setTimeout(end, ms); function end() { clearTimeout(t); map?.off('idle', end); r(); } map.on('idle', end); map.triggerRepaint(); }); }
const aim = cam => map.jumpTo({ center: [((cam.x % 1 + 1) % 1) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * cam.y))) * 180 / Math.PI], zoom: cam.z - OFFSET });
export async function streetsReady(cam) { if (!map || cam.z < 3) return; aim(cam); map.redraw(); if (!map.loaded() || !map.areTilesLoaded()) await settle(5000); }
export function drawStreets(c, cam, w, h) {
  if (!map || cam.z < 3) return;
  aim(cam); map.redraw();
  c.save(); c.globalAlpha = Math.min(1, (cam.z - 3) / 0.3); c.drawImage(map.getCanvas(), 0, 0, w, h); c.restore();
}
