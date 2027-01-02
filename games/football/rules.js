(function () {
  // The football rules and the state of the match, shared by every other file here:
  // how far things may go, who has the ball, the plans for this turn and the kick-off.
  // Nothing here touches the page.
  const S = window.FootballScene;
  const { dist, clamp, sweep, nearest, freeSpot } = window.Physics;
  const { FIELD, GOAL_HALF, GOAL_DEPTH, PLAYER_R: R, BALL_R: B, scene, ownLine } = S;
  const { players, ball } = scene;

  // The values are in config.js, by category.
  const { MAX_MOVE, OVAL } = window.FootballConfig.run;
  const { MAX_KICK } = window.FootballConfig.kick;
  const { NEUTRAL, TIRE, REST, KICK_EMPTY } = window.FootballConfig.energy;
  const { HOLD_FRONT, HOLD_BACK, LOOSE_EXTRA } = window.FootballConfig.ball;
  const { GAP } = window.FootballConfig.contact;
  const { BACK_OFF, THROW_AHEAD, MIN_PASS } = window.FootballConfig.restart;
  const { TOUCH_REACH } = window.FootballConfig.ball;
  const { PULL_RANGE } = window.FootballConfig.pull;
  const { TURN_SECONDS } = window.FootballConfig.time;
  const { BOX, BAR } = window.FootballConfig.board;
  const { REACH_Z } = window.FootballConfig.air;
  const { CHANGE_ENDS_AT, WIN_AT } = window.FootballConfig.match;
  const AREA = window.FootballConfig.area;
  // A player sees, runs, passes and shoots best forwards. So his reach is not a circle
  // but an oval with him at one of its two focus points, the long side the way he faces.
  // Distances are given for straight ahead; with OVAL at 0.35 he reaches 0.65 of them
  // to the side and 0.48 behind.
  const CONTACT = R + B;         // distance at which the ball touches a player
  const POSSESS = CONTACT + LOOSE_EXTRA; // further than this from a dribbler's feet the ball is loose
  const OUT_REACH = B + window.FootballConfig.kick.OUT_REACH; // how far past a line a pass or shot can be aimed

  const kickoffSpots = players.map((p) => ({ x: p.x, y: p.y }));
  const spotOf = (p) => kickoffSpots[players.indexOf(p)];

  const match = {
    phase: 'plan',               // 'plan' | 'run' | 'goal' | 'out' | 'over'
    turn: 1,                     // which turn of the match is being planned
    score: { home: 0, away: 0 },
    plans: new Map(),            // player -> { x, y }
    ballPlan: null,              // { x, y } or null: a pass or shot
    selected: null,              // a player, 'ball' or null
    throwIn: null,               // the player about to take a throw-in, ball on his head
    kicker: null,                // the player about to take a kick-off: the ball has to be passed
    offside: [],                 // who was in an offside position when the ball was last passed
    noOffside: false,            // the next turn takes a throw-in, goal kick or corner
    call: null,                  // { x, y }: where an offside was, during the pause after it
    zone: null,                  // { x, y, team }: for a restart turn, only `team` may come near
    pending: null,               // the team that restarts after the pause for a goal or a ball out
    run: null,                   // the turn being played out (see turn.js)
    // The team you control: blue ('home') alone or as the host of an online match,
    // red ('away') as the guest of one.
    me: 'home',
    online: null,                // null when playing the computer, else { role, send } (see sync.js)
    locked: false,               // online: you pressed Go and wait for the other player
    offline: false,              // online: the link dropped and is being restored
  };

  const other = (team) => (team === 'home' ? 'away' : 'home');

  // --- The score ------------------------------------------------------------

  /** Whether a team has scored enough for both to have changed ends. */
  const endsChanged = () => Math.max(match.score.home, match.score.away) >= CHANGE_ENDS_AT;
  /** The team that has won the match, if any. */
  const winner = () => ['home', 'away'].find((team) => match.score[team] >= WIN_AT) || null;

  // --- Who has the ball -----------------------------------------------------

  // Nobody has a ball that is up in the air (ball.z, see bounce.js).
  // How far p reaches for it: an oval of its own, rounder than the others, so that a
  // ball touching him is always within reach, whichever way he faces.
  const holdReach = (p) => ovalReach(p, ball.x, ball.y, HOLD_FRONT, HOLD_BACK);

  function holder() {
    if (ball.z > REACH_Z) return null;
    let best = null;
    let share = 1;               // how far into his reach the ball is: the deepest wins
    for (const p of players) {
      const s = dist(p, ball) / holdReach(p);
      if (s <= share) { best = p; share = s; }
    }
    return best;
  }

  // --- Where things may go --------------------------------------------------

  /** By how much p's oval stretches a distance in the direction of (x, y), seen from `from`. */
  const stretch = (p, x, y, from = p) =>
    (1 - OVAL) / (1 - OVAL * Math.cos(Math.atan2(y - from.y, x - from.x) - S.headingOf(p)));
  /** How far p's oval goes towards (x, y), given how far it goes in front of him and behind. */
  function ovalReach(p, x, y, front, back) {
    const angle = Math.atan2(y - p.y, x - p.x) - S.headingOf(p);
    return (2 * front * back) / (front + back - (front - back) * Math.cos(angle));
  }
  /** The furthest p can run straight ahead, with the energy he has. */
  const maxMove = (p) => MAX_MOVE * p.energy;
  /** The furthest p can send the ball straight ahead, with the energy he has. */
  const maxKick = (p) => MAX_KICK * (KICK_EMPTY + (1 - KICK_EMPTY) * p.energy);

  /**
   * p's energy after a turn in which he runs to `plan` (nowhere when there is none).
   * The scale is always the same: the furthest anybody can run, straight ahead and fresh.
   */
  function energyAfter(p, plan) {
    const share = plan ? Math.min(1, dist(p, plan) / MAX_MOVE) : 0;
    const change = share > NEUTRAL
      ? -TIRE * (share - NEUTRAL) / (1 - NEUTRAL)
      : REST * (NEUTRAL - share) / NEUTRAL;
    return Math.round(clamp(p.energy + change, 0, 1) * 1000) / 1000;
  }

  /** How far the ball can be sent towards (x, y): the oval of whoever has it, around the ball. */
  function kickReach(x, y) {
    const p = holder();
    return p ? maxKick(p) * stretch(p, x, y, ball) : MAX_KICK;
  }

  /** Whether (x, y) is inside the lines, at least `margin` away from them. */
  const onPitch = (x, y, margin) => x >= FIELD.left + margin && x <= FIELD.right - margin
    && y >= FIELD.top + margin && y <= FIELD.bottom - margin;
  /** The point of the pitch nearest to (x, y), at least `margin` inside the lines. */
  const clampToPitch = (x, y, margin) => ({
    x: clamp(x, FIELD.left + margin, FIELD.right - margin),
    y: clamp(y, FIELD.top + margin, FIELD.bottom - margin),
  });

  /** Whether a player standing at (x, y) is in `team`'s own small area. */
  function inArea(team, x, y) {
    const fromLine = (x - ownLine(team)) * S.TEAMS[team].dir;
    return fromLine >= 0 && fromLine <= AREA.DEPTH && Math.abs(y - FIELD.cy) <= AREA.HALF;
  }

  /** Whether any part of a circle of radius r at (x, y) is in `team`'s own small area. */
  function touchesArea(team, x, y, r) {
    const fromLine = (x - ownLine(team)) * S.TEAMS[team].dir;
    return Math.hypot(Math.max(fromLine - AREA.DEPTH, -fromLine, 0), Math.max(Math.abs(y - FIELD.cy) - AREA.HALF, 0)) < r;
  }

  /**
   * Whether p may not plan a run that ends at (x, y): players run across the small
   * areas, and can be pushed or pulled into one and stay there, but can't plan to
   * finish in one, not even with the edge of his circle. `planned` also counts
   * team-mates on their way there.
   */
  function barred(p, x, y, planned = false) {
    if (p.keeper || AREA.MATES >= 4) return false; // 4 outfield players: no limit at all
    if (AREA.ATTACKERS && touchesArea(other(p.team), x, y, p.r)) return true;
    if (!touchesArea(p.team, x, y, p.r)) return false;
    return players.filter((q) => {
      if (q === p || q.team !== p.team || q.keeper) return false;
      const at = (planned && match.plans.get(q)) || q;
      return touchesArea(p.team, at.x, at.y, q.r);
    }).length >= AREA.MATES;
  }

  function playerOk(p, x, y) {
    if (!onPitch(x, y, R)) return false;
    // Around a restart opponents can't come in (one already inside may only move away).
    const { zone } = match;
    if (zone && p.team !== zone.team) {
      const d = Math.hypot(x - zone.x, y - zone.y);
      if (d < BACK_OFF && d < dist(p, zone)) return false;
    }
    if (p.keeper) {
      const fromLine = (x - ownLine(p.team)) * S.TEAMS[p.team].dir;
      if (fromLine > BOX - R || Math.abs(y - FIELD.cy) > BOX - R) return false;
    }
    return true;
  }

  /**
   * Limits a wish "player p goes to (tx, ty)" to what is allowed: inside his oval
   * and inside the pitch. Other players don't limit it: he may try any path,
   * and pushes past whoever he meets (jostle.js).
   * Returns { x, y } or null when the player would not move.
   */
  function limitPlayer(p, tx, ty) {
    if (p === match.throwIn) return null; // he throws before he moves
    const end = sweep(p, tx, ty, {
      maxDistance: maxMove(p) * stretch(p, tx, ty),
      inside: (x, y) => playerOk(p, x, y),
    });
    // A run that would finish in a small area stops short, on the way there.
    let { x, y, moved } = end;
    while (moved >= 3 && barred(p, x, y, true)) {
      const back = Math.max(0, moved - 2) / moved;
      x = p.x + (x - p.x) * back;
      y = p.y + (y - p.y) * back;
      moved -= 2;
    }
    if (moved < 3) return null;
    return { x, y };
  }

  /**
   * The edge of where p can run this turn: how far he gets in `rays` directions,
   * stopping where his way does (the lines, a restart's circle, a keeper's box).
   * The small areas, which he may cross but not end in, are not taken out here.
   */
  function walkable(p, rays = 180) {
    return Array.from({ length: rays }, (_, i) => {
      const a = (i / rays) * Math.PI * 2;
      const tx = p.x + Math.cos(a);
      const ty = p.y + Math.sin(a);
      const far = maxMove(p) * stretch(p, tx, ty);
      const end = sweep(p, p.x + Math.cos(a) * far, p.y + Math.sin(a) * far, {
        inside: (x, y) => playerOk(p, x, y), step: 1,
      });
      return { x: end.x, y: end.y };
    });
  }

  function ballOk(x, y) {
    if (onPitch(x, y, B)) return true;
    // Past the goal line only through the goal mouth, up to the back of the net.
    return Math.abs(y - FIELD.cy) <= GOAL_HALF - B
      && x >= FIELD.left - GOAL_DEPTH + B && x <= FIELD.right + GOAL_DEPTH - B;
  }

  /** Where a pass or shot can travel: the pitch, the goals and a little past every line. */
  function ballReach(x, y) {
    return ballOk(x, y) || (x >= FIELD.left - OUT_REACH && x <= FIELD.right + OUT_REACH
      && y >= FIELD.top - OUT_REACH + 5 && y <= FIELD.bottom + OUT_REACH - 5);
  }

  /** The whole ball is over a line, anywhere but into a goal. */
  function ballIsOut() {
    if (ball.y < FIELD.top - B || ball.y > FIELD.bottom + B) return true;
    const past = ball.x < FIELD.left - B || ball.x > FIELD.right + B;
    // In front of the goal it is out only when it flies over the bar.
    return past && (Math.abs(ball.y - FIELD.cy) > GOAL_HALF || ball.z > BAR);
  }

  /** How far the ball gets towards (tx, ty): at most kickReach, and a little past the lines at most. */
  function sweepBall(tx, ty, obstacles) {
    const end = sweep(ball, tx, ty, { obstacles, maxDistance: kickReach(tx, ty), inside: ballReach });
    return end.moved < 3 ? null : { x: end.x, y: end.y };
  }

  /**
   * Limits a wish "the ball goes to (tx, ty)". Players don't limit the path that
   * can be planned; one who is in the way when it plays out stops the ball (turn.js).
   * Returns { x, y } or null when the ball would not move.
   */
  function limitBall(tx, ty) {
    const end = sweepBall(inFront(tx), intoPitch(ty), []);
    // A kick-off is a real pass: a nudge to his own feet would be dribbling.
    return end && match.kicker && dist(ball, end) < MIN_PASS ? null : end;
  }

  /** A kick-off goes to the kicker's own half, which he is facing: never behind him. */
  function inFront(tx) {
    if (!match.kicker) return tx;
    return S.TEAMS[match.kicker.team].dir > 0 ? Math.min(tx, ball.x) : Math.max(tx, ball.x);
  }

  /** A throw-in can't be thrown outwards: keeps its target on the pitch side of the thrower. */
  function intoPitch(ty) {
    if (!match.throwIn) return ty;
    return match.throwIn.y < FIELD.cy ? Math.max(ty, ball.y) : Math.min(ty, ball.y);
  }

  /** Where the ball goes when a throw-in is played with no target: straight in. */
  const straightThrow = () => limitBall(ball.x, ball.y + (ball.y < FIELD.cy ? THROW_AHEAD : -THROW_AHEAD));

  /** Who a kick-off goes to when no other pass is chosen: the closest team-mate. */
  const kickoffMate = () => nearest(
    players.filter((p) => p.team === match.kicker.team && p !== match.kicker && !p.keeper), ball.x, ball.y,
  );

  /** It is your kick-off and no pass is planned yet: Go waits for it. */
  const passMissing = () => match.kicker?.team === match.me && !match.ballPlan;

  /** What happens to the ball when it has to be played and nothing was planned. */
  function forcedBall() {
    if (match.throwIn) return straightThrow();
    if (!match.kicker) return null;
    const mate = kickoffMate();
    return limitBall(mate.x, mate.y);
  }

  /** Where the ball would be stopped on its way to (tx, ty), with everybody standing still. */
  function firstStop(tx, ty) {
    const passer = holder();
    return sweepBall(inFront(tx), intoPitch(ty), [...S.posts, ...players.filter((p) => p !== passer)]);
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
    players.forEach((p, i) => { p.x = kickoffSpots[i].x; p.y = kickoffSpots[i].y; p.energy = 1; delete p.heading; });
    S.setTurned(endsChanged());
    match.throwIn = null;
    match.zone = null;
    match.offside = [];
    match.noOffside = false;
    match.call = null;
    ball.z = 0;
    ball.x = FIELD.cx;
    ball.y = FIELD.cy;
    // A forward of the team kicking off stands just over the halfway line, facing his
    // own half with the ball in front of him.
    const forward = players.filter((p) => p.team === team && !p.keeper)[3];
    forward.x = FIELD.cx + S.TEAMS[team].dir * (CONTACT + 1);
    forward.y = FIELD.cy;
    forward.heading = S.TEAMS[team].dir > 0 ? Math.PI : 0;
    match.kicker = forward;
  }

  // --- Restart after the ball goes out --------------------------------------

  /**
   * Gives the ball to `team` near where it left the pitch. Over a side line it is a
   * throw-in: the closest player stands at the line, facing straight in, with the ball
   * on his head. Behind its own end line its keeper takes a goal kick, and elsewhere
   * the closest player plays it. Opponents stand off.
   *
   * With `freeKick`, a spot on the pitch, it is a free kick from there (an offside).
   */
  function restart(team, freeKick = null) {
    if (freeKick) Object.assign(ball, clampToPitch(freeKick.x, freeKick.y, B));
    match.offside = [];
    match.noOffside = !freeKick; // every restart after a ball out is free of offside
    match.call = null;
    ball.z = 0;
    match.throwIn = null;
    match.kicker = null;
    match.zone = null;           // everybody has to be able to step away first
    const sideLine = (ball.y < FIELD.top - B || ball.y > FIELD.bottom + B)
      && ball.x >= FIELD.left - B && ball.x <= FIELD.right + B;
    const { dir } = S.TEAMS[team];
    const ownEnd = (ball.x - ownLine(team)) * dir < -B;
    const mine = players.filter((p) => p.team === team);
    let taker;
    if (sideLine) {
      const top = ball.y < FIELD.cy;
      const spot = { x: clamp(ball.x, FIELD.left + R, FIELD.right - R), y: top ? FIELD.top + R : FIELD.bottom - R };
      taker = nearest(mine.filter((p) => !p.keeper), spot.x, spot.y);
      Object.assign(taker, spot);
      Object.assign(ball, spot);
      match.throwIn = taker;
    } else if (ownEnd) {
      taker = mine.find((p) => p.keeper);
      ball.x = ownLine(team) + dir * 50;
      ball.y = FIELD.cy;
    } else {
      Object.assign(ball, clampToPitch(ball.x, ball.y, B));
      taker = nearest(mine.filter((p) => !p.keeper), ball.x, ball.y);
    }
    window.Football.posts.clear(); // out just beside a post, it is played from next to it
    // He stands on the pitch side of the ball (on his own goal's side for a goal kick
    // or a free kick).
    if (!sideLine) {
      const to = ownEnd || freeKick ? { x: ownLine(team), y: FIELD.cy } : { x: FIELD.cx, y: FIELD.cy };
      const len = dist(ball, to) || 1;
      Object.assign(taker, clampToPitch(
        ball.x + ((to.x - ball.x) / len) * (CONTACT + 1),
        ball.y + ((to.y - ball.y) / len) * (CONTACT + 1),
        R,
      ));
    }
    // Everybody else makes room.
    for (const p of players) {
      if (p === taker) continue;
      const keepOff = p.team === team ? CONTACT + 10 : BACK_OFF;
      const away = dist(p, ball) || 1;
      // freeSpot skips p itself among the obstacles.
      const spot = freeSpot(p, [...players, { x: ball.x, y: ball.y, r: keepOff - p.r }], {
        gap: GAP, maxRadius: 200, inside: (x, y) => playerOk(p, x, y),
        prefer: { x: (p.x - ball.x) / away, y: (p.y - ball.y) / away },
      });
      if (spot) { p.x = spot.x; p.y = spot.y; }
    }
    match.zone = { x: ball.x, y: ball.y, team };
    // A thrower looks square off the line; anybody else looks at the ball.
    taker.heading = sideLine
      ? (taker.y < FIELD.cy ? Math.PI / 2 : -Math.PI / 2)
      : Math.atan2(ball.y - taker.y, ball.x - taker.x);
  }

  window.Football = {
    // Values the other files and the tests read; all of them are listed here.
    constants: {
      MAX_MOVE, MAX_KICK, NEUTRAL, TIRE, REST, KICK_EMPTY, OVAL, GAP, CONTACT, POSSESS, HOLD_FRONT, HOLD_BACK, BACK_OFF,
      TOUCH_REACH, PULL_RANGE, REACH_Z, BAR, TURN_SECONDS,
    },
    match, inArea, touchesArea, barred, other, holder, stretch, ovalReach, maxMove, maxKick, energyAfter, kickReach, spotOf, onPitch, clampToPitch,
    ballOk, playerOk, walkable, limitPlayer, limitBall, firstStop, setPlayerPlan, setBallPlan, forcedBall, kickoffMate, passMissing, clearPlans, kickoff, ballIsOut, restart,
    endsChanged, winner,
  };
})();
