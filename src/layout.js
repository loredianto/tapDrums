// Single source of truth for pieces, keys and kit geometry.
// Metres, Y up, drummer faces -Z. `pos` is the centre of the struck surface,
// `tilt` is [rotX, rotZ] in radians (positive rotX leans the surface towards the
// drummer, positive rotZ towards the right).

export const KITS = ['rock', 'metal', 'jazz'];

// Order matters: the index is the instrument id used by the C engine.
export const PIECES = [
  'kick', 'snare', 'rim', 'hhClosed', 'hhOpen', 'tomHigh',
  'tomMid', 'tomFloor', 'crashLeft', 'crashRight', 'ride', 'rideBell',
];

// Chest camera: position and downward pitch.
export const VIEW = { pos: [0.02, 1.29, 0.42], pitch: -0.45 };

export const LAYOUT = {
  // The kick is hit on its vertical batter head, which faces the drummer (+Z).
  kick:       { pos: [0.10, 0.29, -0.42], r: 0.280, depth: 0.42, tilt: [Math.PI / 2, 0] },
  snare:      { pos: [-0.17, 0.66, -0.17], r: 0.178, depth: 0.14, tilt: [0.10, 0.03] },
  tomHigh:    { pos: [-0.12, 0.88, -0.58], r: 0.150, depth: 0.20, tilt: [0.38, 0.10] },
  tomMid:     { pos: [0.25, 0.87, -0.58], r: 0.165, depth: 0.22, tilt: [0.38, -0.12] },
  tomFloor:   { pos: [0.50, 0.64, -0.17], r: 0.203, depth: 0.38, tilt: [0.10, -0.08] },
  hihat:      { pos: [-0.51, 0.84, -0.27], r: 0.178, tilt: [0.03, 0] },
  crashLeft:  { pos: [-0.50, 1.17, -0.72], r: 0.215, tilt: [0.34, 0.20] },
  crashRight: { pos: [0.62, 1.20, -0.78], r: 0.228, tilt: [0.34, -0.20] },
  ride:       { pos: [0.72, 0.97, -0.42], r: 0.255, tilt: [0.26, -0.24] },
};

// Where the stick tip lands: node + offset in the local plane of the surface (x right, z towards the drummer).
export const STRIKES = {
  snare:      { on: 'snare', at: [0.01, 0.02] },
  rim:        { on: 'snare', at: [0.05, -0.172] },
  hhClosed:   { on: 'hihat', at: [0.06, 0.09] },
  hhOpen:     { on: 'hihat', at: [0.09, 0.13] },
  tomHigh:    { on: 'tomHigh', at: [0, 0.03] },
  tomMid:     { on: 'tomMid', at: [0, 0.03] },
  tomFloor:   { on: 'tomFloor', at: [-0.04, 0.02] },
  crashLeft:  { on: 'crashLeft', at: [0.07, 0.17] },
  crashRight: { on: 'crashRight', at: [-0.07, 0.18] },
  ride:       { on: 'ride', at: [-0.09, 0.08] },
  rideBell:   { on: 'ride', at: [-0.02, 0.03] },
};

// KeyboardEvent.code, so the layout is physical and works on any keyboard language.
// [piece, hand]; for the kick the "hand" is the foot.
export const DEFAULT_KEYS = {
  Space: ['kick', 'R'], KeyB: ['kick', 'L'],
  KeyF: ['snare', 'L'], KeyJ: ['snare', 'R'],
  KeyV: ['rim', 'L'],
  KeyS: ['hhClosed', 'L'], KeyD: ['hhClosed', 'R'],
  KeyE: ['hhOpen', 'R'],
  KeyR: ['tomHigh', 'L'], KeyT: ['tomMid', 'R'],
  KeyG: ['tomFloor', 'L'], KeyH: ['tomFloor', 'R'],
  KeyW: ['crashLeft', 'L'], KeyU: ['crashRight', 'R'],
  KeyK: ['ride', 'R'], KeyL: ['rideBell', 'R'],
};

export const LABELS = {
  kick: 'Kick', snare: 'Snare', rim: 'Rim', hhClosed: 'Hi-hat', hhOpen: 'Open hat',
  tomHigh: 'High tom', tomMid: 'Mid tom', tomFloor: 'Floor tom',
  crashLeft: 'Crash L', crashRight: 'Crash R', ride: 'Ride', rideBell: 'Bell',
};
