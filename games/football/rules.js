(function () {
  // The football rules and the state of the match, shared by every other file here:
  // how far things may go, who has the ball, the plans for this turn and the kick-off.
  // Nothing here touches the page.
  const S = window.FootballScene;
  const { dist, sweep, nearest } = window.Physics;
  const { FIELD, GOAL_HALF, GOAL_DEPTH, PLAYER_R: R, BALL_R: B, scene } = S;
  const { players, ball } = scene;

  const MAX_MOVE = 150;          // how far a player can go in one turn
  const MAX_KICK = 300;          // how far the ball can go in one turn
  const GAP = 1;                 // space kept between two players that meet
  const CONTACT = R + B;         // distance at which the ball touches a player
  const POSSESS = CONTACT + 7;   // a player this close to the ball has it
  const BOX = 110;               // depth of the penalty area; keepers stay inside

  const kickoffSpots = players.map((p) => ({ x: p.x, y: p.y }));
  const spotOf = (p) => kickoffSpots[players.indexOf(p)];

  const match = {
    phase: 'plan',               // 'plan' | 'run' | 'goal'
    turn: 1,                     // which turn of the match is being planned
    score: { home: 0, away: 0 },
    plans: new Map(),            // player -> { x, y, blocked }
    ballPlan: null,              // { x, y, blocked } or null: a pass or shot
    selected: null,              // a player, 'ball' or null
    run: null,                   // the turn being played out (see turn.js)
    // The team you control: blue ('home') alone or as the host of an online match,
    // red ('away') as the guest of one.
    me: 'home',
    online: null,                // null when playing the computer, else { role, send } (see sync.js)
    locked: false,               // online: you pressed Go and wait for the other player
  };

  const other = (team) => (team === 'home' ? 'away' : 'home');

  // --- Who has the ball -----------------------------------------------------

  const holder = () => nearest(players, ball.x, ball.y, POSSESS);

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
    for (const [q, plan] of match.plans) {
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
   * pitch (or the goal) and stopping when it meets a player. The player on the ball
   * does not block it: he can play it in any direction, behind him too.
   */
  function limitBall(tx, ty) {
    const passer = holder();
    const end = sweep(ball, tx, ty, { obstacles: players.filter((p) => p !== passer), maxDistance: MAX_KICK, inside: ballOk });
    if (end.moved < 3) return null;
    return { x: end.x, y: end.y, blocked: !!end.hit };
  }

  function setPlayerPlan(p, x, y) {
    const plan = limitPlayer(p, x, y);
    if (plan) match.plans.set(p, plan);
    else match.plans.delete(p);
    return plan;
  }

  function setBallPlan(x, y) {
    match.ballPlan = limitBall(x, y);
    return match.ballPlan;
  }

  function clearPlans() {
    match.plans.clear();
    match.ballPlan = null;
  }

  // --- Kick-off -------------------------------------------------------------

  function kickoff(team) {
    players.forEach((p, i) => { p.x = kickoffSpots[i].x; p.y = kickoffSpots[i].y; delete p.heading; });
    ball.x = FIELD.cx;
    ball.y = FIELD.cy;
    // The team kicking off starts with a forward next to the ball.
    const forward = players.filter((p) => p.team === team && !p.keeper)[3];
    forward.x = FIELD.cx + (team === 'home' ? -1 : 1) * (CONTACT + 1);
    forward.y = FIELD.cy;
  }

  window.Football = {
    constants: { MAX_MOVE, MAX_KICK, GAP, CONTACT, POSSESS },
    match, other, holder, spotOf,
    ballOk, playerOk, limitPlayer, limitBall, setPlayerPlan, setBallPlan, clearPlans, kickoff,
  };
})();
