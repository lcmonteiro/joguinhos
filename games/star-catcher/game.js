(function () {
  // Star Catcher: move the basket, catch stars, dodge rocks.
  const {
    createCanvas, startLoop, createKeyboard, createPointer,
    overlaps, random, clamp, storage,
  } = window.Engine;

  const WIDTH = 480;
  const HEIGHT = 640;
  const START_LIVES = 3;

  const { canvas, ctx } = createCanvas(document.getElementById('game'), WIDTH, HEIGHT);
  const keys = createKeyboard();
  const pointer = createPointer(canvas, WIDTH, HEIGHT);
  const save = storage('star-catcher');

  let state; // 'title' | 'playing' | 'over'
  let basket, items, score, lives, spawnTimer, elapsed, best;

  function reset() {
    basket = { x: WIDTH / 2 - 40, y: HEIGHT - 50, w: 80, h: 20, speed: 380 };
    items = [];
    score = 0;
    lives = START_LIVES;
    spawnTimer = 0;
    elapsed = 0;
    best = save.get('best');
  }

  function spawnItem() {
    const isRock = Math.random() < Math.min(0.15 + elapsed / 120, 0.4);
    const size = isRock ? 26 : 22;
    items.push({
      kind: isRock ? 'rock' : 'star',
      x: random(0, WIDTH - size),
      y: -size,
      w: size,
      h: size,
      speed: random(140, 220) + elapsed * 4,
    });
  }

  function update(dt) {
    const startPressed = keys.wasPressed(' ', 'Enter') || pointer.state.clicked;

    if (state !== 'playing') {
      if (startPressed) { reset(); state = 'playing'; }
    } else {
      elapsed += dt;

      // Move basket with keys, or follow the pointer when it is down.
      if (keys.isDown('ArrowLeft', 'a')) basket.x -= basket.speed * dt;
      if (keys.isDown('ArrowRight', 'd')) basket.x += basket.speed * dt;
      if (pointer.state.isDown && pointer.state.x !== null) basket.x = pointer.state.x - basket.w / 2;
      basket.x = clamp(basket.x, 0, WIDTH - basket.w);

      // Spawn faster as time goes on.
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnItem();
        spawnTimer = Math.max(0.25, 0.9 - elapsed / 60);
      }

      for (const item of items) {
        item.y += item.speed * dt;
        if (overlaps(item, basket)) {
          item.done = true;
          if (item.kind === 'star') score += 1;
          else lives -= 1;
        } else if (item.y > HEIGHT) {
          item.done = true;
          if (item.kind === 'star') lives -= 1;
        }
      }
      items = items.filter((i) => !i.done);

      if (lives <= 0) {
        state = 'over';
        if (score > best) { best = score; save.set('best', best); }
      }
    }

    keys.endFrame();
    pointer.endFrame();
  }

  function drawStar(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const radius = i % 2 === 0 ? r : r * 0.45;
      ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffcc33';
    ctx.fill();
  }

  function drawText(text, y, size = 24, color = '#f2f2f7') {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(text, WIDTH / 2, y);
  }

  function draw() {
    ctx.fillStyle = '#0b0b1a';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    if (state === 'title') {
      drawStar(WIDTH / 2, HEIGHT / 2 - 90, 40);
      drawText('Star Catcher', HEIGHT / 2, 40, '#ffcc33');
      drawText('Press Space or tap to start', HEIGHT / 2 + 50, 20);
      drawText(`Best: ${best}`, HEIGHT / 2 + 90, 18, '#a0a0b8');
      return;
    }

    for (const item of items) {
      if (item.kind === 'star') {
        drawStar(item.x + item.w / 2, item.y + item.h / 2, item.w / 2);
      } else {
        ctx.fillStyle = '#7a6a5a';
        ctx.beginPath();
        ctx.arc(item.x + item.w / 2, item.y + item.h / 2, item.w / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = '#4fc3f7';
    ctx.fillRect(basket.x, basket.y, basket.w, basket.h);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f2f2f7';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`Score: ${score}`, 16, 32);
    ctx.textAlign = 'right';
    ctx.fillText('❤'.repeat(lives), WIDTH - 16, 32);

    if (state === 'over') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawText('Game Over', HEIGHT / 2 - 20, 40, '#ff6b6b');
      drawText(`Score: ${score}   Best: ${best}`, HEIGHT / 2 + 25, 20);
      drawText('Press Space or tap to play again', HEIGHT / 2 + 65, 18, '#a0a0b8');
    }
  }

  reset();
  state = 'title';
  startLoop({ update, draw });
})();
