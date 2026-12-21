(function () {
  // Turn-based play on the football board.
  //
  // Each turn has two parts. Planning: you pick one of your (blue) players and
  // choose where he will go; if your team has the ball you can also pick the ball
  // and choose where it will go. Then you press Go: your plans and the computer's
  // plans (red) all play out at the same time. Nobody, and no ball, can go through
  // a player: a move that is in the way is cut short, and one that meets a player
  // while it plays out stops there. The movement and collision maths is in
  // shared/physics/; this file holds the football rules.
  const S = window.FootballScene;
  const { dist, clamp, lerp, smoothstep, firstHit, sweep, freeSpot, nearest } = window.Physics;
  const { FIELD, GOAL_HALF, GOAL_DEPTH, PLAYER_R: R, BALL_R: B, scene, hooks } = S;
  const players = scene.players;
  const ball = scene.ball;

  // The team you control: blue ('home') alone or as the host of an online match,
  // red ('away') as the guest of one. `other` is the team across from you.
  let USER = 'home';
  let CPU = 'away';
  let online = null;             // null when playing the computer, else { role, send }
  let locked = false;            // online: you pressed Go and wait for the other player
  let hostReady = false;         // online host: the host pressed Go
  let guestPlan = null;          // online host: the plans the guest sent
  let hostHold = false;          // online guest: the host pressed Go and waits for us

  const MAX_MOVE = 150;          // how far a player can go in one turn
  const MAX_KICK = 300;          // how far the ball can go in one turn
  const GAP = 1;                 // space kept between two players that meet
  const CONTACT = R + B;         // distance at which the ball touches a player
  const POSSESS = CONTACT + 7;   // a player this close to the ball has it
  const BOX = 110;               // depth of the penalty area; keepers stay inside
  const TURN_SECONDS = 1.4;      // how long the moves take to play out
  const TICK = 1 / 120;          // fixed simulation step, so every screen plays a turn the same way
  const TOUCH_EVERY = 55;        // a dribbling player touches the ball about this often (distance)
  const TOUCH_REACH = 24;        // how far a touch pushes the ball ahead of the player's feet
  const STEAL_REACH = CONTACT + 14; // an opponent this close to a loose ball can take it
  const STEAL_WAIT = 0.15;       // seconds after the ball changes feet before it can again
  const GOAL_PAUSE = 900;        // ms before the restart after a goal

  const kickoffSpots = players.map((p) => ({ x: p.x, y: p.y }));

  let phase = 'plan';            // 'plan' | 'run' | 'goal'
  let selected = null;           // a player, 'ball' or null
  const plans = new Map();       // player -> { x, y, blocked }
  let ballPlan = null;           // { x, y, blocked } or null
  let run = null;                // the turn being played out
  const score = { home: 0, away: 0 };
  let turn = 1;                  // which turn of the match is being planned

  // --- Who has the ball -----------------------------------------------------

  const holder = () => nearest(players, ball.x, ball.y, POSSESS);

  const userHasBall = () => holder()?.team === USER;

  // --- Where things may go --------------------------------------------------

  function playerOk(p, x, y) {
    if (x < FIELD.left + R || x > FIELD.right - R || y < FIELD.top + R || y > FIELD.bottom - R) return false;
    if (p.keeper) {
      const inX = p.team === 'home' ? x <= FIELD.left + BOX - R : x >= FIELD.right - BOX + R;
      if (!inX || Math.abs(y - FIELD.cy) > BOX - R) return false;
    }
    return true;
  }

  /**
   * Limits a wish "player p goes to (tx, ty)" to what is allowed: at most MAX_MOVE
   * away, inside the pitch, and stopping before any other player in the way (and
   * before a spot a team-mate already plans to go to).
   * Returns { x, y, blocked } or null when the player would not move.
   */
  function limitPlayer(p, tx, ty) {
    const spots = [];
    for (const [q, plan] of plans) {
      if (q !== p && q.team === p.team) spots.push({ x: plan.x, y: plan.y, r: R });
    }
    const end = sweep(p, tx, ty, {
      obstacles: [...players, ...spots],
      gap: GAP,
      maxDistance: MAX_MOVE,
      inside: (x, y) => playerOk(p, x, y),
    });
    if (end.moved < 3) return null;
    return { x: end.x, y: end.y, blocked: !!end.hit };
  }

  function ballOk(x, y) {
    if (x >= FIELD.left + B && x <= FIELD.right - B && y >= FIELD.top + B && y <= FIELD.bottom - B) return true;
    // Past the goal line only through the goal mouth, up to the back of the net.
    return Math.abs(y - FIELD.cy) <= GOAL_HALF - B
      && x >= FIELD.left - GOAL_DEPTH + B && x <= FIELD.right + GOAL_DEPTH - B;
  }

  /**
   * Limits a wish "the ball goes to (tx, ty)": at most MAX_KICK away, inside the
   * pitch (or the goal) and stopping when it meets a player.
   */
  function limitBall(tx, ty) {
    const end = sweep(ball, tx, ty, { obstacles: players, maxDistance: MAX_KICK, inside: ballOk });
    if (end.moved < 3) return null;
    return { x: end.x, y: end.y, blocked: !!end.hit };
  }

  function setPlayerPlan(p, x, y) {
    const plan = limitPlayer(p, x, y);
    if (plan) plans.set(p, plan);
    else plans.delete(p);
    return plan;
  }

  function setBallPlan(x, y) {
    ballPlan = limitBall(x, y);
    return ballPlan;
  }

  // --- The computer's turn --------------------------------------------------

  /** The computer (red) attacks the left goal. */
  function planCpu() {
    const mine = players.filter((p) => p.team === CPU);
    const keeper = mine.find((p) => p.keeper);
    const field = mine.filter((p) => !p.keeper);
    const owner = holder();
    const goalY = FIELD.cy;
    const spotOf = (p) => kickoffSpots[players.indexOf(p)];

    // Keeper: stay on the line facing the ball, and go for it when it comes close.
    if (owner !== keeper) {
      const close = dist(ball, keeper) < 90 && owner?.team !== CPU;
      if (close) setPlayerPlan(keeper, ball.x, ball.y);
      else setPlayerPlan(keeper, FIELD.right - 22, clamp(ball.y, goalY - 35, goalY + 35));
    }

    if (owner?.team === CPU) {
      if (owner === keeper) {
        // Clear it up the pitch.
        setBallPlan(keeper.x - MAX_KICK, clamp(ball.y + (Math.random() - 0.5) * 200, FIELD.top + 60, FIELD.bottom - 60));
      } else if (owner.x - FIELD.left < 330) {
        // Close enough: shoot.
        setBallPlan(FIELD.left - 12, goalY + (Math.random() - 0.5) * 90);
      } else {
        // Pass to a more advanced team-mate if the lane is clear, otherwise run with it.
        let pass = null;
        for (const r of field) {
          if (r === owner || r.x > owner.x - 40) continue;
          const spot = limitPlayer(r, r.x - 60, r.y + (goalY - r.y) * 0.3);
          const dest = spot || { x: r.x, y: r.y };
          const path = limitBall(dest.x, dest.y);
          if (path && dist(path, dest) < CONTACT + 8 && (!pass || dest.x < pass.dest.x)) pass = { r, dest, spot };
        }
        if (pass) {
          if (pass.spot) plans.set(pass.r, pass.spot);
          setBallPlan(pass.dest.x, pass.dest.y);
        } else {
          const run = setPlayerPlan(owner, owner.x - 100, owner.y + (goalY - owner.y) * 0.25);
          // With no ball move planned he dribbles; if he can't move, he nudges it ahead.
          if (!run) setBallPlan(owner.x - (CONTACT + 1), owner.y);
        }
      }
    }

    // Everybody else: attackers push forward, defenders press the ball or hold their shape.
    const others = field.filter((p) => p !== owner);
    const byBall = [...others].sort((a, b) => dist(a, ball) - dist(b, ball));
    byBall.forEach((p, i) => {
      if (plans.has(p)) return;
      if (owner?.team === CPU) {
        setPlayerPlan(p, p.x - 80, p.y + (goalY - p.y) * 0.2);
      } else if (i < 2) {
        setPlayerPlan(p, ball.x, ball.y); // chase the ball, or press whoever has it
      } else {
        const spot = spotOf(p);
        setPlayerPlan(p, spot.x + (ball.x - FIELD.cx) * 0.5, spot.y);
      }
    });
  }

  // --- Playing a turn out ---------------------------------------------------

  function startRun() {
    phase = 'run';
    selected = null;
    const owner = holder();
    const passing = !!ballPlan;
    run = {
      t: 0,
      clock: 0,
      dribble: null,
      moves: [...plans].map(([p, plan]) => ({ p, sx: p.x, sy: p.y, tx: plan.x, ty: plan.y, stopped: false })),
      ball: ballPlan && { sx: ball.x, sy: ball.y, tx: ballPlan.x, ty: ballPlan.y, stopped: false },
    };
    // A player on the ball takes it with him, unless a pass or shot was planned.
    if (owner && !passing) run.dribble = startDribble(owner);
    plans.clear();
    ballPlan = null;
    updateControls();
  }

  // --- Dribbling ------------------------------------------------------------
  // A player who moves with the ball plays it in little touches: the ball runs
  // ahead, faster than he does, and he catches up with it. While it is away from
  // his feet, an opponent close to it can take it.

  /** The dribble of player p for the rest of his move, or null when he is not going anywhere. */
  function startDribble(p, after = 0) {
    const m = run.moves.find((mv) => mv.p === p);
    if (!m || m.stopped) return null;
    const total = Math.hypot(m.tx - p.x, m.ty - p.y);
    if (total < 8) return null;
    return {
      p, m, total,
      x: p.x, y: p.y,                                    // where he started dribbling
      touches: Math.max(1, Math.round(total / TOUCH_EVERY)),
      from: Math.atan2(ball.y - p.y, ball.x - p.x),      // where the ball is around him
      reach: dist(p, ball),
      to: Math.atan2(m.ty - p.y, m.tx - p.x),            // where he is heading
      after,                                             // no stealing before this time
    };
  }

  function moveDribble() {
    const d = run.dribble;
    const p = d.p;
    // A player who is stopped leaves the ball where it is.
    if (d.m.stopped) { run.dribble = null; return; }
    const done = Math.min(1, Math.hypot(p.x - d.x, p.y - d.y) / d.total);
    const phaseOfTouch = done >= 0.999 ? 0 : (done * d.touches) % 1;
    // A quick push away, then he closes in on it again.
    const push = phaseOfTouch < 0.35 ? Math.sin((phaseOfTouch / 0.35) * (Math.PI / 2)) : (1 - phaseOfTouch) / 0.65;
    // The first touch also brings the ball round in front of him.
    const turned = Math.min(1, done * d.touches * 3);
    const swing = Math.atan2(Math.sin(d.to - d.from), Math.cos(d.to - d.from));
    const angle = d.from + swing * turned;
    const reach = lerp(d.reach, CONTACT + 1, turned) + TOUCH_REACH * push;
    let x = p.x + Math.cos(angle) * reach;
    let y = p.y + Math.sin(angle) * reach;
    if (!ballOk(x, y)) {
      x = clamp(x, FIELD.left + B, FIELD.right - B);
      y = clamp(y, FIELD.top + B, FIELD.bottom - B);
    }

    if (run.t >= d.after) {
      // Anyone the ball runs into takes it; an opponent also when it is loose and within his reach.
      const loose = Math.hypot(x - p.x, y - p.y) > POSSESS;
      const rivals = players.filter((q) => q !== p
        && Math.hypot(x - q.x, y - q.y) < (loose && q.team !== p.team ? STEAL_REACH : CONTACT));
      const taker = nearest(rivals, x, y);
      if (taker) {
        // It goes to his feet, on the side it came from.
        const a = Math.atan2(y - taker.y, x - taker.x);
        ball.x = taker.x + Math.cos(a) * (CONTACT + 1);
        ball.y = taker.y + Math.sin(a) * (CONTACT + 1);
        run.dribble = startDribble(taker, run.t + STEAL_WAIT);
        return;
      }
    }
    ball.x = x;
    ball.y = y;
  }

  /** Moves everything on by dt seconds. Returns true when the turn is over. */
  function advance(dt) {
    run.t = Math.min(run.t + dt, TURN_SECONDS);
    if (TURN_SECONDS - run.t < 1e-6) run.t = TURN_SECONDS; // adding up ticks can fall a hair short
    const s = smoothstep(run.t / TURN_SECONDS);
    goButton.style.setProperty('--progress', (run.t / TURN_SECONDS).toFixed(3));

    for (const m of run.moves) {
      if (m.stopped) continue;
      const x = lerp(m.sx, m.tx, s);
      const y = lerp(m.sy, m.ty, s);
      // A player stops when a step would bring him into another player.
      if (firstHit(m.p, x, y, players, GAP)) m.stopped = true;
      else { m.p.x = x; m.p.y = y; }
    }

    if (run.dribble) moveDribble();

    const b = run.ball;
    if (b && !b.stopped) {
      const x = lerp(b.sx, b.tx, s);
      const y = lerp(b.sy, b.ty, s);
      // The ball stops when it meets a player.
      if (firstHit(ball, x, y, players)) b.stopped = true;
      else { ball.x = x; ball.y = y; }
    }

    return run.t >= TURN_SECONDS;
  }

  /** A ball a player ended up on top of is pushed out beside him, the way he was heading. */
  function nudgeBall() {
    if (!players.some((p) => dist(p, ball) < CONTACT)) return;
    // Favour the way the nearest player was heading.
    const near = nearest(players, ball.x, ball.y);
    const m = run.moves.find((mv) => mv.p === near);
    const len = m ? Math.hypot(m.tx - m.sx, m.ty - m.sy) : 0;
    const spot = freeSpot(ball, players, {
      gap: 1,
      inside: (x, y) => x >= FIELD.left + B && x <= FIELD.right - B && y >= FIELD.top + B && y <= FIELD.bottom - B,
      prefer: len > 0 ? { x: (m.tx - m.sx) / len, y: (m.ty - m.sy) / len } : null,
    });
    if (spot) { ball.x = spot.x; ball.y = spot.y; }
  }

  /** 'home' or 'away' when the ball is in a goal. */
  function goalScoredBy() {
    if (Math.abs(ball.y - FIELD.cy) > GOAL_HALF) return null;
    if (ball.x > FIELD.right + B) return 'home';
    if (ball.x < FIELD.left - B) return 'away';
    return null;
  }

  function finishTurn() {
    nudgeBall();
    run = null;
    turn += 1;
    phase = 'plan';
    updateControls();
    sendState();
  }

  function kickoff(team) {
    players.forEach((p, i) => { p.x = kickoffSpots[i].x; p.y = kickoffSpots[i].y; });
    ball.x = FIELD.cx;
    ball.y = FIELD.cy;
    // The team kicking off starts with a forward next to the ball.
    const forward = players.filter((p) => p.team === team && !p.keeper)[3];
    forward.x = FIELD.cx + (team === USER ? -1 : 1) * (CONTACT + 1);
    forward.y = FIELD.cy;
  }

  function goal(team) {
    score[team] += 1;
    run = null;
    phase = 'goal';
    updateControls();
    const side = bar.querySelector(`.team.${team}`);
    side.classList.add('scored');
    sendState(team);
    setTimeout(() => {
      kickoff(team === 'home' ? 'away' : 'home');
      phase = 'plan';
      turn += 1;
      side.classList.remove('scored');
      updateControls();
      S.drawScene();
      sendState();
    }, GOAL_PAUSE);
  }

  /** Steps the turn by dt and redraws. Returns true when the turn is over. */
  function step(dt) {
    run.clock = Math.min(run.clock + dt, TURN_SECONDS);
    const guest = online?.role === 'guest';
    let over = run.t >= TURN_SECONDS;
    let scorer = null;
    while (!over && !scorer && run.t < run.clock - 1e-9) {
      over = advance(TICK);
      if (!guest) scorer = goalScoredBy();
    }
    // The online guest only shows the turn; the host decides the result and sends it.
    if (guest) { S.drawScene(); return over; }
    if (scorer) { goal(scorer); S.drawScene(); return true; }
    if (over) finishTurn();
    S.drawScene();
    return over;
  }

  /** Starts the turn: the computer plans its moves, then everything starts playing out. */
  function begin() {
    if (phase !== 'plan') return false;
    if (!online) planCpu();
    startRun();
    return true;
  }

  /** Plays the started turn with animation. */
  function animate() {
    let last = performance.now();
    function frame(now) {
      if (phase !== 'run' || !run) return;
      const over = step(Math.min((now - last) / 1000, 0.05));
      last = now;
      if (!over) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function go() {
    if (phase !== 'plan' || locked) return false;
    if (online) {
      // Online both players plan, press Go, and the turn starts when both have.
      locked = true;
      if (online.role === 'guest') online.send({ t: 'ready', plans: packPlans() });
      else { hostReady = true; online.send({ t: 'hold' }); startOnlineTurn(); }
      updateControls();
      S.drawScene();
      return true;
    }
    if (!begin()) return false;
    animate();
    return true;
  }

  // --- Playing online -------------------------------------------------------
  // The host is in charge: it plays the turn and sends the result. The guest sends
  // its plans when it presses Go, plays the same turn for the animation, and then
  // takes the host's result as the truth.

  const packPlans = () => ({
    p: [...plans].map(([p, plan]) => [players.indexOf(p), plan.x, plan.y, plan.blocked]),
    b: ballPlan,
  });

  function unpackPlans(data) {
    for (const [i, x, y, blocked] of data.p) plans.set(players[i], { x, y, blocked });
    if (data.b) ballPlan = data.b;
  }

  /** Host: when both players have pressed Go, play the turn and tell the guest. */
  function startOnlineTurn() {
    if (!hostReady || !guestPlan || phase !== 'plan') return;
    unpackPlans(guestPlan);
    online.send({ t: 'run', plans: packPlans() });
    guestPlan = null;
    hostReady = false;
    locked = false;
    startRun();
    animate();
  }

  /** What the guest needs to show the same match: where everything is, the score and the turn. */
  function sendState(scorer = null) {
    if (online?.role !== 'host') return;
    online.send({
      t: 'state',
      pos: players.map((p) => [p.x, p.y]),
      ball: [ball.x, ball.y],
      score, turn, phase, scorer,
    });
  }

  function showScorer(team) {
    for (const t of ['home', 'away']) bar.querySelector(`.team.${t}`).classList.toggle('scored', t === team);
  }

  /** A message from the other player. */
  function receive(msg) {
    if (!online || !msg) return;
    if (msg.t === 'ready' && online.role === 'host') {
      guestPlan = msg.plans;
      startOnlineTurn();
      updateControls();
    } else if (msg.t === 'hold' && online.role === 'guest') {
      hostHold = true;
      updateControls();
    } else if (msg.t === 'run' && online.role === 'guest') {
      plans.clear();
      ballPlan = null;
      unpackPlans(msg.plans);
      locked = false;
      hostHold = false;
      startRun();
      animate();
    } else if (msg.t === 'state' && online.role === 'guest') {
      msg.pos.forEach(([x, y], i) => { players[i].x = x; players[i].y = y; });
      ball.x = msg.ball[0]; ball.y = msg.ball[1];
      score.home = msg.score.home; score.away = msg.score.away;
      turn = msg.turn;
      phase = msg.phase;
      run = null;
      if (phase !== 'goal') { plans.clear(); ballPlan = null; locked = false; hostHold = false; selected = null; }
      showScorer(msg.scorer);
      updateControls();
      S.drawScene();
    }
  }

  /** Starts an online match as 'host' (blue) or 'guest' (red); send(msg) delivers a message to the other player. */
  function startOnline(role, send) {
    reset();
    online = { role, send };
    USER = role === 'host' ? 'home' : 'away';
    CPU = role === 'host' ? 'away' : 'home';
    bar.classList.add('online');
    updateControls();
    S.drawScene();
    sendState();
  }

  /** Back to playing the computer, with a fresh match. */
  function stopOnline() {
    online = null;
    USER = 'home';
    CPU = 'away';
    bar.classList.remove('online');
    reset();
    updateControls();
    S.drawScene();
  }

  /** A fresh match: nothing planned, 0-0, kick-off for blue. */
  function reset() {
    plans.clear();
    ballPlan = null;
    selected = null;
    run = null;
    locked = false;
    hostReady = false;
    guestPlan = null;
    hostHold = false;
    score.home = 0; score.away = 0;
    turn = 1;
    phase = 'plan';
    showScorer(null);
    kickoff('home');
  }

  /** Plays the whole turn at once, without animation. For tests. */
  function playInstant() {
    if (!begin()) return false;
    while (phase === 'run') step(1 / 60);
    return true;
  }

  // --- Controls -------------------------------------------------------------

  const container = document.getElementById('game');
  const bar = document.createElement('div');
  bar.className = 'board-controls';
  bar.innerHTML = `
    <div class="scoreboard" role="status" aria-live="polite">
      <span class="team home" title="Blue team">
        <span class="who"><span class="name">You</span><i class="has-ball-dot" title="Has the ball" aria-hidden="true"></i></span>
        <b class="n">0</b>
      </span>
      <span class="turn">Turn 1</span>
      <span class="team away" title="Red team">
        <b class="n">0</b>
        <span class="who"><i class="has-ball-dot" title="Has the ball" aria-hidden="true"></i><span class="name">CPU</span></span>
      </span>
    </div>
    <p class="net-status" role="status" aria-live="polite" hidden></p>
    <button type="button" class="go">
      <span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg></span>
      <span class="label">Go</span>
      <span class="badge" hidden>0</span>
    </button>`;
  container.appendChild(bar);
  const goButton = bar.querySelector('.go');
  goButton.addEventListener('click', go);
  // Enter also plays the turn (unless a button has the focus and Enter would press that).
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.repeat && document.activeElement?.tagName !== 'BUTTON') go();
  });

  /** Shows the score, who has the ball, the turn and what the Go button can do now. */
  function updateControls() {
    const moves = plans.size + (ballPlan ? 1 : 0);
    const owner = holder()?.team;
    for (const team of [USER, CPU]) {
      const side = bar.querySelector(`.team.${team}`);
      side.querySelector('.n').textContent = score[team];
      side.classList.toggle('has-ball', owner === team);
    }
    bar.querySelector('.turn').textContent = `Turn ${turn}`;
    bar.querySelector(`.team.${USER} .name`).textContent = 'You';
    bar.querySelector(`.team.${CPU} .name`).textContent = !online ? 'CPU'
      : (online.role === 'host' ? !!guestPlan : hostHold) ? 'Ready ✓' : 'Friend';
    const status = bar.querySelector('.net-status');
    const friendReady = online?.role === 'host' ? !!guestPlan : hostHold;
    status.hidden = !online;
    status.className = 'net-status' + (locked ? ' waiting' : friendReady ? ' ready' : '');
    status.textContent = !online ? ''
      : phase === 'run' ? 'Playing the turn…'
      : phase === 'goal' ? 'Goal!'
      : locked ? 'Waiting for your friend…'
      : friendReady ? 'Your friend is ready. Press Go!'
      : 'Plan your moves, then press Go';

    const planning = phase === 'plan';
    goButton.disabled = !planning || locked;
    goButton.classList.toggle('ready', planning && !locked && moves > 0);
    goButton.classList.toggle('running', phase === 'run');
    goButton.classList.toggle('goal', phase === 'goal');
    goButton.classList.toggle('waiting', planning && locked);
    goButton.querySelector('.label').textContent = phase === 'run' ? 'Playing' : phase === 'goal' ? 'Goal!' : locked ? 'Waiting…' : 'Go';
    const badge = goButton.querySelector('.badge');
    badge.hidden = !(planning && !locked && moves > 0);
    badge.textContent = moves;
    goButton.setAttribute('aria-label', planning
      ? (moves ? `Play ${moves} planned move${moves === 1 ? '' : 's'}` : 'Play the turn with no planned moves')
      : goButton.querySelector('.label').textContent);
    if (phase !== 'run') goButton.style.setProperty('--progress', 0);
  }

  // --- Picking and planning with the pointer ---------------------------------

  /** The element of yours under a point: the ball (when you have it) or one of your players. */
  function pick(pt) {
    if (userHasBall() && dist(pt, ball) <= B + 8) return 'ball';
    let best = null;
    let bestDist = R + 6;
    for (const p of players) {
      if (p.team !== USER) continue;
      const d = dist(pt, p);
      if (d <= bestDist) { best = p; bestDist = d; }
    }
    return best;
  }

  /** A planned spot under a point, if any. */
  function ghostAt(pt) {
    if (ballPlan && dist(pt, ballPlan) <= B + 8) return 'ball';
    for (const [p, plan] of plans) if (dist(pt, plan) <= R) return p;
    return null;
  }

  function setTarget(sel, pt) {
    if (sel === 'ball') setBallPlan(pt.x, pt.y);
    else setPlayerPlan(sel, pt.x, pt.y);
  }

  function clearPlan(sel) {
    if (sel === 'ball') ballPlan = null;
    else plans.delete(sel);
  }

  let drag = null;

  S.canvas.addEventListener('pointerdown', (e) => {
    if (phase !== 'plan' || locked) return;
    const pt = S.toPitch(e.clientX, e.clientY);
    const hit = pick(pt);
    if (hit) {
      drag = { hit, wasSelected: selected === hit, x: e.clientX, y: e.clientY, moved: false };
      selected = hit;
      S.canvas.setPointerCapture?.(e.pointerId);
    } else {
      const ghost = ghostAt(pt);
      if (ghost) { clearPlan(ghost); if (selected === ghost) selected = null; }
      else if (selected) setTarget(selected, pt);
    }
    updateControls();
    S.drawScene();
  });

  S.canvas.addEventListener('pointermove', (e) => {
    if (!drag || phase !== 'plan' || locked) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true;
    if (drag.moved) {
      setTarget(drag.hit, S.toPitch(e.clientX, e.clientY));
      updateControls();
      S.drawScene();
    }
  });

  function endDrag() {
    if (!drag) return;
    // Tapping the piece that was already selected lets go of it.
    if (!drag.moved && drag.wasSelected) selected = null;
    drag = null;
    S.drawScene();
  }
  S.canvas.addEventListener('pointerup', endDrag);
  S.canvas.addEventListener('pointercancel', endDrag);

  // --- Drawing the plans ----------------------------------------------------

  function ghost(ctx, x, y, r, color, fill, number) {
    ctx.globalAlpha = S.theme().planOpacity * 0.5;
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = S.theme().planOpacity;
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    // The player's number on his planned spot, so you can tell whose it is.
    if (number !== undefined) S.drawNumber(number, x, y, color);
  }

  function path(ctx, a, b, color) {
    ctx.globalAlpha = S.theme().planOpacity;
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }

  hooks.under = function () {
    if (phase !== 'plan') return;
    const ctx = S.ctx;
    const th = S.theme();
    ctx.save();
    ctx.lineWidth = th.planWidth;
    ctx.setLineDash([6, 5]);

    // How far the selected piece can go.
    if (selected) {
      const from = selected === 'ball' ? ball : selected;
      const reach = selected === 'ball' ? MAX_KICK : MAX_MOVE;
      ctx.save();
      ctx.beginPath();
      ctx.rect(FIELD.left, FIELD.top, FIELD.right - FIELD.left, FIELD.bottom - FIELD.top);
      ctx.clip();
      ctx.globalAlpha = th.planOpacity * 0.4;
      ctx.strokeStyle = selected === 'ball' ? th.ball.line : th[USER].line;
      ctx.beginPath(); ctx.arc(from.x, from.y, reach, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    for (const [p, plan] of plans) {
      const color = plan.blocked ? th.blockedLine : th[p.team].line;
      path(ctx, p, plan, color);
      ghost(ctx, plan.x, plan.y, R, color, th[p.team].fill, p.number);
    }
    if (ballPlan) {
      const color = ballPlan.blocked ? th.blockedLine : th.ball.line;
      path(ctx, ball, ballPlan, color);
      ghost(ctx, ballPlan.x, ballPlan.y, B, color, th.ball.fill);
    }
    ctx.restore();
  };

  hooks.over = function () {
    if (phase !== 'plan' || !selected) return;
    const ctx = S.ctx;
    const at = selected === 'ball' ? ball : selected;
    ctx.save();
    ctx.strokeStyle = S.theme().selectLine;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(at.x, at.y, (selected === 'ball' ? B : R) + 5, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  };

  // --- Start ----------------------------------------------------------------

  kickoff(USER);
  updateControls();
  S.drawScene();

  // The planning and turn functions, for tests and for building on.
  window.FootballPlay = {
    go, playInstant, step, pick, holder, startOnline, stopOnline, receive,
    get online() { return online; },
    setPlayerPlan, setBallPlan, limitPlayer, limitBall, planCpu,
    select(sel) { selected = sel; S.drawScene(); },
    get state() { return { phase, selected, score, plans, ballPlan }; },
    constants: { TOUCH_REACH, MAX_MOVE, MAX_KICK, GAP, CONTACT, POSSESS, TURN_SECONDS },
  };
})();
