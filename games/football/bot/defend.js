(function () {
  // Rules for the keeper and for defending. A rule gets the turn (see registry.js)
  // and writes plans.
  const F = window.Football;
  const { dist, clamp, lerp } = window.Physics;
  const { FIELD, scene } = window.FootballScene;
  const { players, ball } = scene;
  const { CONTACT } = F.constants;
  const { setPlayerPlan } = F;
  const { GOAL, CLEAR, foes, assign, goalSide, stayOff } = F.botTools;

  /**
   * Stay on the line facing the ball. He goes for it when it is close and he is
   * the nearest to it; then no other red player does.
   */
  function keep(turn) {
    const { keeper, field, owner, ours } = turn;
    // Nobody else may stay in the small area, so a ball in it is always his.
    turn.keeperGoes = !ours && (F.inArea(F.bot.team, ball.x, ball.y)
      || (dist(ball, keeper) < turn.settings.keeperOut && field.every((p) => dist(keeper, ball) < dist(p, ball))));
    if (turn.keeperGoes) setPlayerPlan(keeper, ball.x, ball.y);
    else setPlayerPlan(keeper, FIELD.right - 22, clamp(ball.y, FIELD.cy - 35, FIELD.cy + 35));
  }

  /**
   * "Small house", marking by zone: one covers on the ball's way to goal, and two
   * hold a zone each behind him. An opponent in a zone is marked from the goal
   * side, so that he is never left far away with a clear run at goal.
   */
  function smallHouse(defenders, { owner, settings }) {
    const middle = lerp(FIELD.cy, ball.y, 0.45);
    const zone = (y) => ({ x: clamp(ball.x + 150, FIELD.left + 60, FIELD.right - 90), y });
    const cover = goalSide(ball, CLEAR + 7);
    const places = [cover, zone(middle - 90), zone(middle + 90)];
    if (defenders.length > places.length) places.push(zone(middle));
    const pairs = assign(defenders, places);
    const targets = new Map(pairs);
    const free = pairs.filter(([, place]) => place !== cover);
    // The opponents off the ball, the nearest to goal first.
    const threats = foes()
      .filter((q) => !q.keeper && q !== owner && dist(q, ball) > CONTACT + 8 && q.x > ball.x - settings.behind)
      .sort((a, b) => dist(a, GOAL) - dist(b, GOAL));
    for (const q of threats) {
      let near = -1;
      free.forEach(([, place], i) => {
        if (dist(place, q) < settings.zone && (near < 0 || dist(place, q) < dist(free[near][1], q))) near = i;
      });
      if (near < 0) continue;
      const [[p]] = free.splice(near, 1);
      targets.set(p, goalSide(q, settings.mark));
    }
    for (const [p, place] of targets) {
      const spot = stayOff(p, place);
      setPlayerPlan(p, spot.x, spot.y);
    }
  }

  /**
   * Without the ball: one goes for it, getting goal side first, and the others
   * make the "small house". If the keeper is going, one of them covers instead.
   */
  function pressAndMark(turn) {
    const [presser, ...others] = [...turn.field].sort((a, b) => dist(a, ball) - dist(b, ball));
    if (turn.keeperGoes) {
      smallHouse([presser, ...others], turn);
      return;
    }
    const press = presser.x > ball.x ? ball : goalSide(ball, CONTACT - 6);
    setPlayerPlan(presser, press.x, press.y);
    smallHouse(others, turn);
  }

  F.botRules = { ...F.botRules, keep, pressAndMark };
})();
