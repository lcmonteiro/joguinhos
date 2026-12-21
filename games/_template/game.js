(function () {
  // Starting point for a new game. Copy this folder to games/<your-game-id>/.
  const { createCanvas, startLoop, createKeyboard, clamp } = window.Engine;

  const WIDTH = 480;
  const HEIGHT = 360;

  const { ctx } = createCanvas(document.getElementById('game'), WIDTH, HEIGHT);
  const keys = createKeyboard();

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
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#ffcc33';
    ctx.fillRect(player.x, player.y, player.size, player.size);
  }

  startLoop({ update, draw });
})();
