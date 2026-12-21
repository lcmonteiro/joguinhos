// Tiny shared engine: game loop, keyboard/pointer input and canvas helpers.
// Loaded with a plain <script> tag (no modules), so pages work on any static host
// and even when opened straight from disk. Everything lives on window.Engine.

(function () {

  /**
   * Creates a canvas inside `parent` with a fixed logical size.
   * The canvas scales with CSS but always draws at width x height.
   */
  function createCanvas(parent, width, height) {
    const canvas = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    parent.appendChild(canvas);
    return { canvas, ctx, width, height };
  }

  /**
   * Runs update(dt) and draw() every frame. dt is in seconds.
   * Returns an object with stop() and isRunning().
   */
  function startLoop({ update, draw }) {
    let last = performance.now();
    let running = true;
    let frameId;

    function frame(now) {
      const dt = Math.min((now - last) / 1000, 0.1); // clamp after tab switches
      last = now;
      update(dt);
      draw();
      if (running) frameId = requestAnimationFrame(frame);
    }
    frameId = requestAnimationFrame(frame);

    return {
      stop() { running = false; cancelAnimationFrame(frameId); },
      isRunning: () => running,
    };
  }

  /**
   * Tracks which keys are held down and which were just pressed.
   * Call input.endFrame() at the end of each update.
   */
  function createKeyboard() {
    const down = new Set();
    const pressed = new Set();
    const gameKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '];

    window.addEventListener('keydown', (e) => {
      if (gameKeys.includes(e.key)) e.preventDefault();
      if (!down.has(e.key)) pressed.add(e.key);
      down.add(e.key);
    });
    window.addEventListener('keyup', (e) => down.delete(e.key));
    window.addEventListener('blur', () => down.clear());

    return {
      isDown: (...keys) => keys.some((k) => down.has(k)),
      wasPressed: (...keys) => keys.some((k) => pressed.has(k)),
      endFrame: () => pressed.clear(),
    };
  }

  /**
   * Tracks the pointer (mouse or touch) position in canvas coordinates.
   */
  function createPointer(canvas, width, height) {
    const state = { x: null, y: null, isDown: false, clicked: false };

    function toCanvas(e) {
      const rect = canvas.getBoundingClientRect();
      state.x = ((e.clientX - rect.left) / rect.width) * width;
      state.y = ((e.clientY - rect.top) / rect.height) * height;
    }
    canvas.addEventListener('pointermove', toCanvas);
    canvas.addEventListener('pointerdown', (e) => {
      toCanvas(e);
      state.isDown = true;
      state.clicked = true;
    });
    window.addEventListener('pointerup', () => { state.isDown = false; });

    return {
      state,
      endFrame: () => { state.clicked = false; },
    };
  }

  /** Axis-aligned rectangle overlap test. Objects need x, y, w, h. */
  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  const random = (min, max) => min + Math.random() * (max - min);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  /** Saves a number (e.g. a high score) in localStorage per game. */
  function storage(gameId) {
    const key = (name) => `joguinhos:${gameId}:${name}`;
    return {
      // localStorage can be missing or throw (private mode, sandboxed frames): fall back quietly.
      get: (name, fallback = 0) => {
        try { return Number(localStorage.getItem(key(name)) ?? fallback); } catch { return fallback; }
      },
      set: (name, value) => {
        try { localStorage.setItem(key(name), String(value)); } catch { /* not saved */ }
      },
    };
  }

  window.Engine = {
    createCanvas, startLoop, createKeyboard, createPointer,
    overlaps, random, clamp, storage,
  };
})();
