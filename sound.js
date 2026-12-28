// Music is synthesised here, so it is free of copyright claims.
const SR = 44100, hz = m => 440 * 2 ** ((m - 69) / 12);
const TRACKS = {
  drive: { bpm: 112, chords: [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]], arp: [0, 2, 1, 3, 2, 1, 3, 2], lead: 'sawtooth', cut: 1900, kick: [0, 4, 8, 12], snare: [4, 12], hat: 2, pad: 0.05 },
  sunrise: { bpm: 96, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]], arp: [0, 1, 2, 3, 2, 1, 2, 3], lead: 'triangle', cut: 3200, kick: [0, 7, 8], snare: [4, 12], hat: 4, pad: 0.06 },
  drums: { bpm: 104, chords: [[50, 57, 62, 65], [50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64]], arp: [0, 3, 2, 3, 0, 2, 3, 1], lead: 'square', cut: 1300, kick: [0, 3, 6, 10, 12], snare: [4, 11, 14], hat: 1, pad: 0.03 },
  drift: { bpm: 72, chords: [[52, 59, 64, 67], [48, 55, 64, 67], [55, 59, 62, 69], [50, 57, 62, 66]], arp: [0, 2, 3, 2, 1, 2, 3, 2], lead: 'sine', cut: 2600, kick: [], snare: [], hat: 0, pad: 0.1 },
  dance: { bpm: 124, chords: [[53, 57, 60, 64], [55, 59, 62, 67], [57, 60, 64, 69], [57, 60, 64, 67]], arp: [0, 3, 1, 3, 2, 3, 1, 2], lead: 'square', cut: 2200, kick: [0, 4, 8, 12], snare: [4, 12], hat: 2, pad: 0.06 },
  lofi: { bpm: 80, chords: [[50, 57, 60, 65], [55, 59, 65, 69], [48, 55, 59, 64], [57, 60, 64, 67]], arp: [0, 2, 3, 1, 0, 3, 2, 1], lead: 'triangle', cut: 1200, kick: [0, 7, 10], snare: [4, 12], hat: 2, pad: 0.05 },
  epic: { bpm: 88, chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]], arp: [0, 1, 2, 3, 1, 2, 3, 2], lead: 'sawtooth', cut: 1500, kick: [0, 3, 8, 11], snare: [12], hat: 0, pad: 0.09 },
  desert: { bpm: 100, chords: [[50, 57, 62, 66], [51, 58, 63, 67], [50, 57, 62, 66], [48, 55, 60, 63]], arp: [0, 2, 3, 2, 3, 1, 2, 0], lead: 'triangle', cut: 2800, kick: [0, 6, 8], snare: [4, 10, 12], hat: 2, pad: 0.04 }
};
const cache = new Map();
export async function compose(name, secs) {
  const id = name + secs; if (cache.has(id)) return cache.get(id);
  const T = TRACKS[name], c = new OfflineAudioContext(2, Math.ceil(secs * SR), SR), s16 = 60 / T.bpm / 4;
  const comp = c.createDynamicsCompressor(); comp.connect(c.destination);
  const bus = c.createGain(); bus.gain.value = 0.9; bus.connect(comp);
  const dl = c.createDelay(1), fb = c.createGain(), wet = c.createGain(); dl.delayTime.value = s16 * 3; fb.gain.value = 0.35; wet.gain.value = 0.3; dl.connect(fb).connect(dl); dl.connect(wet).connect(bus);
  const nb = c.createBuffer(1, SR, SR), nd = nb.getChannelData(0); let seed = 7; for (let i = 0; i < SR; i++) { seed = (seed * 16807) % 2147483647; nd[i] = seed / 1073741823 - 1; }
  const note = (type, m, t, len, vol, cut, echo) => {
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = type; o.frequency.value = hz(m); f.type = 'lowpass'; f.frequency.value = cut;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(f).connect(g).connect(bus); if (echo) g.connect(dl); o.start(t); o.stop(t + len + 0.02);
  };
  const pad = (m, t, len) => { for (const d of [-6, 6]) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.detune.value = d; o.frequency.value = hz(m); f.type = 'lowpass'; f.frequency.value = 700; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(T.pad, t + len * 0.3); g.gain.linearRampToValueAtTime(0, t + len * 1.1); o.connect(f).connect(g).connect(bus); o.start(t); o.stop(t + len * 1.12); } };
  const hit = (t, len, vol, hp) => { const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(); s.buffer = nb; f.type = 'highpass'; f.frequency.value = hp; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(bus); s.start(t, 0, len); };
  const bars = Math.ceil(secs / (s16 * 16));
  for (let b = 0; b < bars; b++) {
    const ch = T.chords[b % 4], t0 = b * s16 * 16;
    for (const m of ch) pad(m, t0, s16 * 16);
    for (let i = 0; i < 16; i++) {
      const t = t0 + i * s16; if (t >= secs) break;
      if (i % 2 === 0) note(T.lead, ch[T.arp[i / 2]] + 12, t, s16 * 3, 0.11, T.cut, true);
      if (T.kick.length && (i % 4 === 0 || i % 8 === 6)) note('triangle', ch[0] - 12, t, s16 * 2.4, 0.3, 500);
      if (!T.kick.length && i === 0) note('sine', ch[0] - 12, t, s16 * 14, 0.28, 400);
      if (b >= 1 || name === 'drums') {
        if (T.kick.includes(i)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(0.75, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26); o.connect(g).connect(bus); o.start(t); o.stop(t + 0.28); }
        if (T.snare.includes(i)) hit(t, 0.16, 0.26, 1400);
        if (T.hat && i % T.hat === 0) hit(t, 0.045, i % 4 === 2 ? 0.12 : 0.06, 7500);
      }
    }
  }
  const buf = await c.startRendering(); cache.set(id, buf); if (cache.size > 8) cache.delete(cache.keys().next().value); return buf;
}
export async function decode(file) { const c = new OfflineAudioContext(2, 1, SR); return c.decodeAudioData(await file.arrayBuffer()); }
export async function mix(music, voice, secs) {
  if (!music && !voice) return null;
  const c = new OfflineAudioContext(2, Math.ceil(secs * SR), SR);
  if (music) {
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = music; s.loop = music.duration < secs; g.gain.value = 0.85;
    if (voice) { g.gain.setValueAtTime(0.85, 0.3); g.gain.linearRampToValueAtTime(0.22, 0.7); const e = Math.min(secs - 0.3, 0.7 + voice.duration); g.gain.setValueAtTime(0.22, e); g.gain.linearRampToValueAtTime(0.85, e + 0.5); }
    const out = c.createGain(); out.gain.setValueAtTime(1, secs - 1.3); out.gain.linearRampToValueAtTime(0, secs - 0.02); s.connect(g).connect(out).connect(c.destination); s.start();
  }
  if (voice) { const s = c.createBufferSource(), g = c.createGain(); g.gain.value = 1.15; s.buffer = voice; s.connect(g).connect(c.destination); s.start(0.7); }
  return c.startRendering();
}
let tts;
export async function speak(text, voice, onProgress) {
  if (!tts) tts = (async () => {
    const { KokoroTTS } = await import('./kokoro.js');
    return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm', progress_callback: p => p.status === 'progress' && /onnx$/.test(p.file) && onProgress(p.progress) });
  })().catch(e => { tts = null; throw e; });
  const model = await tts; onProgress(100);
  // one sentence at a time: the model has a length limit
  const parts = (text.match(/[^.!?\n]+[.!?]*/g) || [text]).map(s => s.trim()).filter(Boolean), out = [];
  let rate = 24000;
  for (const p of parts) { const r = await model.generate(p, { voice }); rate = r.sampling_rate; out.push(r.audio, new Float32Array(rate * 0.12)); }
  const buf = new AudioBuffer({ length: out.reduce((s, a) => s + a.length, 0), numberOfChannels: 1, sampleRate: rate });
  let o = 0; for (const a of out) { buf.getChannelData(0).set(a, o); o += a.length; }
  return buf;
}
