let ctx;
const KEY = 'hss.sound';
export const soundOn = () => localStorage.getItem(KEY) !== 'off';
export const setSound = (on) => { localStorage.setItem(KEY, on ? 'on' : 'off'); if (on) chime('new'); };

const NOTES = { new: [[880, 0], [1175, 0.14]], alert: [[660, 0], [660, 0.2], [660, 0.4]], ready: [[784, 0], [988, 0.12], [1319, 0.24]] };
/** Short tones made in the browser, so there are no sound files to load. */
export const chime = (kind = 'new') => {
  if (!soundOn()) return;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    for (const [f, at] of NOTES[kind]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + at;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.32);
    }
  } catch { /* some browsers block sound until the first tap */ }
};
