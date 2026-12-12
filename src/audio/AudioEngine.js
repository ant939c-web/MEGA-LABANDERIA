// Audio 100% sintetizado con WebAudio (sin archivos externos).
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.vol = { master: 0.8, sfx: 0.9, ambient: 0.5, music: 0.35 };
    this.loops = new Map();
    this.listener = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };
    this.lastPlay = new Map();
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.vol.master;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.vol.sfx; this.sfx.connect(this.master);
    this.amb = c.createGain(); this.amb.gain.value = this.vol.ambient; this.amb.connect(this.master);
    this.mus = c.createGain(); this.mus.gain.value = this.vol.music; this.mus.connect(this.master);
    // reverb sencilla (respuesta al impulso sintética: nave industrial)
    this.verb = c.createConvolver();
    const len = c.sampleRate * 2.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb.buffer = ir;
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.18;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const nd = this.noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.enabled = true;
    this._ambient();
  }

  setVolume(k, v) {
    this.vol[k] = v;
    if (!this.ctx) return;
    const node = { master: this.master, sfx: this.sfx, ambient: this.amb, music: this.mus }[k];
    node?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  get now() { return this.ctx.currentTime; }

  _noise(dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.01, out = this.sfx, at = 0, sweep = null } = {}) {
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out); g.connect(this.verb);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
    return g;
  }

  _tone(freq, dur, { type = 'sine', gain = 0.3, attack = 0.005, out = this.sfx, at = 0, slide = null, verb = true } = {}) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); if (verb) g.connect(this.verb);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  /** Reproduce un efecto por nombre. throttle evita saturar en ráfagas. */
  play(name, opts = {}) {
    if (!this.enabled || !this.ctx) return;
    const now = performance.now();
    const minGap = { step: 60, pickup: 50, coin: 40, gift: 60, click: 30, reverseBeep: 300, foam: 80 }[name] ?? 20;
    if (now - (this.lastPlay.get(name) || 0) < minGap) return;
    this.lastPlay.set(name, now);
    const T = (f, d, o) => this._tone(f, d, o);
    const Nz = (d, o) => this._noise(d, o);
    switch (name) {
      case 'horn': // bocina de camión: acorde grave con dos tonos
        for (const [f, at, d] of [[155, 0, 0.55], [196, 0, 0.55], [155, 0.7, 1.3], [196, 0.7, 1.3], [233, 0.7, 1.3]]) T(f, d, { type: 'sawtooth', gain: 0.16, attack: 0.03, at });
        break;
      case 'alarm': // sirena de llegada
        for (let i = 0; i < 6; i++) { T(700, 0.35, { type: 'square', gain: 0.07, at: i * 0.7, slide: 1100 }); T(1100, 0.3, { type: 'square', gain: 0.07, at: i * 0.7 + 0.35, slide: 700 }); }
        break;
      case 'reverseBeep': T(1150, 0.22, { type: 'square', gain: 0.1 }); break;
      case 'airbrake': Nz(0.9, { type: 'highpass', freq: 2500, gain: 0.35, attack: 0.005 }); break;
      case 'doorOpen': Nz(1.0, { type: 'bandpass', freq: 400, q: 2, gain: 0.3, sweep: 900 }); T(90, 0.5, { type: 'triangle', gain: 0.3 }); break;
      case 'avalanche':
        Nz(3.5, { type: 'lowpass', freq: 900, gain: 0.55, attack: 0.15, sweep: 250 });
        Nz(3.0, { type: 'bandpass', freq: 2200, q: 0.6, gain: 0.25, attack: 0.1 });
        for (let i = 0; i < 14; i++) T(80 + Math.random() * 60, 0.25, { type: 'sine', gain: 0.35, at: Math.random() * 3 });
        break;
      case 'whoosh': Nz(0.8, { type: 'bandpass', freq: 400, q: 1.5, gain: 0.35, sweep: 2400, attack: 0.15 }); break;
      case 'magic':
        [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => T(f, 0.6, { type: 'sine', gain: 0.12, at: i * 0.06 }));
        Nz(1.4, { type: 'highpass', freq: 5000, gain: 0.12, attack: 0.3 });
        break;
      case 'pickup': Nz(0.18, { type: 'bandpass', freq: 1400 + Math.random() * 600, q: 1.2, gain: 0.3, attack: 0.01 }); break;
      case 'drop': Nz(0.25, { type: 'lowpass', freq: 700, gain: 0.45 }); T(110, 0.15, { gain: 0.25 }); break;
      case 'click': T(1800, 0.05, { type: 'square', gain: 0.05, verb: false }); break;
      case 'error': T(220, 0.18, { type: 'square', gain: 0.1 }); T(165, 0.25, { type: 'square', gain: 0.1, at: 0.12 }); break;
      case 'step': Nz(0.09, { type: 'lowpass', freq: 500 + Math.random() * 300, gain: 0.18 * (opts.gain ?? 1), attack: 0.003 }); break;
      case 'washerStart': T(330, 0.15, { type: 'triangle', gain: 0.15 }); T(495, 0.2, { type: 'triangle', gain: 0.15, at: 0.12 }); Nz(1.5, { type: 'lowpass', freq: 800, gain: 0.2, attack: 0.3 }); break;
      case 'ding': [880, 1108, 1318].forEach((f, i) => T(f, 1.2, { type: 'sine', gain: 0.14, at: i * 0.12 })); break;
      case 'detergent': for (let i = 0; i < 5; i++) Nz(0.12, { type: 'bandpass', freq: 600 + i * 90, q: 4, gain: 0.25, at: i * 0.11 }); break;
      case 'coin': T(988, 0.08, { type: 'square', gain: 0.06 }); T(1319, 0.3, { type: 'square', gain: 0.06, at: 0.07 }); break;
      case 'buy': [523, 784, 1046].forEach((f, i) => T(f, 0.25, { type: 'triangle', gain: 0.14, at: i * 0.07 })); break;
      case 'gift': [784, 988, 1175, 1568].forEach((f, i) => T(f, 0.5, { type: 'sine', gain: 0.1, at: i * 0.05 })); break;
      case 'bigGift': [392, 523, 659, 784, 1046].forEach((f, i) => { T(f, 1.2, { type: 'sawtooth', gain: 0.06, at: i * 0.09 }); T(f * 2, 1.2, { type: 'sine', gain: 0.05, at: i * 0.09 }); }); break;
      case 'objective': [523, 659, 784, 1046].forEach((f, i) => T(f, 0.5, { type: 'triangle', gain: 0.16, at: i * 0.1 })); T(1046, 1.2, { type: 'sine', gain: 0.12, at: 0.45 }); break;
      case 'levelComplete':
        [[523, 0], [659, 0.15], [784, 0.3], [1046, 0.45], [784, 0.7], [1046, 0.85]].forEach(([f, at]) => { T(f, 0.6, { type: 'square', gain: 0.07, at }); T(f / 2, 0.6, { type: 'triangle', gain: 0.12, at }); });
        break;
      case 'robot': [600, 900, 750, 1200].forEach((f, i) => T(f, 0.08, { type: 'square', gain: 0.05, at: i * 0.07 })); break;
      case 'spin': T(200, 2.5, { type: 'sawtooth', gain: 0.03, slide: 900 }); break;
      case 'sort': Nz(0.1, { type: 'bandpass', freq: 2500, q: 2, gain: 0.12 }); break;
      case 'conveyorDrop': // ropa cayendo por la tolva metálica
        Nz(1.4, { type: 'bandpass', freq: 600, q: 0.8, gain: 0.4, attack: 0.05, sweep: 220 });
        for (let i = 0; i < 6; i++) T(140 + Math.random() * 90, 0.12, { type: 'triangle', gain: 0.18, at: 0.1 + Math.random() * 1.1 });
        T(880, 0.09, { type: 'square', gain: 0.05 }); T(660, 0.12, { type: 'square', gain: 0.05, at: 0.1 });
        break;
      case 'foamAlarm': // alarma especial: sirena aguda + pitidos de peligro
        for (let i = 0; i < 5; i++) { T(1400, 0.18, { type: 'square', gain: 0.08, at: i * 0.5 }); T(1000, 0.18, { type: 'square', gain: 0.08, at: i * 0.5 + 0.22 }); }
        T(60, 2.4, { type: 'sawtooth', gain: 0.12, slide: 140 });
        break;
      case 'foamBurst': // la puerta revienta y sale la espuma
        Nz(0.35, { type: 'lowpass', freq: 1800, gain: 0.7, attack: 0.002 });
        T(70, 0.6, { type: 'sine', gain: 0.5, slide: 35 });
        Nz(3.2, { type: 'bandpass', freq: 3200, q: 0.5, gain: 0.3, attack: 0.08, sweep: 900 });
        for (let i = 0; i < 24; i++) T(900 + Math.random() * 2200, 0.05, { type: 'sine', gain: 0.07, at: 0.2 + Math.random() * 2.5 });
        break;
      case 'rankUp': [659, 880, 1175].forEach((f, i) => T(f, 0.3, { type: 'triangle', gain: 0.1, at: i * 0.06 })); break;
      case 'leader': // fanfarria de nuevo número 1
        [[523, 0], [659, 0.12], [784, 0.24], [1046, 0.36], [1046, 0.62], [1318, 0.74]].forEach(([f, at]) => { T(f, 0.5, { type: 'sawtooth', gain: 0.06, at }); T(f, 0.6, { type: 'sine', gain: 0.1, at }); });
        Nz(1.5, { type: 'highpass', freq: 6000, gain: 0.1, attack: 0.4 });
        break;
      default: break;
    }
  }

  setListener(pos, dir) {
    this.listener.x = pos.x; this.listener.y = pos.y; this.listener.z = pos.z;
    this.listener.fx = dir.x; this.listener.fz = dir.z;
    if (!this.ctx) return;
    const L = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.05); L.positionY.setTargetAtTime(pos.y, t, 0.05); L.positionZ.setTargetAtTime(pos.z, t, 0.05);
      L.forwardX.setTargetAtTime(dir.x, t, 0.05); L.forwardY.setTargetAtTime(dir.y, t, 0.05); L.forwardZ.setTargetAtTime(dir.z, t, 0.05);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(dir.x, dir.y, dir.z, 0, 1, 0); }
  }

  /**
   * Bucles posicionales de máquinas. kind: 'wash' | 'spin' | 'dry'.
   * Se llama cada frame con la lista de máquinas activas cercanas.
   */
  machineLoops(list) {
    if (!this.enabled) return;
    const c = this.ctx;
    const want = new Set();
    for (const m of list) {
      const key = m.key;
      want.add(key);
      let L = this.loops.get(key);
      if (!L || L.kind !== m.kind) {
        if (L) this._stopLoop(L);
        L = this._makeLoop(m.kind);
        this.loops.set(key, L);
      }
      const t = c.currentTime;
      L.p.positionX.setTargetAtTime(m.x, t, 0.1); L.p.positionY.setTargetAtTime(1.2, t, 0.1); L.p.positionZ.setTargetAtTime(m.z, t, 0.1);
      if (m.kind === 'spin') L.osc.frequency.setTargetAtTime(120 + m.intensity * 500, t, 0.3);
      L.g.gain.setTargetAtTime(m.gain ?? 0.5, t, 0.2);
    }
    for (const [k, L] of this.loops) if (!want.has(k)) { this._stopLoop(L); this.loops.delete(k); }
  }

  _makeLoop(kind) {
    const c = this.ctx;
    const p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 3; p.rolloffFactor = 1.3; p.maxDistance = 60;
    const g = c.createGain(); g.gain.value = 0;
    g.connect(p); p.connect(this.amb);
    const L = { kind, p, g, nodes: [] };
    if (kind === 'wash') {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.7; const lg = c.createGain(); lg.gain.value = 350; lfo.connect(lg); lg.connect(f.frequency);
      const sg = c.createGain(); sg.gain.value = 0.5;
      s.connect(f); f.connect(sg); sg.connect(g); s.start(0, Math.random()); lfo.start();
      L.nodes.push(s, lfo);
    } else if (kind === 'spin') {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 200;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const og = c.createGain(); og.gain.value = 0.08;
      o.connect(f); f.connect(og); og.connect(g); o.start();
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 300; const ng = c.createGain(); ng.gain.value = 0.4;
      s.connect(nf); nf.connect(ng); ng.connect(g); s.start(0, Math.random());
      L.osc = o; L.nodes.push(o, s);
    } else {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
      const lfo = c.createOscillator(); lfo.frequency.value = 1.6; const lg = c.createGain(); lg.gain.value = 80; lfo.connect(lg); lg.connect(f.frequency);
      const o = c.createOscillator(); o.frequency.value = 55; const og = c.createGain(); og.gain.value = 0.12;
      s.connect(f); f.connect(g); o.connect(og); og.connect(g);
      s.start(0, Math.random()); lfo.start(); o.start();
      L.nodes.push(s, lfo, o);
    }
    return L;
  }

  _stopLoop(L) {
    const t = this.ctx.currentTime;
    L.g.gain.setTargetAtTime(0, t, 0.1);
    for (const n of L.nodes) { try { n.stop(t + 0.5); } catch { /* ya parado */ } }
    setTimeout(() => { try { L.p.disconnect(); } catch { /* */ } }, 800);
  }

  _ambient() {
    const c = this.ctx;
    // zumbido de nave industrial + ventilación
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
    const g = c.createGain(); g.gain.value = 0.25;
    s.connect(f); f.connect(g); g.connect(this.amb); s.start();
    const hum = c.createOscillator(); hum.frequency.value = 60; const hg = c.createGain(); hg.gain.value = 0.02;
    hum.connect(hg); hg.connect(this.amb); hum.start();
    this._music();
  }

  /** Música procedural ligera (bajo funky + acordes + percusión) en bucle. */
  _music() {
    const c = this.ctx;
    const bpm = 108, beat = 60 / bpm;
    const prog = [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 59]]; // Am F G Em
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    let bar = 0;
    let next = c.currentTime + 0.2;
    const schedule = () => {
      if (!this.ctx) return;
      while (next < c.currentTime + 1.2) {
        const ch = prog[bar % prog.length];
        for (let i = 0; i < 8; i++) {
          const t = next + i * beat / 2;
          // bajo
          if ([0, 3, 4, 6].includes(i)) {
            const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(ch[0] - (i === 6 ? -7 : 0));
            const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + beat * 0.45);
            o.connect(g); g.connect(this.mus); o.start(t); o.stop(t + beat);
          }
          // hi-hat
          const s = c.createBufferSource(); s.buffer = this.noiseBuf;
          const hf = c.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 7000;
          const hg = c.createGain(); hg.gain.setValueAtTime(i % 2 ? 0.05 : 0.09, t); hg.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
          s.connect(hf); hf.connect(hg); hg.connect(this.mus); s.start(t, Math.random()); s.stop(t + 0.06);
          // bombo y caja
          if (i === 0 || i === 4) { const k = c.createOscillator(); k.frequency.setValueAtTime(140, t); k.frequency.exponentialRampToValueAtTime(40, t + 0.15); const kg = c.createGain(); kg.gain.setValueAtTime(0.5, t); kg.gain.exponentialRampToValueAtTime(0.001, t + 0.2); k.connect(kg); kg.connect(this.mus); k.start(t); k.stop(t + 0.25); }
          if (i === 2 || i === 6) { const sn = c.createBufferSource(); sn.buffer = this.noiseBuf; const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1800; const sg = c.createGain(); sg.gain.setValueAtTime(0.15, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.15); sn.connect(sf); sf.connect(sg); sg.connect(this.mus); sn.start(t, Math.random()); sn.stop(t + 0.16); }
        }
        // acordes (stabs)
        for (const st of [1, 5]) {
          const t = next + st * beat / 2;
          for (const n of ch.slice(1)) {
            const o = c.createOscillator(); o.type = 'square'; o.frequency.value = mtof(n + 12);
            const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
            const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.025, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
            o.connect(f); f.connect(g); g.connect(this.mus); o.start(t); o.stop(t + 0.3);
          }
        }
        next += beat * 4;
        bar++;
      }
    };
    this.musicTimer = setInterval(schedule, 300);
    schedule();
  }
}
