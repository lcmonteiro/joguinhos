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
  const FIELD = { left: 34, right: 766, top: 8, bottom: 512 };
  FIELD.cx = (FIELD.left + FIELD.right) / 2;
  FIELD.cy = (FIELD.top + FIELD.bottom) / 2;
  const GOAL_HALF = 60; // half the goal mouth height
  const GOAL_DEPTH = 28;
  const PLAYER_R = 14;
  const BALL_R = 7;

  // One visual style for every element: flat fills, no shadows, and the same
  // line weight for every outline.
  const INK = '#1f2328';
  const LINE = 2.5;
  const NET = '#d0d4d9';

  // Blue attacks to the right (+1), red attacks to the left (-1).
  // Each object is outlined in its own colour and filled with a soft tint of it.
  const TEAMS = {
    blue: { dir: 1, color: '#3d7be0', soft: '#d6e4fa' },
    red: { dir: -1, color: '#e5533d', soft: '#fadbd5' },
  };
  const BALL = { color: '#4a5058', soft: '#eceef1' };

  const { ctx } = createCanvas(document.getElementById('game'), HEIGHT, WIDTH);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  function ink(width = LINE) {
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = width;
  }

  const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };

  /** White pitch with ink lines: centre circle, penalty and goal areas, corner arcs. */
  function drawField() {
    const { left, right, top, bottom, cx, cy } = FIELD;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ink();
    ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, bottom); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 60, 0, Math.PI * 2); ctx.stroke();
    dot(cx, cy, 3.5);

    for (const side of [-1, 1]) {
      const x = side < 0 ? left : right;
      const boxW = 110;
      const boxH = 220;
      const smallW = 40;
      const smallH = 120;
      ctx.strokeRect(side < 0 ? x : x - boxW, cy - boxH / 2, boxW, boxH);
      ctx.strokeRect(side < 0 ? x : x - smallW, cy - smallH / 2, smallW, smallH);
      const spotX = x - side * 80;
      dot(spotX, cy, 3.5);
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

  /** A goal: an ink frame behind the end line with a light net. side is -1 (left) or 1 (right). */
  function drawGoal(side) {
    const x = side < 0 ? FIELD.left - GOAL_DEPTH : FIELD.right;
    const y = FIELD.cy - GOAL_HALF;
    ctx.strokeStyle = NET;
    ctx.lineWidth = 1;
    for (let gy = y + 8; gy < y + GOAL_HALF * 2; gy += 8) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + GOAL_DEPTH, gy); ctx.stroke();
    }
    for (let gx = x + 7; gx < x + GOAL_DEPTH; gx += 7) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + GOAL_HALF * 2); ctx.stroke();
    }
    ink();
    ctx.strokeRect(x, y, GOAL_DEPTH, GOAL_HALF * 2);
  }

  /** A player: a soft team-coloured circle (a rounded square for the keeper) with an arrow showing the attack direction. */
  function drawPlayer(p) {
    const t = TEAMS[p.team];
    const r = PLAYER_R;
    ctx.lineWidth = LINE;
    ctx.strokeStyle = t.color;
    ctx.fillStyle = t.soft;
    ctx.beginPath();
    if (p.keeper) ctx.roundRect(p.x - r, p.y - r, r * 2, r * 2, 5);
    else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(p.x + t.dir * 7, p.y);
    ctx.lineTo(p.x - t.dir * 4, p.y - 6);
    ctx.lineTo(p.x - t.dir * 4, p.y + 6);
    ctx.closePath();
    ctx.fill();
  }

  /** The ball: a soft grey circle with a darker grey outline and centre dot. */
  function drawBall(b) {
    ctx.lineWidth = LINE;
    ctx.strokeStyle = BALL.color;
    ctx.fillStyle = BALL.soft;
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BALL.color;
    dot(b.x, b.y, 2.5);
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
