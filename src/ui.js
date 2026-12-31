import { KITS, PIECES, DEFAULT_KEYS, LABELS } from './layout.js';

const KIT_NAMES = { rock: 'Rock', metal: 'Metal', jazz: 'Jazz' };

// Physical row and column of each key, so that key caps are always listed in keyboard order.
const KEY_POS = {
  Backquote: [0, -1], Digit1: [0, 0], Digit2: [0, 1], Digit3: [0, 2], Digit4: [0, 3],
  Digit5: [0, 4], Digit6: [0, 5], Digit7: [0, 6], Digit8: [0, 7], Digit9: [0, 8],
  Digit0: [0, 9], Minus: [0, 10], Equal: [0, 11],
  KeyQ: [0, 0], KeyW: [0, 1], KeyE: [0, 2], KeyR: [0, 3], KeyT: [0, 4],
  KeyY: [0, 5], KeyU: [0, 6], KeyI: [0, 7], KeyO: [0, 8], KeyP: [0, 9],
  BracketLeft: [0, 10], BracketRight: [0, 11], Backslash: [0, 12],
  KeyA: [1, 0], KeyS: [1, 1], KeyD: [1, 2], KeyF: [1, 3], KeyG: [1, 4],
  KeyH: [1, 5], KeyJ: [1, 6], KeyK: [1, 7], KeyL: [1, 8], Semicolon: [1, 9], Quote: [1, 10],
  KeyZ: [2, 0], KeyX: [2, 1], KeyC: [2, 2], KeyV: [2, 3], KeyB: [2, 4],
  KeyN: [2, 5], KeyM: [2, 6], Comma: [2, 7], Period: [2, 8], Slash: [2, 9],
  Space: [2, 5.5],
};

const CODE_LABELS = {
  Space: 'Space', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  Backquote: '`', Enter: 'Enter', Tab: 'Tab', Backspace: 'Bksp',
  ShiftLeft: 'LShift', ShiftRight: 'RShift',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

const IGNORED_REMAP_CODES = new Set([
  'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
  'CapsLock', 'Tab',
]);

const IGNORED_START_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgIcon(pathD) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'td-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathD);
  svg.appendChild(path);
  return svg;
}

const ICON_VOL = 'M2 6h3.2L9 2.8v10.4L5.2 10H2V6zm9.2-.9a4.5 4.5 0 0 1 0 5.8l-1-1a3.1 3.1 0 0 0 0-3.8l1-1zm2.1-2.1a7.4 7.4 0 0 1 0 10l-1-1a6 6 0 0 0 0-8l1-1z';

function formatCode(code) {
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return 'N' + code.slice(6);
  return code;
}

function keyOrder(code) {
  return KEY_POS[code] || [2, 10];
}

