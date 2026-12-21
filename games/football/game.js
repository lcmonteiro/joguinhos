(function () {
  // Football: 3 vs 3 on a top-down pitch drawn with simple shapes.
  // You control the blue player closest to the ball (marked with a ring).
  const {
    createCanvas, startLoop, createKeyboard, createPointer, clamp, random, storage,
  } = window.Engine;

  const WIDTH = 800;
  const HEIGHT = 520;
  const MATCH_SECONDS = 120;

  // Pitch rectangle (the lines). Goals sit outside it on the left and right.
  const FIELD = { left: 50, right: 750, top: 60, bottom: 490 };
  FIELD.cx = (FIELD.left + FIELD.right) / 2;
  FIELD.cy = (FIELD.top + FIELD.bottom) / 2;
  const GOAL_HALF = 60; // half the goal mouth height
  const GOAL_DEPTH = 28;

  const PLAYER_R = 14;
  const BALL_R = 7;
  const REACH = PLAYER_R + BALL_R + 8; // how close you must be to kick
  const BALL_FRICTION = 1.3;
  const MAX_BALL_SPEED = 720;

  const COLORS = {
    blue: '#4fc3f7', blueDark: '#1e88c8',
    red: '#ff6b6b', redDark: '#c83a3a',
    keeperBlue: '#b3e5fc', keeperRed: '#ffcdd2',
  };

  const { canvas, ctx } = createCanvas(document.getElementById('game'), WIDTH, HEIGHT);
  const keys = createKeyboard();
  const pointer = createPointer(canvas, WIDTH, HEIGHT);
  const save = storage('football');

  let state; // 'title' | 'kickoff' | 'playing' | 'goal' | 'over'
  let stateTimer, clock, score, ball, players, controlled, charge, kickoffTeam, lastScorer, wins;

  // Blue attacks to the right (+1), red attacks to the left (-1).
  const teams = {
    blue: { dir: 1, color: COLORS.blue, dark: COLORS.blueDark, keeper: COLORS.keeperBlue },
    red: { dir: -1, color: COLORS.red, dark: COLORS.redDark, keeper: COLORS.keeperRed },
  };

  function makePlayer(team, role, homeX, homeY) {
    return {
      team, role, homeX, homeY,
      x: homeX, y: homeY, vx: 0, vy: 0,
      speed: role === 'keeper' ? 115 : team === 'blue' ? 195 : 175,
      kickCooldown: 0,
    };
  }

  function createPlayers() {
    const w = FIELD.right - FIELD.left;
    return [
      makePlayer('blue', 'keeper', FIELD.left + 22, FIELD.cy),
      makePlayer('blue', 'attacker', FIELD.left + w * 0.38, FIELD.cy - 70),
      makePlayer('blue', 'defender', FIELD.left + w * 0.25, FIELD.cy + 80),
      makePlayer('red', 'keeper', FIELD.right - 22, FIELD.cy),
      makePlayer('red', 'attacker', FIELD.right - w * 0.38, FIELD.cy + 70),
      makePlayer('red', 'defender', FIELD.right - w * 0.25, FIELD.cy - 80),
    ];
  }

  function resetPositions() {
    for (const p of players) {
      p.x = p.homeX; p.y = p.homeY; p.vx = 0; p.vy = 0; p.kickCooldown = 0;
    }
    // The team taking the kickoff starts with its attacker next to the ball.
    const taker = players.find((p) => p.team === kickoffTeam && p.role === 'attacker');
    taker.x = FIELD.cx - teams[kickoffTeam].dir * (PLAYER_R + BALL_R + 4);
    taker.y = FIELD.cy;
    ball = { x: FIELD.cx, y: FIELD.cy, vx: 0, vy: 0 };
    controlled = players.find((p) => p.team === 'blue' && p.role === 'attacker');
    charge = null;
  }

  function newMatch() {
    players = createPlayers();
    score = { blue: 0, red: 0 };
    clock = MATCH_SECONDS;
    kickoffTeam = 'blue';
    lastScorer = null;
    resetPositions();
    state = 'kickoff';
    stateTimer = 1.2;
  }

  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

  function goalCenter(team) {
    // The goal a team is attacking.
    return { x: teams[team].dir > 0 ? FIELD.right + 4 : FIELD.left - 4, y: FIELD.cy };
  }

  function kick(p, dx, dy, power) {
    const len = Math.hypot(dx, dy) || 1;
    ball.vx = (dx / len) * power;
    ball.vy = (dy / len) * power;
    p.kickCooldown = 0.3;
  }

  function moveToward(p, tx, ty, speedScale = 1) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 3) { p.vx = 0; p.vy = 0; return; }
    const s = Math.min(p.speed * speedScale, d * 8); // ease in when close
    p.vx = (dx / d) * s;
    p.vy = (dy / d) * s;
  }

  // --- Computer players -----------------------------------------------------

  function aiKeeper(p) {
    const dir = teams[p.team].dir;
    const goalX = dir > 0 ? FIELD.left : FIELD.right;
    // Keepers cover the middle of the goal; the corners stay open for good shots.
    const ty = clamp(ball.y, FIELD.cy - GOAL_HALF * 0.3, FIELD.cy + GOAL_HALF * 0.3);
    const ballNear = Math.abs(ball.x - goalX) < 130 && dist(p.x, p.y, ball.x, ball.y) < 60 && Math.hypot(ball.vx, ball.vy) < 250;
    if (ballNear) {
      moveToward(p, ball.x, ball.y);
    } else {
      moveToward(p, goalX + dir * 22, ty);
    }
    // Keepers only clear the ball they actually touch, so fast shots can beat them.
    if (p.kickCooldown <= 0 && dist(p.x, p.y, ball.x, ball.y) < PLAYER_R + BALL_R + 3) {
      kick(p, dir, random(-0.6, 0.6), 520); // clear it up the field
    }
  }

  function aiChaser(p) {
    const goal = goalCenter(p.team);
    const gdx = goal.x - ball.x;
    const gdy = goal.y - ball.y;
    const gl = Math.hypot(gdx, gdy) || 1;
    const ux = gdx / gl;
    const uy = gdy / gl;

    // Stand just behind the ball, on the far side from the goal we attack.
    let tx = ball.x - ux * (PLAYER_R + BALL_R);
    let ty = ball.y - uy * (PLAYER_R + BALL_R);
    const ahead = (p.x - ball.x) * ux + (p.y - ball.y) * uy;
    if (ahead > PLAYER_R * 0.5) {
      // We are between the ball and the goal: loop around the side.
      const px = -uy;
      const py = ux;
      const side = (p.x - ball.x) * px + (p.y - ball.y) * py < 0 ? -1 : 1;
      tx = ball.x - ux * 30 + px * side * 34;
      ty = ball.y - uy * 30 + py * side * 34;
    }
    moveToward(p, tx, ty);

    const d = dist(p.x, p.y, ball.x, ball.y);
    if (p.kickCooldown <= 0 && d < REACH && ahead < 10) {
      const close = gl < 300;
      const aimY = goal.y + random(-GOAL_HALF * 0.7, GOAL_HALF * 0.7);
      kick(p, goal.x - ball.x, aimY - ball.y, close ? 560 : 420);
    }
  }

  function aiSupport(p) {
    // Hold a spot between home and the ball so the team keeps its shape.
    const dir = teams[p.team].dir;
    const forward = p.role === 'attacker' ? 90 : -40;
    const tx = clamp(p.homeX * 0.45 + ball.x * 0.55 + dir * forward, FIELD.left + 40, FIELD.right - 40);
    const ty = clamp(p.homeY * 0.6 + ball.y * 0.4, FIELD.top + 20, FIELD.bottom - 20);
    moveToward(p, tx, ty, 0.8);
  }

  function updateAI(team, skip) {
    const field = players.filter((p) => p.team === team && p.role !== 'keeper' && p !== skip);
    // The field player closest to the ball goes for it; the rest support.
    let chaser = null;
    let best = Infinity;
    for (const p of field) {
      const d = dist(p.x, p.y, ball.x, ball.y);
      if (d < best) { best = d; chaser = p; }
    }
    // If the human is already closest, the blue teammate stays in support.
    if (skip && dist(skip.x, skip.y, ball.x, ball.y) < best) chaser = null;
    for (const p of players.filter((q) => q.team === team && q !== skip)) {
      if (p.role === 'keeper') aiKeeper(p);
      else if (p === chaser) aiChaser(p);
      else aiSupport(p);
    }
  }

  // --- Human player ---------------------------------------------------------

  function pickControlled() {
    const blues = players.filter((p) => p.team === 'blue' && p.role !== 'keeper');
    const d = (p) => dist(p.x, p.y, ball.x, ball.y);
    for (const p of blues) {
      if (p !== controlled && d(p) + 40 < d(controlled)) controlled = p;
    }
  }

  function updateHuman(dt) {
    const p = controlled;
    let ix = 0;
    let iy = 0;
    if (keys.isDown('ArrowLeft', 'a', 'A')) ix -= 1;
    if (keys.isDown('ArrowRight', 'd', 'D')) ix += 1;
    if (keys.isDown('ArrowUp', 'w', 'W')) iy -= 1;
    if (keys.isDown('ArrowDown', 's', 'S')) iy += 1;

    const ps = pointer.state;
    const near = dist(p.x, p.y, ball.x, ball.y) < REACH;

    if (ps.clicked && near && p.kickCooldown <= 0) {
      kick(p, ps.x - ball.x, ps.y - ball.y, 520); // tap near the ball: kick toward the tap
    } else if (ps.isDown && ps.x !== null && !ix && !iy) {
      moveToward(p, ps.x, ps.y);
    } else {
      const len = Math.hypot(ix, iy) || 1;
      p.vx = (ix / len) * p.speed;
      p.vy = (iy / len) * p.speed;
      if (ix || iy) p.facing = { x: ix / len, y: iy / len };
    }

    // Space: hold to charge, release to kick.
    if (keys.isDown(' ')) {
      charge = Math.min((charge ?? 0) + dt, 0.7);
    } else if (charge !== null) {
      if (near && p.kickCooldown <= 0) {
        // No direction: shoot at the goal. Near the goal, up or down aims at that corner.
        // Anywhere else the kick follows the direction you are pressing.
        const goal = goalCenter('blue');
        const nearGoal = ball.x > FIELD.right - 260 && ix >= 0;
        let aim = { x: ix, y: iy };
        if (!ix && !iy) aim = { x: goal.x - ball.x, y: goal.y - ball.y };
        else if (nearGoal) aim = { x: goal.x - ball.x, y: goal.y + iy * (GOAL_HALF - 10) - ball.y };
        kick(p, aim.x, aim.y, 300 + (charge / 0.7) * 400);
      }
      charge = null;
    }
  }

  // --- Physics --------------------------------------------------------------

  function updatePlayers(dt) {
    for (const p of players) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.kickCooldown -= dt;
      if (p.role === 'keeper') {
        const dir = teams[p.team].dir;
        const goalX = dir > 0 ? FIELD.left : FIELD.right;
        const lo = Math.min(goalX, goalX + dir * 110);
        const hi = Math.max(goalX, goalX + dir * 110);
        p.x = clamp(p.x, lo, hi); // keepers stay in their penalty box
        p.y = clamp(p.y, FIELD.cy - 110, FIELD.cy + 110);
      }
      p.x = clamp(p.x, FIELD.left + PLAYER_R, FIELD.right - PLAYER_R);
      p.y = clamp(p.y, FIELD.top + PLAYER_R, FIELD.bottom - PLAYER_R);
    }

    // Push overlapping players apart.
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i];
        const b = players[j];
        const d = dist(a.x, a.y, b.x, b.y);
        const min = PLAYER_R * 2;
        if (d > 0 && d < min) {
          const push = (min - d) / 2;
          const nx = (b.x - a.x) / d;
          const ny = (b.y - a.y) / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
        }
      }
    }
  }

  function updateBall(dt) {
    // Players dribble the ball by running into it.
    for (const p of players) {
      const d = dist(p.x, p.y, ball.x, ball.y);
      const min = PLAYER_R + BALL_R;
      if (d > 0 && d < min) {
        const nx = (ball.x - p.x) / d;
        const ny = (ball.y - p.y) / d;
        ball.x = p.x + nx * min;
        ball.y = p.y + ny * min;
        const approach = p.vx * nx + p.vy * ny - (ball.vx * nx + ball.vy * ny);
        if (approach > 0) {
          ball.vx += nx * (approach * 1.15 + 15);
          ball.vy += ny * (approach * 1.15 + 15);
        }
      }
    }

    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > MAX_BALL_SPEED) {
      ball.vx *= MAX_BALL_SPEED / speed;
      ball.vy *= MAX_BALL_SPEED / speed;
    }
    const f = Math.max(0, 1 - BALL_FRICTION * dt);
    ball.vx *= f;
    ball.vy *= f;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    const inMouth = Math.abs(ball.y - FIELD.cy) < GOAL_HALF - BALL_R;

    // Goals: the whole ball has to cross the line inside the mouth.
    if (inMouth && ball.x < FIELD.left - BALL_R) return scored('red');
    if (inMouth && ball.x > FIELD.right + BALL_R) return scored('blue');

    // Bounce off the side lines, and off the end lines outside the goal.
    if (ball.y < FIELD.top + BALL_R) { ball.y = FIELD.top + BALL_R; ball.vy = Math.abs(ball.vy) * 0.7; }
    if (ball.y > FIELD.bottom - BALL_R) { ball.y = FIELD.bottom - BALL_R; ball.vy = -Math.abs(ball.vy) * 0.7; }
    if (!inMouth) {
      if (ball.x < FIELD.left + BALL_R) { ball.x = FIELD.left + BALL_R; ball.vx = Math.abs(ball.vx) * 0.7; }
      if (ball.x > FIELD.right - BALL_R) { ball.x = FIELD.right - BALL_R; ball.vx = -Math.abs(ball.vx) * 0.7; }
    } else {
      // Inside the goal mouth: keep the ball from leaving through the goal posts.
      ball.y = clamp(ball.y, FIELD.cy - GOAL_HALF + BALL_R, FIELD.cy + GOAL_HALF - BALL_R);
    }
    return null;
  }

  function scored(team) {
    score[team] += 1;
    lastScorer = team;
    kickoffTeam = team === 'blue' ? 'red' : 'blue';
    state = 'goal';
    stateTimer = 1.8;
    charge = null;
  }

  function endMatch() {
    state = 'over';
    wins = save.get('wins');
    if (score.blue > score.red) { wins += 1; save.set('wins', wins); }
  }

  // --- Loop -----------------------------------------------------------------

  function update(dt) {
    const startPressed = keys.wasPressed(' ', 'Enter') || pointer.state.clicked;

    if (state === 'title' || state === 'over') {
      if (startPressed) newMatch();
    } else if (state === 'kickoff') {
      stateTimer -= dt;
      if (stateTimer <= 0) state = 'playing';
    } else if (state === 'goal') {
      // Let the ball roll into the net while the celebration shows.
      const f = Math.max(0, 1 - 4 * dt);
      ball.vx *= f; ball.vy *= f;
      ball.x = clamp(ball.x + ball.vx * dt, FIELD.left - GOAL_DEPTH + BALL_R, FIELD.right + GOAL_DEPTH - BALL_R);
      ball.y += ball.vy * dt;
      stateTimer -= dt;
      if (stateTimer <= 0) {
        if (clock <= 0) endMatch();
        else { resetPositions(); state = 'kickoff'; stateTimer = 1.2; }
      }
    } else if (state === 'playing') {
      clock -= dt;
      pickControlled();
      updateHuman(dt);
      updateAI('blue', controlled);
      updateAI('red', null);
      updatePlayers(dt);
      updateBall(dt);
      if (state === 'playing' && clock <= 0) { clock = 0; endMatch(); }
    }

    keys.endFrame();
    pointer.endFrame();
  }

  // --- Drawing --------------------------------------------------------------

  function drawPitch() {
    // Grass stripes.
    const stripes = 10;
    const sw = (FIELD.right - FIELD.left) / stripes;
    ctx.fillStyle = '#2e7d32';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 ? '#388e3c' : '#33873a';
      ctx.fillRect(FIELD.left + i * sw, FIELD.top, sw, FIELD.bottom - FIELD.top);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    const { left, right, top, bottom, cx, cy } = FIELD;
    ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, bottom); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 60, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();

    // Penalty and goal areas, penalty spots and arcs.
    for (const side of [-1, 1]) {
      const x = side < 0 ? left : right;
      const boxW = 110;
      const boxH = 220;
      const smallW = 40;
      const smallH = 120;
      ctx.strokeRect(side < 0 ? x : x - boxW, cy - boxH / 2, boxW, boxH);
      ctx.strokeRect(side < 0 ? x : x - smallW, cy - smallH / 2, smallW, smallH);
      const spotX = x - side * 80;
      ctx.beginPath(); ctx.arc(spotX, cy, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      const a = Math.acos(30 / 50);
      if (side < 0) ctx.arc(spotX, cy, 50, -a, a);
      else ctx.arc(spotX, cy, 50, Math.PI - a, Math.PI + a);
      ctx.stroke();
    }

    // Goals: a net rectangle behind each end line.
    for (const side of [-1, 1]) {
      const x = side < 0 ? left - GOAL_DEPTH : right;
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x, cy - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (let gy = cy - GOAL_HALF + 10; gy < cy + GOAL_HALF; gy += 10) {
        ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + GOAL_DEPTH, gy); ctx.stroke();
      }
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, cy - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
    }
  }

  function drawPlayer(p) {
    const t = teams[p.team];
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(p.x + 3, p.y + 4, PLAYER_R, PLAYER_R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    // Body: a circle, keepers get a square.
    ctx.fillStyle = p.role === 'keeper' ? t.keeper : t.color;
    ctx.strokeStyle = t.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (p.role === 'keeper') ctx.rect(p.x - PLAYER_R + 1, p.y - PLAYER_R + 1, PLAYER_R * 2 - 2, PLAYER_R * 2 - 2);
    else ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // A small triangle shows which way the team attacks.
    ctx.fillStyle = t.dark;
    ctx.beginPath();
    ctx.moveTo(p.x + t.dir * 8, p.y);
    ctx.lineTo(p.x - t.dir * 3, p.y - 5);
    ctx.lineTo(p.x - t.dir * 3, p.y + 5);
    ctx.closePath();
    ctx.fill();

    if (p === controlled && state !== 'title') {
      ctx.strokeStyle = '#ffcc33';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 6, 0, Math.PI * 2); ctx.stroke();
      if (charge !== null) {
        const w = 34;
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(p.x - w / 2, p.y - PLAYER_R - 16, w, 6);
        ctx.fillStyle = '#ffcc33';
        ctx.fillRect(p.x - w / 2, p.y - PLAYER_R - 16, w * (charge / 0.7), 6);
      }
    }
  }

  function drawBall() {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.arc(ball.x + 2, ball.y + 3, BALL_R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(ball.x, ball.y, 2.5, 0, Math.PI * 2); ctx.fill();
  }

  function drawText(text, x, y, size = 24, color = '#f2f2f7', align = 'center') {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  }

  function drawHud() {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(WIDTH / 2 - 130, 10, 260, 38);
    drawText(`${score.blue}`, WIDTH / 2 - 60, 38, 26, COLORS.blue);
    drawText(`${score.red}`, WIDTH / 2 + 60, 38, 26, COLORS.red);
    const s = Math.ceil(Math.max(clock, 0));
    drawText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, WIDTH / 2, 36, 20);
    drawText('YOU', 70, 38, 18, COLORS.blue, 'left');
    drawText('CPU', WIDTH - 70, 38, 18, COLORS.red, 'right');
  }

  function overlay(alpha = 0.55) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function draw() {
    drawPitch();
    for (const p of players) drawPlayer(p);
    drawBall();

    if (state === 'title') {
      overlay(0.6);
      drawText('Football', WIDTH / 2, HEIGHT / 2 - 40, 48, '#ffcc33');
      drawText('You are blue. Score in the right goal.', WIDTH / 2, HEIGHT / 2 + 5, 20);
      drawText('Press Space or tap to kick off', WIDTH / 2, HEIGHT / 2 + 45, 20);
      drawText(`Wins: ${wins}`, WIDTH / 2, HEIGHT / 2 + 85, 18, '#a0a0b8');
      return;
    }

    drawHud();

    if (state === 'kickoff') {
      drawText('Kick off!', WIDTH / 2, FIELD.top + 50, 28);
    } else if (state === 'goal') {
      const color = lastScorer === 'blue' ? COLORS.blue : COLORS.red;
      drawText('GOAL!', WIDTH / 2, HEIGHT / 2 - 10, 64, color);
      drawText(lastScorer === 'blue' ? 'You scored!' : 'The CPU scored.', WIDTH / 2, HEIGHT / 2 + 30, 20);
    } else if (state === 'over') {
      overlay(0.6);
      const result = score.blue > score.red ? 'You win!' : score.blue < score.red ? 'You lose' : 'Draw';
      const color = score.blue > score.red ? COLORS.blue : score.blue < score.red ? COLORS.red : '#f2f2f7';
      drawText('Full time', WIDTH / 2, HEIGHT / 2 - 60, 24, '#a0a0b8');
      drawText(result, WIDTH / 2, HEIGHT / 2 - 10, 48, color);
      drawText(`${score.blue} - ${score.red}   ·   Wins: ${wins}`, WIDTH / 2, HEIGHT / 2 + 30, 20);
      drawText('Press Space or tap to play again', WIDTH / 2, HEIGHT / 2 + 70, 18, '#a0a0b8');
    }
  }

  // Start on the title screen with the teams lined up.
  players = createPlayers();
  score = { blue: 0, red: 0 };
  clock = MATCH_SECONDS;
  kickoffTeam = 'blue';
  wins = save.get('wins');
  resetPositions();
  state = 'title';
  startLoop({ update, draw });

  // Small hook for automated tests; not used by the game itself.
  window.Football = { get state() { return { state, score, clock, ball, players, controlled }; } };
})();
