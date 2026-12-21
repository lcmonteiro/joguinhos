(function () {
  // Starting point for a new game. Copy this folder to games/<your-game-id>/.
  const { createCanvas, startLoop, createKeyboard, clamp } = window.Engine;

  const WIDTH = 480;
  const HEIGHT = 360;

  const { ctx } = createCanvas(document.getElementById('game'), WIDTH, HEIGHT);
  const keys = createKeyboard();

  // Colours for the site's light and dark mode. Theme.get() is 'light' or 'dark'
  // and is set from the launcher (see shared/theme.js); the loop redraws every
  // frame, so a change shows at once.
  const PALETTES = {
    dark: { bg: '#000', player: '#ffcc33' },
    light: { bg: '#fff', player: '#9a6700' },
  };

  const player = { x: WIDTH / 2, y: HEIGHT / 2, size: 24, speed: 200 };

  function update(dt) {
    if (keys.isDown('ArrowLeft', 'a')) player.x -= player.speed * dt;
    if (keys.isDown('ArrowRight', 'd')) player.x += player.speed * dt;
    if (keys.isDown('ArrowUp', 'w')) player.y -= player.speed * dt;
    if (keys.isDown('ArrowDown', 's')) player.y += player.speed * dt;
    player.x = clamp(player.x, 0, WIDTH - player.size);
    player.y = clamp(player.y, 0, HEIGHT - player.size);
    keys.endFrame();
  }

  function draw() {
    const colors = PALETTES[window.Theme.get()];
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = colors.player;
    ctx.fillRect(player.x, player.y, player.size, player.size);
  }

  startLoop({ update, draw });
})();