export function createUI(root, handlers = {}) {
  let currentKit = KITS[0];
  let started = false;
  let ready = false;
  let labelsVisible = true;
  let remapOpen = false;
  let remappingPiece = null;
  let currentKeys = DEFAULT_KEYS;

  root.dataset.kit = currentKit;
  root.dataset.ready = 'false';

  const ui = el('div', 'td-ui');

  // ---------------------------------------------------------------------------
  // Start screen
  // ---------------------------------------------------------------------------
  const startScreen = el('div', 'td-start');
  startScreen.setAttribute('role', 'dialog');
  startScreen.setAttribute('aria-modal', 'true');
  startScreen.setAttribute('aria-label', 'Start TapDrums');

  const heroTitle = el('h1', 'td-title', 'TapDrums');
  const tagline = el('p', 'td-tagline', 'Your keyboard is a drum kit.');
  const startBtn = el('button', 'td-start-btn', 'Start playing');
  startBtn.type = 'button';
  const note = el('p', 'td-headphone-note', 'Headphones on. Wired ones: Bluetooth adds lag.');

  // The bar and the button share one place: the button takes over when everything is loaded.
  const progress = el('div', 'td-progress');
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', 'Loading');
  const progressFill = el('div', 'td-progress-fill');
  progress.append(progressFill);
  const launch = el('div', 'td-launch');
  launch.append(progress, startBtn);

  startScreen.append(heroTitle, tagline, launch, note);

  function startApp() {
    if (started || !ready) return;
    started = true;
    startBtn.blur();
    window.removeEventListener('keydown', onStartKeydown);
    startScreen.classList.add('is-hidden');
    startScreen.setAttribute('aria-hidden', 'true');
    startScreen.inert = true;
    ui.classList.add('is-started');
    hud.inert = false;
    hud.removeAttribute('aria-hidden');

    const hide = () => startScreen.classList.add('is-gone');
    startScreen.addEventListener('transitionend', hide, { once: true });
    setTimeout(hide, 240);

    handlers?.onStart?.();
  }

  startBtn.addEventListener('click', () => {
    startBtn.blur();
    startApp();
  });

  function onStartKeydown(e) {
    if (started || !ready) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (IGNORED_START_KEYS.has(e.key)) return;
    e.preventDefault();
    startApp();
  }

  window.addEventListener('keydown', onStartKeydown);

  // ---------------------------------------------------------------------------
  // Main HUD
  // ---------------------------------------------------------------------------
  const hud = el('div', 'td-hud');
  hud.setAttribute('aria-hidden', 'true');
  hud.inert = true;

  // Top bar
  const topbar = el('header', 'td-topbar');
  const brand = el('div', 'td-brand', 'TapDrums');

  const kitsNav = el('nav', 'td-kits');
  kitsNav.setAttribute('aria-label', 'Drum kit style');
  const kitButtons = Object.create(null);

  KITS.forEach((kit, index) => {
    const btn = el('button', 'td-kit-btn');
    btn.type = 'button';
    btn.dataset.style = kit;
    btn.setAttribute('aria-pressed', kit === currentKit ? 'true' : 'false');
    if (kit === currentKit) btn.classList.add('is-active');
    btn.append(
      el('span', null, KIT_NAMES[kit] || kit),
      el('span', 'td-kit-num', String(index + 1)),
    );
    btn.addEventListener('click', () => {
      btn.blur();
      setKit(kit);
      handlers?.onKit?.(kit);
    });
    kitButtons[kit] = btn;
    kitsNav.appendChild(btn);
  });

  // Top right controls
  const controls = el('div', 'td-controls');

  const volWrap = el('label', 'td-vol');
  volWrap.appendChild(svgIcon(ICON_VOL));
  const volSlider = el('input', 'td-vol-slider');
  volSlider.type = 'range';
  volSlider.min = '0';
  volSlider.max = '1';
  volSlider.step = '0.01';
  volSlider.value = '0.85';
  volSlider.setAttribute('aria-label', 'Volume');
  volSlider.style.setProperty('--vol', '85%');
  volSlider.addEventListener('input', () => {
    const v = Number(volSlider.value);
    volSlider.style.setProperty('--vol', Math.round(v * 100) + '%');
    handlers?.onVolume?.(v);
  });
  volSlider.addEventListener('pointerup', () => volSlider.blur());
  volSlider.addEventListener('change', () => volSlider.blur());
  volWrap.appendChild(volSlider);

  const labelsBtn = el('button', 'td-ctrl-btn td-labels-btn', 'Labels');
  labelsBtn.type = 'button';
  labelsBtn.setAttribute('aria-pressed', 'true');
  labelsBtn.setAttribute('aria-label', 'Toggle key labels');
  labelsBtn.addEventListener('click', () => {
    labelsBtn.blur();
    labelsVisible = !labelsVisible;
    labelsBtn.setAttribute('aria-pressed', String(labelsVisible));
    handlers?.onLabels?.(labelsVisible);
  });

  const keysBtn = el('button', 'td-ctrl-btn td-keys-btn', 'Keys');
  keysBtn.type = 'button';
  keysBtn.setAttribute('aria-expanded', 'false');
  keysBtn.setAttribute('aria-controls', 'td-remap-panel');
  keysBtn.addEventListener('click', () => {
    keysBtn.blur();
    setRemapOpen(!remapOpen);
  });

  controls.append(volWrap, labelsBtn, keysBtn);
  topbar.append(brand, kitsNav, controls);

  // ---------------------------------------------------------------------------
  // Remap right side sheet
  // ---------------------------------------------------------------------------
  const remapPanel = el('aside', 'td-remap');
  remapPanel.id = 'td-remap-panel';
  remapPanel.setAttribute('aria-label', 'Key bindings');
  remapPanel.hidden = true;

  const remapHead = el('div', 'td-remap-head');
  const remapTitle = el('h2', 'td-remap-title', 'Key bindings');
  const remapActions = el('div', 'td-remap-actions');

  const resetBtn = el('button', 'td-remap-reset', 'Reset');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    resetBtn.blur();
    stopRemap();
    handlers?.onResetKeys?.();
  });

  const closeBtn = el('button', 'td-remap-close', '\u00d7');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close key bindings');
  closeBtn.addEventListener('click', () => {
    closeBtn.blur();
    setRemapOpen(false);
  });

  remapActions.append(resetBtn, closeBtn);
  remapHead.append(remapTitle, remapActions);

  const remapList = el('div', 'td-remap-list');
  const remapRows = Object.create(null);

  for (const piece of PIECES) {
    const row = el('button', 'td-remap-row');
    row.type = 'button';
    row.setAttribute('aria-pressed', 'false');
    const nameEl = el('span', 'td-remap-piece', LABELS[piece] || piece);
    const capsEl = el('span', 'td-remap-caps');
    row.append(nameEl, capsEl);
    row.addEventListener('click', () => {
      row.blur();
      if (remappingPiece === piece) {
        stopRemap();
      } else {
        startRemap(piece);
      }
    });
    remapRows[piece] = { row, capsEl };
    remapList.appendChild(row);
  }

  const remapFoot = el('div', 'td-remap-foot', 'Click a piece, then press a key.');
  remapPanel.append(remapHead, remapList, remapFoot);

  function renderRemapRow(piece, codes) {
    const entry = remapRows[piece];
    if (!entry) return;
    const { row, capsEl } = entry;
    capsEl.textContent = '';

    if (remappingPiece === piece) {
      row.classList.add('is-listening');
      row.setAttribute('aria-pressed', 'true');
      capsEl.appendChild(el('span', 'td-remap-prompt', 'Press a key\u2026'));
      return;
    }

    row.classList.remove('is-listening');
    row.setAttribute('aria-pressed', 'false');
    if (!codes || codes.length === 0) {
      capsEl.appendChild(el('span', 'td-kbd', '\u2014'));
      return;
    }
    for (const code of codes) {
      capsEl.appendChild(el('kbd', 'td-kbd', formatCode(code)));
    }
  }

  function codesForPiece(piece) {
    const list = [];
    for (const code of Object.keys(currentKeys)) {
      const binding = currentKeys[code];
      if (binding && binding[0] === piece) list.push(code);
    }
    list.sort((a, b) => {
      const pa = keyOrder(a);
      const pb = keyOrder(b);
      return pa[0] - pb[0] || pa[1] - pb[1];
    });
    return list;
  }

  function onRemapKeydown(e) {
    if (!remappingPiece) return;
    if (e.repeat) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopRemap();
      return;
    }
    if (IGNORED_REMAP_CODES.has(e.code)) return;
    e.preventDefault();
    e.stopPropagation();
    const piece = remappingPiece;
    stopRemap();
    handlers?.onRemap?.(piece, e.code);
  }

  function onPanelEscape(e) {
    if (e.code === 'Escape' && remapOpen && !remappingPiece) {
      e.preventDefault();
      setRemapOpen(false);
    }
  }

  function startRemap(piece) {
    if (remappingPiece && remappingPiece !== piece) {
      const prev = remappingPiece;
      remappingPiece = null;
      renderRemapRow(prev, codesForPiece(prev));
    }
    remappingPiece = piece;
    renderRemapRow(piece, codesForPiece(piece));
    remapFoot.textContent = 'Press any key to bind \u00b7 Esc to cancel';
    window.addEventListener('keydown', onRemapKeydown, { capture: true });
  }

  function stopRemap() {
    if (!remappingPiece) return;
    const prev = remappingPiece;
    remappingPiece = null;
    window.removeEventListener('keydown', onRemapKeydown, { capture: true });
    renderRemapRow(prev, codesForPiece(prev));
    remapFoot.textContent = 'Click a piece, then press a key.';
  }

  function setRemapOpen(open) {
    if (remapOpen === open) return;
    remapOpen = open;
    remapPanel.hidden = !open;
    keysBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      window.addEventListener('keydown', onPanelEscape);
    } else {
      window.removeEventListener('keydown', onPanelEscape);
      stopRemap();
    }
  }

  // ---------------------------------------------------------------------------
  // Bottom left latency read-out
  // ---------------------------------------------------------------------------
  const statsEl = el('div', 'td-stats');
  statsEl.setAttribute('role', 'status');
  statsEl.setAttribute('aria-live', 'off');

  const inputVal = el('span', 'td-stat-val', '\u2014');
  const outputVal = el('span', 'td-stat-val', '\u2014');
  const fpsVal = el('span', 'td-stat-val', '\u2014');

  const statDetail = el('span', 'td-stat-detail');
  statDetail.append(
    el('span', 'td-stat-lbl', 'input '),
    inputVal,
    el('span', null, ' ms \u00b7 '),
  );

  const statMain = el('span', 'td-stat-main');
  statMain.append(
    el('span', 'td-stat-lbl', 'output '),
    outputVal,
    el('span', null, ' ms'),
  );

  const statFps = el('span', 'td-stat-fps');
  statFps.append(
    el('span', null, ' \u00b7 '),
    fpsVal,
    el('span', null, ' fps'),
  );

  statsEl.append(statDetail, statMain, statFps);

  let prevInput = '';
  let prevOutput = '';
  let prevFps = '';

  hud.append(topbar, remapPanel, statsEl);
  ui.append(hud, startScreen);
  root.appendChild(ui);

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  function setKit(name) {
    if (!name) return;
    currentKit = name;
    root.dataset.kit = name;
    for (const kit of KITS) {
      const btn = kitButtons[kit];
      if (!btn) continue;
      const active = kit === name;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function setKeys(keysMap) {
    currentKeys = keysMap;
    for (const piece of PIECES) renderRemapRow(piece, codesForPiece(piece));
  }

  function setStats(stats) {
    if (!stats) return;
    const { inputMs, outputMs, fps } = stats;
    const inStr = Number.isFinite(inputMs) ? inputMs.toFixed(1) : '\u2014';
    const outStr = Number.isFinite(outputMs) ? outputMs.toFixed(1) : '\u2014';
    const fpsStr = Number.isFinite(fps) ? String(Math.round(fps)) : '\u2014';

    if (inStr !== prevInput) {
      prevInput = inStr;
      inputVal.textContent = inStr;
    }
    if (outStr !== prevOutput) {
      prevOutput = outStr;
      outputVal.textContent = outStr;
    }
    if (fpsStr !== prevFps) {
      prevFps = fpsStr;
      fpsVal.textContent = fpsStr;
    }
  }

  function setReady(isReady) {
    ready = Boolean(isReady);
    root.dataset.ready = ready ? 'true' : 'false';
    startBtn.disabled = !ready;
  }

  /** @param {number} part loaded so far, 0 to 1 */
  function setProgress(part) {
    progress.setAttribute('aria-valuenow', Math.round(part * 100));
    progressFill.style.transform = `scaleX(${part})`;
  }

  setKeys(DEFAULT_KEYS);

  return {
    setKit,
    setKeys,
    setStats,
    setReady,
    setProgress,
    get remapping() {
      return remappingPiece;
    },
    stopRemap,
  };
}
