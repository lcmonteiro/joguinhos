(function () {
  // Rules with the ball. A rule gets the turn (see registry.js) and writes plans.
  // A rule for the player on the ball returns true when it has decided what he does.
  const F = window.Football;
  const { dist, clamp, lerp } = window.Physics;
  const { FIELD, scene } = window.FootballScene;
  const { players, ball } = scene;
  const { MAX_MOVE, MAX_KICK, CONTACT } = F.constants;
  const { kickReach, limitPlayer, setPlayerPlan, setBallPlan, holder } = F;
  const { room, open, assign, inside } = F.botTools;

  /** "Big house": the places of the team with the ball, far apart. */
  function bigHouse(count, wing) {
    const top = FIELD.top + wing;
    const bottom = FIELD.bottom - wing;
    if (count > 3) {
      // The keeper has it: two wide at the back, two up the pitch.
      return [
        inside(FIELD.right - 160, top), inside(FIELD.right - 160, bottom),
        inside(FIELD.cx - 40, FIELD.cy - 110), inside(FIELD.cx - 40, FIELD.cy + 110),
      ];
    }
    // One on each wing, and the third ahead (ball at the back) or behind (ball up front).
    return [
      inside(ball.x - 100, top), inside(ball.x - 100, bottom),
      inside(ball.x > FIELD.cx ? ball.x - 230 : ball.x + 160, FIELD.cy),
    ];
  }

  /**
   * Into empty space: of the spots p can reach this turn, the one that is near his
   * place in the shape, away from everybody and open to a pass.
   */
  function intoSpace(p, place, taken) {
    const spots = [p, limitPlayer(p, place.x, place.y)];
    for (const radius of [50, 100, MAX_MOVE]) {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        spots.push(limitPlayer(p, p.x + Math.cos(a) * radius, p.y + Math.sin(a) * radius));
      }
    }
    let best = null;
    for (const spot of spots) {
      if (!spot) continue;
      const mates = Math.min(...taken.map((t) => dist(t, spot)));
      const value = Math.min(room(spot), 100) + Math.min(mates, 130) * 0.6
        + (dist(spot, ball) <= kickReach(spot.x, spot.y) && open(spot, holder(), p) ? 40 : 0) - dist(spot, place) * 0.9;
      if (!best || value > best.value) best = { spot, value };
    }
    return best.spot;
  }

  /** Players off the ball spread out into the "big house". */
  function spreadOut(turn) {
    const { owner, field } = turn;
    // The one a kick-off is for waits for it.
    const receiver = owner === F.match.kicker ? F.kickoffMate() : null;
    const others = field.filter((p) => p !== owner && p !== receiver);
    // Where team-mates will be: each new run keeps away from these.
    const taken = [owner, ...(receiver ? [receiver] : [])];
    // Nobody is sent beyond the offside line (red attacks to the left).
    const line = F.offside.line(F.bot.team);
    const places = bigHouse(others.length, turn.settings.wing).map((at) => ({ x: Math.max(at.x, line), y: at.y }));
    for (const [p, place] of assign(others, places)) {
      const spot = intoSpace(p, place, taken);
      setPlayerPlan(p, spot.x, spot.y);
      taken.push(spot);
    }
  }

  // --- The player on the ball -----------------------------------------------

  /** The best team-mate to pass to, aiming where he is going; `ok` filters the choices. */
  function bestPass({ owner, field, settings }, ok = () => true) {
    let best = null;
    for (const r of field) {
      // Not to one who is offside (there is none from a throw-in or goal kick).
      if (r === owner || (!F.match.noOffside && F.offside.beyond(r))) continue;
      const to = F.match.plans.get(r) || { x: r.x, y: r.y };
      const gain = ball.x - to.x; // how much nearer the goal
      const free = room(to);
      if (dist(ball, to) < 60 || free < settings.free || !ok(gain) || !open(to, owner, r)) continue;
      const value = gain + Math.min(free, 120);
      if (!best || value > best.value) best = { r, to, value };
    }
    return best;
  }

  const play = (pass) => Boolean(pass && setBallPlan(pass.to.x, pass.to.y));

  function kickOff() {
    const mate = F.kickoffMate();
    return Boolean(setBallPlan(mate.x, mate.y));
  }

  /** Close enough: shoot, unless somebody is right in the way. */
  function shoot({ owner, settings }) {
    if (owner.x - FIELD.left >= settings.shootFrom) return false;
    const x = FIELD.left - 12;
    const y = FIELD.cy + (Math.random() - 0.5) * 90;
    // Not when he faces away and would not get the ball near the goal.
    if (kickReach(x, y) < 0.85 * dist(ball, { x, y })) return false;
    const stop = F.firstStop(x, y);
    return Boolean(stop && dist(ball, stop) > 80 && setBallPlan(x, y));
  }

  const passForward = (turn) => play(bestPass(turn, (gain) => gain > 50));
  /** For a thrower or a keeper, who have to get rid of it. */
  const passAnywhere = (turn) => play(bestPass(turn));
  /** Under pressure, sideways or back to a free team-mate beats losing it. */
  const passUnderPressure = (turn) => room(ball) < turn.settings.pressed && passAnywhere(turn);

  /** The keeper kicks it up the pitch. */
  function clear({ keeper }) {
    setBallPlan(keeper.x - MAX_KICK, clamp(ball.y + (Math.random() - 0.5) * 200, FIELD.top + 60, FIELD.bottom - 60));
    return true;
  }

  /** Runs with the ball into the space ahead. */
  function carry({ owner }) {
    const spots = [-0.9, -0.45, 0, 0.45, 0.9]
      .map((a) => limitPlayer(owner, owner.x - Math.cos(a) * 110, owner.y + Math.sin(a) * 110))
      .filter(Boolean);
    const value = (s) => (owner.x - s.x) + Math.min(room(s), 100) - Math.abs(s.y - FIELD.cy) * 0.15;
    spots.sort((a, b) => value(b) - value(a));
    // With no ball move planned he dribbles; if he can't move, he nudges it ahead.
    if (spots[0]) F.match.plans.set(owner, spots[0]);
    else setBallPlan(owner.x - (CONTACT + 1), owner.y);
    return true;
  }

  /** Tries the choices for the player on the ball in order, until one is taken. */
  const onBall = (...choices) => (turn) => { choices.some((choice) => choice(turn)); };

  F.botRules = { ...F.botRules, spreadOut, onBall, kickOff, shoot, passForward, passUnderPressure, passAnywhere, clear, carry };
})();
