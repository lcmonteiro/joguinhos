(function () {
  // The football board: field, goals, players and ball drawn with simple shapes.
  // play.js adds the turn-based game on top; it uses the helpers exposed on
  // window.FootballScene and draws its plans through the hooks.
  //
  // All colours and line sizes come from CSS variables in themes.css, so this
  // file only knows shapes and positions.
  const { createCanvas } = window.Engine;

  // The pitch is laid out lengthwise and drawn rotated 90 degrees, so the canvas
  // is portrait with the goals at the top and bottom. Sizes are in config.js.
  const { WIDTH, HEIGHT, MARGIN_END, MARGIN_SIDE, GOAL_HALF, GOAL_DEPTH, BOX, PLAYER_R, BALL_R, POST_R } = window.FootballConfig.board;

  // Pitch rectangle (the lines). Goals sit outside it on the left and right.
  const FIELD = { left: MARGIN_END, right: WIDTH - MARGIN_END, top: MARGIN_SIDE, bottom: HEIGHT - MARGIN_SIDE };
  FIELD.cx = (FIELD.left + FIELD.right) / 2;
  FIELD.cy = (FIELD.top + FIELD.bottom) / 2;

  // Home attacks to the right (+1), away attacks to the left (-1) in pitch space.
  const TEAMS = { home: { dir: 1 }, away: { dir: -1 } };
  /** The end line a team defends. */
  const ownLine = (team) => (TEAMS[team].dir > 0 ? FIELD.left : FIELD.right);
  /** The goalposts, on the end lines, their inner faces where the goal mouth ends. */
  const posts = [FIELD.left, FIELD.right].flatMap((x) => [-1, 1].map((side) => (
    { x, y: FIELD.cy + side * (GOAL_HALF + POST_R), r: POST_R }
  )));
  /** The angle a player's arrow points to: where he last turned, else the way his team attacks. */
  const headingOf = (p) => p.heading ?? (TEAMS[p.team].dir > 0 ? 0 : Math.PI);

  const container = document.getElementById('game');
  const { canvas, ctx } = createCanvas(container, HEIGHT, WIDTH);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // --- Theme ----------------------------------------------------------------

  let theme;

  /** Reads the current theme's CSS variables from #game. */
  function readTheme() {
    const css = getComputedStyle(container);
    const v = (name) => css.getPropertyValue(`--${name}`).trim();
    const n = (name) => parseFloat(v(name));
    theme = {
      boardBg: v('board-bg'),
      fieldFill: v('field-fill'),
      fieldLine: v('field-line'),
      fieldLineWidth: n('field-line-width'),
      lineWidth: n('line-width'),
      energyWidth: n('energy-width'),
      goalLine: v('goal-line'),
      goalNet: v('goal-net'),
      home: { line: v('home-line'), fill: v('home-fill'), number: v('home-number') },
      away: { line: v('away-line'), fill: v('away-fill'), number: v('away-number') },
      numberSize: n('number-size'),
      arrowOpacity: n('arrow-opacity'),
      keeperCorner: n('keeper-corner'),
      ball: { line: v('ball-line'), fill: v('ball-fill') },
      planOpacity: n('plan-opacity'),
      planWidth: n('plan-width'),
      selectLine: v('select-line'),
    };
    return theme;
  }

  /** Switches to a theme from themes.css ('default' or a data-board-theme name) and redraws. */
  function setTheme(name) {
    if (!name || name === 'default') delete container.dataset.boardTheme;
    else container.dataset.boardTheme = name;
    readTheme();
    drawScene();
  }

  // --- Ends -----------------------------------------------------------------

  // When the teams change ends the board is drawn, and touched, half a turn
  // round. Nothing moves in pitch space, so the match itself carries on the same.
  let turned = false;
  const setTurned = (on) => {
    if (on === turned) return;
    turned = on;
    swing();
  };
  /** The board is seen to swing round: it is already drawn the new way, so it starts half a turn back. */
  function swing() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    canvas.animate?.([
      { transform: 'rotate(-180deg) scale(1)' },
      { transform: 'rotate(-90deg) scale(0.6)' }, // small enough to stay on the screen
      { transform: 'rotate(0deg) scale(1)' },
    ], { duration: window.FootballConfig.time.TURN_ROUND, easing: 'ease-in-out' });
  }
  const isTurned = () => turned;
  /** A point of the pitch seen from the other end (when the board is turned). */
  const seen = (x, y) => (turned ? { x: WIDTH - x, y: HEIGHT - y } : { x, y });

  // --- Drawing --------------------------------------------------------------

  function stroke(color, width = theme.lineWidth) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
  }

  /** Starts a new path with a full circle, ready to fill or stroke. */
  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  function dot(x, y, r, color) {
    ctx.fillStyle = color;
    circle(x, y, r);
    ctx.fill();
  }

  /** The field: background, touch lines, centre circle, penalty and goal areas, corner arcs. */
  function drawField() {
    const { left, right, top, bottom, cx, cy } = FIELD;
    ctx.fillStyle = theme.boardBg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = theme.fieldFill;
    ctx.fillRect(left, top, right - left, bottom - top);

    const line = theme.fieldLine;
    stroke(line, theme.fieldLineWidth);
    ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, bottom); ctx.stroke();
    circle(cx, cy, 60); ctx.stroke();
    dot(cx, cy, 3, line);

    for (const side of [-1, 1]) {
      const x = side < 0 ? left : right;
      const boxW = BOX;
      const boxH = BOX * 2;
      const { DEPTH: smallW, HALF } = window.FootballConfig.area;
      const smallH = HALF * 2;
      ctx.strokeRect(side < 0 ? x : x - boxW, cy - boxH / 2, boxW, boxH);
      ctx.strokeRect(side < 0 ? x : x - smallW, cy - smallH / 2, smallW, smallH);
      const spotX = x - side * 80;
      dot(spotX, cy, 3, line);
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

  /** A goal: a frame behind the end line with a grid net, and its two posts. side is -1 (left) or 1 (right). */
  function drawGoal(side) {
    const line = side < 0 ? FIELD.left : FIELD.right;
    const x = side < 0 ? line - GOAL_DEPTH : line;
    const half = GOAL_HALF + POST_R; // the frame runs from post to post
    const y = FIELD.cy - half;
    stroke(theme.goalNet, 1);
    for (let gy = y + 8; gy < y + half * 2; gy += 8) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + GOAL_DEPTH, gy); ctx.stroke();
    }
    for (let gx = x + 7; gx < x + GOAL_DEPTH; gx += 7) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + half * 2); ctx.stroke();
    }
    stroke(theme.goalLine);
    ctx.strokeRect(x, y, GOAL_DEPTH, half * 2);
    for (const post of posts) if (post.x === line) dot(post.x, post.y, post.r, theme.goalLine);
  }

  /** How far the outline of the keeper's rounded square is from his centre, towards `angle`. */
  function keeperEdge(angle) {
    const r = PLAYER_R;
    const c = theme.keeperCorner;
    const a = Math.abs(Math.cos(angle));
    const b = Math.abs(Math.sin(angle));
    const side = r / Math.max(a, b);
    if (side * Math.min(a, b) <= r - c) return side; // a flat side
    const m = (a + b) * (r - c);                      // a rounded corner
    return m + Math.sqrt(m * m - 2 * (r - c) ** 2 + c * c);
  }

  /**
   * A player: a circle (a rounded square for the keeper) with an arrow on the rim
   * showing where he is heading: the way of his planned move, else headingOf(p).
   */
  function drawPlayer(p) {
    const colors = theme[p.team];
    const r = PLAYER_R;
    const shape = () => {
      ctx.beginPath();
      if (p.keeper) ctx.roundRect(p.x - r, p.y - r, r * 2, r * 2, theme.keeperCorner);
      else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    };
    // The outline is his energy: that much of it, clockwise from the top of the
    // screen, is in the team's line colour and the rest in the inside colour.
    ctx.fillStyle = colors.fill;
    shape();
    ctx.fill();
    stroke(colors.fill, theme.energyWidth);
    ctx.stroke();
    const energy = p.energy ?? 1;
    if (energy > 0) {
      ctx.save();
      if (energy < 1) {
        const top = turned ? 0 : Math.PI; // in pitch space, as the board is drawn rotated
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, r * 2, top, top + energy * Math.PI * 2);
        ctx.closePath();
        ctx.clip();
      }
      shape();
      stroke(colors.line, theme.energyWidth);
      ctx.stroke();
      ctx.restore();
    }

    // A small marker on the rim points the way he is heading; on the keeper it sits
    // outside the square, corners included.
    const angle = hooks.aim(p) ?? headingOf(p);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.globalAlpha = theme.arrowOpacity;
    ctx.fillStyle = colors.line;
    ctx.beginPath();
    const rim = p.keeper ? keeperEdge(angle) + 1.5 : r - 1;
    ctx.moveTo(rim + 6, 0);
    ctx.lineTo(rim, -5);
    ctx.lineTo(rim, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    drawNumber(p.number, p.x, p.y, colors.number);
  }

  /** A shirt number centred on (x, y), turned back upright because the board is drawn rotated. */
  function drawNumber(number, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turned ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = color;
    ctx.font = `700 ${theme.numberSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 0, 0.5);
    ctx.restore();
  }

  /** Where along the pitch a ball at height z is drawn: up the screen, as the board is drawn rotated. */
  const liftedX = (x, z) => x + z * (turned ? 0.7 : -0.7);

  /**
   * The ball: a circle with a centre dot. In the air (b.z) it is drawn bigger and
   * lifted up the screen, with its shadow left on the ground.
   */
  function drawBall(b) {
    const z = b.z || 0;
    if (z > 0) {
      ctx.globalAlpha = 0.28;
      dot(b.x, b.y, BALL_R * Math.max(0.6, 1 - z / 150), theme.ball.line);
      ctx.globalAlpha = 1;
    }
    const x = liftedX(b.x, z);
    const r = BALL_R * (1 + z / 80);
    stroke(theme.ball.line);
    ctx.fillStyle = theme.ball.fill;
    circle(x, b.y, r); ctx.fill(); ctx.stroke();
    dot(x, b.y, (2.5 * r) / BALL_R, theme.ball.line);
  }

  // --- Scene ----------------------------------------------------------------

  // Starting line-up: a keeper and four outfield players per team.
  function lineup(team) {
    const { dir } = TEAMS[team];
    const own = ownLine(team);
    const at = (number, dx, dy, keeper = false) => ({ team, number, keeper, energy: 1, r: PLAYER_R, x: own + dir * dx, y: FIELD.cy + dy });
    // Shirt numbers 1 to 5: the keeper is 1, then the two defenders, then the two forwards.
    return [
      at(1, 22, 0, true),
      at(2, 150, -90), at(3, 150, 90),
      at(4, 270, -40), at(5, 270, 40),
    ];
  }

  const scene = {
    players: [...lineup('home'), ...lineup('away')],
    ball: { r: BALL_R, x: FIELD.cx, y: FIELD.cy, z: 0 }, // z: height above the pitch
  };

  // Layers a game can draw on the board, in pitch coordinates: `under` is drawn
  // after the field and goals, `over` after the players and ball. `aim` may give
  // the angle a player's arrow should point to (or nothing).
  const hooks = { under() {}, over() {}, aim() {} };

  /** Converts a pointer position (clientX, clientY) to pitch coordinates. */
  function toPitch(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * HEIGHT;
    const sy = ((clientY - r.top) / r.height) * WIDTH;
    return seen(sy, HEIGHT - sx); // the board is drawn rotated 90 degrees
  }

  /** Converts pitch coordinates to a pointer position, for tests. */
  function toClient(x, y) {
    const r = canvas.getBoundingClientRect();
    const at = seen(x, y);
    return { x: r.left + ((HEIGHT - at.y) / HEIGHT) * r.width, y: r.top + (at.x / WIDTH) * r.height };
  }

  function drawScene() {
    const view = scene.view;     // a replay (replay.js): drawn instead of the match
    const shown = view || scene;
    ctx.save();
    ctx.translate(HEIGHT, 0);
    ctx.rotate(Math.PI / 2);
    if (turned) {
      ctx.translate(WIDTH, HEIGHT);
      ctx.rotate(Math.PI);
    }
    drawField();
    drawGoal(-1);
    drawGoal(1);
    if (view) view.under();
    else hooks.under();
    for (const p of shown.players) drawPlayer(p);
    drawBall(shown.ball);
    if (!view) hooks.over();
    ctx.restore();
  }

  // Start with the theme from ?theme=<name>, or the one set in the HTML.
  setTheme(new URLSearchParams(location.search).get('theme') || container.dataset.boardTheme);

  // Redraw when the site switches between light and dark mode.
  window.Theme.onChange(() => { readTheme(); drawScene(); });

  window.FootballScene = {
    WIDTH, HEIGHT, FIELD, GOAL_HALF, GOAL_DEPTH, PLAYER_R, BALL_R, posts, TEAMS, ownLine, headingOf,
    canvas, ctx, scene, circle, liftedX, drawNumber, drawScene,
    readTheme, setTheme, theme: () => theme, hooks, toPitch, toClient, setTurned, isTurned,
  };
})();
