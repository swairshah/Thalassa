/** All sound is synthesised, so there are no assets to load. */
export class Audio {
  private c: AudioContext | null = null; private out!: GainNode; private sfx!: GainNode; private mus!: GainNode; private verb!: ConvolverNode; private noise!: AudioBuffer;
  private next = 0; private step = 0; heat = 0; muted = localStorage.getItem('thalassa.mute') === '1'; private last: Record<string, number> = {};
  wake() {
    if (this.c) { if (this.c.state === 'suspended') void this.c.resume(); return; }
    const c = (this.c = new AudioContext());
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; const lim = c.createDynamicsCompressor(); this.out.connect(lim).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.7; this.sfx.connect(this.out); this.mus = c.createGain(); this.mus.gain.value = 0.34; this.mus.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.verb = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / q.length, 3); } this.verb.buffer = ir; const w = c.createGain(); w.gain.value = 0.35; this.verb.connect(w).connect(this.out); this.mus.connect(this.verb);
    // A swell, then two independent washes of foam on either side.
    for (const [hz, gain, rate, pan] of [[340,.13,.093,0],[1260,.047,.157,-.73],[1960,.032,.193,.73]]) {
      const wave = c.createBufferSource(), filter = c.createBiquadFilter();
      wave.buffer = this.noise; wave.loop = true;
      filter.type = pan ? 'bandpass' : 'lowpass'; filter.frequency.value = hz; filter.Q.value = .68;
      const level = c.createGain(), stereo = c.createStereoPanner(), swell = c.createOscillator();
      stereo.pan.value = pan; level.gain.value = gain; swell.frequency.value = rate;
      const depth = c.createGain(), brightness = c.createGain();
      depth.gain.value = gain * .82; brightness.gain.value = hz * .48;
      swell.connect(depth).connect(level.gain); swell.connect(brightness).connect(filter.frequency);
      wave.connect(filter).connect(level).connect(stereo).connect(this.out);
      swell.start(); wave.start(0, 1 + pan);
    }
    this.next = c.currentTime + 0.5;
  }
  toggle() { this.muted = !this.muted; localStorage.setItem('thalassa.mute', this.muted ? '1' : '0'); if (this.c) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.c.currentTime, 0.05); }
  private hit(f0: number, f1: number, dur: number, g: number, type: BiquadFilterType, q = 0.8, pan = 0, at = 0) {
    const c = this.c!, t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), v = c.createGain(), p = c.createStereoPanner(); s.buffer = this.noise; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + dur); p.pan.value = pan; s.connect(b).connect(v).connect(p).connect(this.sfx); s.start(t, Math.random() * 2, dur + 0.05);
  }
  private tone(f0: number, f1: number, dur: number, g: number, type: OscillatorType, to: AudioNode, at = 0, atk = 0.005) { const c = this.c!, t = c.currentTime + at, o = c.createOscillator(), v = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g, t + atk); v.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(v).connect(to); o.start(t); o.stop(t + dur + 0.05); }
  play(k: string, vol = 1, pan = 0) {
    if (!this.c || this.muted || vol < 0.02) return;
    const now = this.c.currentTime, gap: Record<string, number> = { flame: .16, arrows: .07, splash: .05, danger: 7, hammer: 2.6, launch: .6 };
    if (now - (this.last[k] ?? -9) < (gap[k] ?? .03)) return;
    this.last[k] = now;
    const h = this.hit.bind(this), s = this.sfx, v = vol;
    switch (k) {
      case 'danger':
        for (const [at, f] of [[0, 246.94], [.32, 185]]) {
          for (const [partial, gain] of [[1,.29],[2,.13],[3,.075],[5,.027]])
            this.tone(f*.93*partial, f*partial, at ? 1.25 : .64, gain*v, 'sine', s, at,.065);
          h(420, 85, .58, .36*v, 'lowpass', .85, 0, at);
        }
        break;
      case 'hammer':
        for (const at of [0,.24,.63]) {
          const pitch = 1 + .11*Math.random();
          h(2550,380,.19,.52*v,'bandpass',.8,pan,at);
          this.tone(225*pitch,147*pitch,.19,.32*v,'triangle',s,at);
          this.tone(1210*pitch,1170*pitch,.26,.043*v,'sine',s,at);
        }
        break;
      case 'finished':
      case 'launch':
        if (k === 'launch') {
          h(320,1220,.9,.48*v,'lowpass',.75,pan);
          h(1600,240,1.5,.29*v,'lowpass',.65,pan,.25);
        }
        for (const [at,f] of [[0,740],[.21,988]]) for (const p of [1,2.7])
          this.tone(f*p,f*p,1.65,.12*v/p,'sine',s,at);
        break;
      case 'arrows': h(2400, 900, 0.28, 0.13 * v, 'bandpass', 1.5, pan); break;
      case 'bolt': h(1500, 300, 0.12, 0.3 * v, 'bandpass', 1, pan); break;
      case 'stone': case 'fire': this.tone(110, 45, 0.22, 0.5 * v, 'triangle', s); h(700, 180, 0.4, 0.3 * v, 'bandpass', 0.8, pan); break;
      case 'flame': h(500, 1100, 0.34, 0.3 * v, 'lowpass', 0.6, pan); break;
      case 'splash': h(900, 260, 0.75, 0.32 * v, 'lowpass', 0.5, pan); break;
      case 'crack': h(1800, 240, 0.24, 0.6 * v, 'lowpass', 0.8, pan); this.tone(150, 50, 0.16, 0.35 * v, 'square', s); break;
      case 'ram': h(700, 70, 0.9, 1 * v, 'lowpass', 0.9, pan); this.tone(85, 28, 0.6, 0.9 * v, 'sine', s); for (let i = 0; i < 4; i++) h(1900, 500, 0.09, 0.4 * v, 'bandpass', 2, pan, 0.06 + i * 0.07); break;
      case 'sunk': h(320, 50, 2, 0.6 * v, 'lowpass', 0.7, pan); break;
      case 'slam': h(400, 60, 1, 0.9 * v, 'lowpass', 0.8, pan); this.tone(60, 34, 1.6, 0.6 * v, 'sawtooth', s, 0, 0.1); break;
      case 'coin': for (let i = 0; i < 4; i++) this.tone(1900 + i * 320, 1880 + i * 320, 0.35, 0.09 * v, 'sine', s, i * 0.055); break;
      case 'horn': for (const f of [146.8, 220, 293.6]) this.tone(f * 0.97, f, 1.7, 0.13 * v, 'sawtooth', this.mus, 0, 0.16); break;
      case 'win': [293.6, 369.9, 440, 587.3].forEach((f, i) => this.tone(f, f, 2.4, 0.2, 'triangle', this.mus, i * 0.17, 0.03)); break;
      case 'lose': [293.6, 261.6, 220, 146.8].forEach((f, i) => this.tone(f, f * 0.98, 2.4, 0.2, 'triangle', this.mus, i * 0.34, 0.05)); break;
      case 'thunder': h(160, 34, 3.6, 0.9 * v, 'lowpass', 0.6, pan, 0.4); break;
      case 'click': this.tone(620, 420, 0.05, 0.07 * v, 'triangle', s); break;
      case 'order': this.tone(330, 440, 0.09, 0.09 * v, 'triangle', s); break;
    }
  }
  /** A slow Phrygian lyre over a drone. War drums enter as the fighting grows. */
  tick(dt: number) {
    if (!this.c) return; this.heat = Math.max(0, this.heat - dt * 0.09); const c = this.c, scale = [146.8, 155.6, 185, 196, 220, 233.1, 261.6, 293.7, 311.1, 370];
    if (this.next < c.currentTime - .25) this.next = c.currentTime;
    while (this.next < c.currentTime + 0.25) {
      const at = Math.max(0, this.next - c.currentTime), s = this.step++, hot = this.heat > 0.8, bar = s % 16;
      if (s % 32 === 0) for (const f of [73.4, 110]) this.tone(f, f, 9, 0.12, 'sawtooth', this.lp(), at, 2.5);
      const p = ((s * 7919) % 97) / 97; if (p < (hot ? 0.5 : 0.36) && (bar % 2 === 0 || p < 0.12)) { const n = scale[Math.abs(Math.round(Math.sin(s * 0.37) * 4 + 4 + Math.sin(s * 1.9) * 1.4)) % scale.length]; this.tone(n, n * 0.998, 1.5, 0.2, 'triangle', this.mus, at, 0.004); this.tone(n * 2, n * 2, 0.6, 0.05, 'sine', this.mus, at, 0.003); }
      const D = [1, 0, 0, 0.4, 0, 0, 0.8, 0, 1, 0, 0.4, 0, 0.8, 0, 0.5, 0.5][bar] * Math.min(1, Math.max(0, this.heat - 0.3)); if (D > 0.05) { this.tone(105, 44, 0.32, 0.85 * D, 'sine', this.mus, at); }
      this.next += 0.21;
    }
  }
  private filt: BiquadFilterNode | null = null;
  private lp() { if (!this.filt) { this.filt = this.c!.createBiquadFilter(); this.filt.type = 'lowpass'; this.filt.frequency.value = 320; this.filt.connect(this.mus); } return this.filt; }
}
