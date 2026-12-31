// Kinetic titles and the on-screen keyboard, inside the safe area of vertical feeds.
import { DEFAULT_KEYS } from '../layout.js';
import { SCORE, SECTIONS } from './music.js';

const ACCENT = { rock: '#f09938', metal: '#f03b4c', jazz: '#4591ff' };
const FONT = '"Avenir Next Condensed", "Helvetica Neue", "Arial Narrow", sans-serif';
const ROWS = [
  [['KeyW', 'W'], ['KeyE', 'E'], ['KeyR', 'R'], ['KeyT', 'T'], ['KeyU', 'U']],
  [['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'], ['KeyG', 'G'], ['KeyH', 'H'], ['KeyJ', 'J'], ['KeyK', 'K'], ['KeyL', 'L']],
  [['KeyV', 'V'], ['KeyB', 'B'], ['Space', 'SPACE']],
];

/** The key that plays an event: same piece and, when there is a choice, same hand. */
const PRESSES = SCORE.map(({ t, piece, hand }) => {
  const options = Object.entries(DEFAULT_KEYS).filter(([, [p]]) => p === piece);
  return { t, code: (options.find(([, [, h]]) => h === hand) ?? options[0])[0] };
});

const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 4;

export function titles(ctx, t, w, h) {
  const section = SECTIONS.findLast((x) => t >= x.start - 1e-6);
  const accent = ACCENT[section.style];
  const age = t - section.start;
  const u = w / 1080;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(0,0,0,.55)');
  shade.addColorStop(0.26, 'rgba(0,0,0,0)');
  shade.addColorStop(0.68, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.72)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  const line = (text, y, size, { color = '#fff', dot, delay = 0, weight = 800, spacing = 0 } = {}) => {
    const k = ease((age - delay) / 0.28);
    if (k <= 0) return;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = color;
    ctx.letterSpacing = `${spacing * u}px`;
    ctx.font = `${weight} ${size * u}px ${FONT}`;
    ctx.translate(w / 2, y * u + (1 - k) * 46 * u);
    ctx.scale(1.22 - k * 0.22, 1.22 - k * 0.22);
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 26 * u;
    if (dot) { // full stop in the colour of the room
      const wide = ctx.measureText(text).width, stop = ctx.measureText('.').width;
      ctx.fillText(text, -stop / 2, 0);
      ctx.fillStyle = dot;
      ctx.fillText('.', wide / 2, 0);
    } else ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  if (section === SECTIONS.at(-1)) {
    ctx.fillStyle = `rgba(4,5,8,${0.6 * ease(age / 0.35)})`;
    ctx.fillRect(0, 0, w, h);
    line('TapDrums', 900, 236, { delay: 0.04, spacing: -6 });
    line('Play drums on your keyboard.', 1000, 60, { delay: 0.14, weight: 600, color: accent });
    line('Free and open source, in your browser.', 1076, 46, { delay: 0.22, weight: 500 });
    line('github.com/loredianto/tapDrums', 1190, 44, { delay: 0.30, weight: 600 });
    return;
  }
  if (section === SECTIONS[0]) {
    line('Your keyboard', 300, 128, { spacing: -2 });
    line('is a drum kit.', 424, 128, { delay: 0.4, spacing: -2, color: accent });
  } else {
    line(section.style === 'metal' ? 'Metal' : 'Jazz', 400, 250, { spacing: -6, dot: accent });
  }

  // The caps light up exactly on the hits.
  const size = 100 * u, gap = 13 * u, top = h - 610 * u;
  ROWS.forEach((row, r) => {
    const widthOf = (code) => (code === 'Space' ? size * 3.6 : size);
    const missing = r === 0 ? size + gap : 0; // Y sits between T and U and is not used
    const total = row.reduce((sum, [code]) => sum + widthOf(code) + gap, -gap) + missing;
    let x = (w - total) / 2 - [size * 0.55, 0, size * 0.1][r];
    row.forEach(([code, text]) => {
      if (code === 'KeyU') x += missing;
      let glow = 0;
      for (const p of PRESSES) if (p.code === code && t >= p.t) glow = Math.max(glow, Math.exp(-(t - p.t) / 0.11));
      const y = top + r * (size + gap) + glow * 7 * u;
      const width = widthOf(code);
      ctx.beginPath();
      ctx.roundRect(x, y, width, size, 20 * u);
      ctx.fillStyle = 'rgba(12,13,18,.72)';
      ctx.fill();
      if (glow > 0.02) {
        ctx.save();
        ctx.globalAlpha = glow;
        ctx.shadowColor = ctx.fillStyle = accent;
        ctx.shadowBlur = 46 * u;
        ctx.fill();
        ctx.restore();
      }
      ctx.lineWidth = 2.5 * u;
      ctx.strokeStyle = 'rgba(255,255,255,.34)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${(code === 'Space' ? 34 : 46) * u}px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + width / 2, y + size * 0.53);
      x += width + gap;
    });
  });
}
