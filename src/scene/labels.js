import * as THREE from 'three';
import { LABELS, LAYOUT, STRIKES } from '../layout.js';
import { canvasTexture } from './util.js';

const ACCENT = { rock: '#f09938', metal: '#f03b4c', jazz: '#4591ff' };
// Offsets from the struck surface, so that a cap never covers the point being hit.
const PLACE = {
  kick: [0, 0.10, 0.10], snare: [0, 0.012, -0.075], rim: [0.13, 0.03, -0.155], hhClosed: [-0.05, 0.03, -0.02], hhOpen: [-0.06, 0.03, 0.125],
  tomHigh: [0, 0.02, -0.06], tomMid: [0, 0.02, -0.06], tomFloor: [0.03, 0.02, -0.08],
  crashLeft: [-0.03, 0.03, 0.03], crashRight: [0.03, 0.03, 0.03], ride: [0.06, 0.03, 0.12], rideBell: [0, 0.06, 0],
};

/** Key caps floating over the pieces. Redrawn only when the mapping or the style changes. */
export function createLabels() {
  const group = new THREE.Group();
  const sprites = {};
  let keys = {};
  let style = 'rock';

  for (const [piece, offset] of Object.entries(PLACE)) {
    const { pos } = LAYOUT[piece === 'kick' ? 'kick' : STRIKES[piece].on];
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
    sprite.position.set(pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]);
    sprite.renderOrder = 10;
    group.add(sprite);
    sprites[piece] = sprite;
  }

  const draw = () => {
    for (const [piece, sprite] of Object.entries(sprites)) {
      const caps = keys[piece] ?? [];
      const widths = caps.map((c) => (c.length > 1 ? 58 + c.length * 22 : 84));
      const total = Math.max(widths.reduce((a, b) => a + b + 10, -10), 180);
      sprite.visible = caps.length > 0;
      sprite.material.map?.dispose();
      sprite.material.map = canvasTexture(total + 12, 140, (ctx, w) => {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let x = (w - widths.reduce((a, b) => a + b + 10, -10)) / 2;
        caps.forEach((cap, i) => {
          ctx.fillStyle = 'rgba(8,9,13,.82)';
          ctx.strokeStyle = ACCENT[style];
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(x + 2, 6, widths[i] - 4, 80, 14);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = `700 ${cap.length > 1 ? 36 : 50}px "Avenir Next", "Helvetica Neue", Arial, sans-serif`;
          ctx.fillText(cap, x + widths[i] / 2, 49);
          x += widths[i] + 10;
        });
        ctx.font = '600 27px "Avenir Next", "Helvetica Neue", Arial, sans-serif';
        ctx.lineWidth = 9;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(8,9,13,.9)';
        ctx.strokeText(LABELS[piece], w / 2, 114);
        ctx.fillText(LABELS[piece], w / 2, 114);
      });
      sprite.material.needsUpdate = true;
      const h = 0.078;
      sprite.scale.set((h * (total + 12)) / 140, h, 1);
    }
  };

  return {
    group,
    setStyle(name) { if (style !== name) { style = name; draw(); } },
    /** keysByPiece: { piece: ['F', 'J'] } */
    setKeys(keysByPiece) { keys = keysByPiece; draw(); },
  };
}
