/* =========================================================================
   audio.js — Full Web Audio synthesis engine for "1905: Shadow Over British India"
   Everything is synthesized at runtime (no audio files, zero broken links).
   Ambient period score, telegraph clicks, steam whistles, gunfire, explosions,
   power blasts, UI sounds. Mute state persisted in localStorage.
   ========================================================================= */
(function () {
  'use strict';

  const AudioEngine = {
    ctx: null,
    master: null,
    musicGain: null,
    sfxGain: null,
    noiseBuf: null,
    muted: localStorage.getItem('osi_muted') === '1',
    _ambientTimer: null,
    _pluckTimer: null,
    _droneNodes: null,

    /* ---- lifecycle ---- */
    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.14;
        this.musicGain.connect(this.master);
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.55;
        this.sfxGain.connect(this.master);
        // white noise buffer (1s)
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this._startAmbient();
        return true;
      } catch (e) {
        return false;
      }
    },

    setMuted(m) {
      this.muted = !!m;
      try { localStorage.setItem('osi_muted', m ? '1' : '0'); } catch (e) {}
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.linearRampToValueAtTime(m ? 0 : 1, t + 0.15);
      }
    },
    toggleMute() { this.setMuted(!this.muted); return this.muted; },

    /* ---- low level helpers ---- */
    _osc(type, freq, t0, dur, gainVal, dest, glideTo) {
      const c = this.ctx;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainVal), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(dest || this.sfxGain);
      o.start(t0); o.stop(t0 + dur + 0.05);
      return o;
    },

    _noise(t0, dur, gainVal, filterType, f0, f1, dest) {
      const c = this.ctx;
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = filterType || 'lowpass';
      f.frequency.setValueAtTime(f0 || 1000, t0);
      if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainVal), t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(dest || this.sfxGain);
      src.start(t0); src.stop(t0 + dur + 0.05);
    },

    _pluck(freq, t0, dur, vol) {
      // Sitar-ish plucked string: two detuned saws through a decaying lowpass.
      const c = this.ctx;
      const g = c.createGain();
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(freq * 6, t0);
      f.frequency.exponentialRampToValueAtTime(freq * 1.5, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      [0, 3].forEach((det) => {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = freq;
        o.detune.value = det;
        o.connect(f);
        o.start(t0); o.stop(t0 + dur + 0.05);
      });
      f.connect(g); g.connect(this.musicGain);
    },

    /* ---- ambient period score: tanpura-like drone + random raga plucks ---- */
    _startAmbient() {
      const c = this.ctx, t = c.currentTime;
      // Drone: two detuned low saws through a dark lowpass with a slow tremolo.
      const g = c.createGain(); g.gain.value = 0.5;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.08;
      const lfoG = c.createGain(); lfoG.gain.value = 0.18;
      lfo.connect(lfoG); lfoG.connect(g.gain); lfo.start(t);
      [55, 55.6, 82.4].forEach((fr, i) => {
        const o = c.createOscillator();
        o.type = i === 2 ? 'triangle' : 'sawtooth';
        o.frequency.value = fr;
        const og = c.createGain(); og.gain.value = i === 2 ? 0.10 : 0.16;
        o.connect(og); og.connect(f); o.start(t);
      });
      f.connect(g); g.connect(this.musicGain);
      this._droneNodes = { g, f, lfo };
      // Random pentatonic-ish (Bhairav-flavoured) pluck melody.
      const scale = [220, 233.1, 277.2, 293.7, 329.6, 349.2, 440, 466.2, 554.4, 587.3];
      const step = () => {
        if (!this.ctx) return;
        const n = 1 + Math.floor(Math.random() * 3);
        let t0 = this.ctx.currentTime + 0.05;
        for (let i = 0; i < n; i++) {
          const fr = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.2 ? 2 : 1);
          this._pluck(fr, t0, 0.9 + Math.random() * 0.8, 0.10 + Math.random() * 0.08);
          t0 += 0.22 + Math.random() * 0.3;
        }
        this._pluckTimer = setTimeout(step, 2600 + Math.random() * 4200);
      };
      this._pluckTimer = setTimeout(step, 1800);
    },

    /* ---- SFX library ---- */
    uiClick() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('square', 880, t, 0.06, 0.06);
      this._osc('square', 1320, t + 0.03, 0.05, 0.04);
    },
    typewriter() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.03, 0.05, 'highpass', 2500);
    },
    telegraph(times) {
      if (!this.ensure()) return;
      const t0 = this.ctx.currentTime;
      const n = times || 6;
      for (let i = 0; i < n; i++) {
        const t = t0 + i * (0.055 + Math.random() * 0.05);
        this._noise(t, 0.02, 0.12, 'bandpass', 1800 + Math.random() * 600, undefined);
        this._osc('square', 1100 + Math.random() * 300, t, 0.02, 0.03);
      }
    },
    steamWhistle() {
      if (!this.ensure()) return;
      const c = this.ctx, t = c.currentTime;
      // Classic train whistle: stacked detuned tones + breath noise.
      [660, 830, 990].forEach((fr, i) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(fr * 0.92, t);
        o.frequency.linearRampToValueAtTime(fr, t + 0.12);
        o.frequency.setValueAtTime(fr, t + 0.7);
        o.frequency.linearRampToValueAtTime(fr * 0.95, t + 1.1);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.05 - i * 0.01, t + 0.1);
        g.gain.setValueAtTime(0.05 - i * 0.01, t + 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
        o.connect(g); g.connect(this.sfxGain);
        o.start(t); o.stop(t + 1.2);
      });
      this._noise(t, 1.0, 0.02, 'bandpass', 3000, 5000);
    },
    gunshot() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.09, 0.30, 'lowpass', 3200, 300);
      this._osc('square', 160, t, 0.07, 0.16, undefined, 60);
    },
    enemyShot() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.08, 0.14, 'lowpass', 2200, 250);
    },
    explosion() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.7, 0.5, 'lowpass', 1400, 60);
      this._osc('sine', 110, t, 0.6, 0.4, undefined, 32);
      this._osc('triangle', 55, t + 0.02, 0.5, 0.25, undefined, 28);
    },
    energyBlast() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('sawtooth', 220, t, 0.35, 0.14, undefined, 1400);
      this._osc('square', 440, t, 0.3, 0.06, undefined, 2100);
      this._noise(t + 0.02, 0.3, 0.10, 'bandpass', 900, 4200);
    },
    shockwave() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('sine', 90, t, 0.5, 0.35, undefined, 30);
      this._noise(t, 0.35, 0.2, 'lowpass', 900, 120);
    },
    shadowDash() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.28, 0.16, 'bandpass', 500, 3800);
      this._osc('triangle', 700, t, 0.22, 0.05, undefined, 1600);
    },
    auraFear() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      [110, 116.5, 155.6].forEach((fr) => {
        this._osc('sawtooth', fr, t, 1.0, 0.05, undefined, fr * 0.6);
      });
      this._noise(t, 0.9, 0.05, 'lowpass', 400, 90);
    },
    playerHit() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('square', 220, t, 0.12, 0.12, undefined, 90);
      this._noise(t, 0.1, 0.1, 'lowpass', 800, 200);
    },
    enemyHit() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.07, 0.14, 'bandpass', 700, 300);
      this._osc('triangle', 320, t, 0.08, 0.07, undefined, 120);
    },
    coin() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('square', 1568, t, 0.09, 0.05);
      this._osc('square', 2093, t + 0.07, 0.14, 0.05);
    },
    victory() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      [392, 494, 587, 784].forEach((fr, i) => {
        this._pluck(fr, t + i * 0.16, 0.7, 0.16);
        this._osc('triangle', fr * 2, t + i * 0.16, 0.25, 0.04);
      });
    },
    defeat() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      [330, 294, 247, 196].forEach((fr, i) => {
        this._pluck(fr, t + i * 0.22, 0.9, 0.15);
      });
    },
    chainBell() {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      this._osc('sine', 1244, t, 0.9, 0.08);
      this._osc('sine', 1866, t + 0.01, 0.7, 0.03);
    }
  };

  window.AudioEngine = AudioEngine;
})();