/**
 * Короткие звуки через Web Audio (без внешних файлов)
 */
(function (global) {
  let ctx = null;
  let enabled = true;

  function getCtx() {
    if (!ctx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(function () {});
    return ctx;
  }

  function tone(freq, duration, type, gainVal, when) {
    const c = getCtx();
    if (!c || !enabled) return;
    const t0 = (when != null ? when : c.currentTime);
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainVal || 0.12, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  const Sfx = {
    unlock: function () { getCtx(); },
    setEnabled: function (v) { enabled = !!v; },
    buzzerOpen: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      tone(523.25, 0.12, 'sine', 0.1, t);
      tone(659.25, 0.15, 'sine', 0.1, t + 0.1);
    },
    buzz: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      tone(880, 0.08, 'square', 0.08, t);
      tone(1320, 0.18, 'square', 0.06, t + 0.07);
    },
    correct: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      tone(523.25, 0.12, 'sine', 0.11, t);
      tone(659.25, 0.12, 'sine', 0.11, t + 0.11);
      tone(783.99, 0.22, 'sine', 0.12, t + 0.22);
    },
    wrong: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      tone(200, 0.25, 'sawtooth', 0.07, t);
      tone(150, 0.3, 'sawtooth', 0.05, t + 0.12);
    },
    special: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      tone(392, 0.15, 'triangle', 0.1, t);
      tone(523.25, 0.15, 'triangle', 0.1, t + 0.14);
      tone(659.25, 0.25, 'triangle', 0.12, t + 0.28);
    },
    select: function () {
      tone(640, 0.06, 'sine', 0.06);
    },
    win: function () {
      const c = getCtx();
      if (!c) return;
      const t = c.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, 0.2, 'sine', 0.1, t + i * 0.14);
      });
    },
    tick: function () {
      tone(900, 0.03, 'sine', 0.03);
    }
  };

  global.Sfx = Sfx;
})(typeof window !== 'undefined' ? window : globalThis);
