(function () {
  // Football field and game pieces drawn with simple shapes. No gameplay yet:
  // this draws one still scene, and exposes the drawing helpers on
  // window.FootballScene so a game can reuse them later.
  const { createCanvas } = window.Engine;

  // The pitch is laid out lengthwise (800 x 520) and drawn rotated 90 degrees,
  // so the canvas is portrait with the goals at the top and bottom.
  const WIDTH = 800; // pitch length
  const HEIGHT = 520; // pitch width

  // Pitch rectangle (the lines). Goals sit outside it on the left and right.
  const FIELD = { left: 50, right: 750, top: 40, bottom: 480 };
  FIELD.cx = (FIELD.left + FIELD.right) / 2;
  FIELD.cy = (FIELD.top + FIELD.bottom) / 2;
  const GOAL_HALF = 60; // half the goal mouth height
  const GOAL_DEPTH = 28;
  const PLAYER_R = 14;
  const BALL_R = 7;

  // Blue attacks to the right (+1), red attacks to the left (-1).
  const TEAMS = {
    blue: { dir: 1, color: '#4fc3f7', dark: '#1e88c8', keeper: '#b3e5fc' },
    red: { dir: -1, color: '#ff6b6b', dark: '#c83a3a', keeper: '#ffcdd2' },
  };

  const { ctx } = createCanvas(document.getElementById('game'), HEIGHT, WIDTH);

  /** Grass stripes, lines, centre circle, penalty and goal areas, corner arcs. */
  function drawField() {
    const { left, right, top, bottom, cx, cy } = FIELD;
    ctx.fillStyle = '#2e7d32';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const stripes = 10;
    const sw = (right - left) / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 ? '#388e3c' : '#33873a';
      ctx.fillRect(left + i * sw, top, sw, bottom - top);
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, bottom); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 60, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();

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
      const a = Math.acos(30 / 50);
      ctx.beginPath();
      if (side < 0) ctx.arc(spotX, cy, 50, -a, a);
      else ctx.arc(spotX, cy, 50, Math.PI - a, Math.PI + a);
      ctx.stroke();
    }

    // Corner arcs: a quarter circle in each corner.
    const q = Math.PI / 2;
    for (const [x, y, start] of [[left, top, 0], [right, top, q], [right, bottom, 2 * q], [left, bottom, 3 * q]]) {
      ctx.beginPath(); ctx.arc(x, y, 10, start, start + q); ctx.stroke();
    }
  }

  /** A goal: a net rectangle behind the end line. side is -1 (left) or 1 (right). */
  function drawGoal(side) {
    const x = side < 0 ? FIELD.left - GOAL_DEPTH : FIELD.right;
    const y = FIELD.cy - GOAL_HALF;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, y, GOAL_DEPTH, GOAL_HALF * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    for (let gy = y + 10; gy < y + GOAL_HALF * 2; gy += 10) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + GOAL_DEPTH, gy); ctx.stroke();
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, GOAL_DEPTH, GOAL_HALF * 2);
  }

  /** A player: a circle, or a square for the keeper, with a triangle showing the attack direction. */
  function drawPlayer(p) {
    const t = TEAMS[p.team];
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(p.x + 3, p.y + 4, PLAYER_R, PLAYER_R * 0.8, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = p.keeper ? t.keeper : t.color;
    ctx.strokeStyle = t.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (p.keeper) ctx.rect(p.x - PLAYER_R + 1, p.y - PLAYER_R + 1, PLAYER_R * 2 - 2, PLAYER_R * 2 - 2);
    else ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = t.dark;
    ctx.beginPath();
    ctx.moveTo(p.x + t.dir * 8, p.y);
    ctx.lineTo(p.x - t.dir * 3, p.y - 5);
    ctx.lineTo(p.x - t.dir * 3, p.y + 5);
    ctx.closePath();
    ctx.fill();
  }

  /** The ball: a white circle with a dark centre dot and a shadow. */
  function drawBall(b) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.arc(b.x + 2, b.y + 3, BALL_R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2); ctx.fill();
  }

  // Starting line-up: a keeper and four outfield players per team.
  function lineup(team) {
    const dir = TEAMS[team].dir;
    const own = dir > 0 ? FIELD.left : FIELD.right;
    const at = (dx, dy, keeper = false) => ({ team, keeper, x: own + dir * dx, y: FIELD.cy + dy });
    return [
      at(22, 0, true),
      at(150, -90), at(150, 90),
      at(270, -40), at(270, 40),
    ];
  }

  const scene = {
    players: [...lineup('blue'), ...lineup('red')],
    ball: { x: FIELD.cx, y: FIELD.cy },
  };

  function drawScene() {
    ctx.save();
    ctx.translate(HEIGHT, 0);
    ctx.rotate(Math.PI / 2);
    drawField();
    drawGoal(-1);
    drawGoal(1);
    for (const p of scene.players) drawPlayer(p);
    drawBall(scene.ball);
    ctx.restore();
  }

  drawScene();

  window.FootballScene = {
    WIDTH, HEIGHT, FIELD, GOAL_HALF, GOAL_DEPTH, PLAYER_R, BALL_R, TEAMS,
    ctx, scene, drawField, drawGoal, drawPlayer, drawBall, drawScene,
  };
})();
