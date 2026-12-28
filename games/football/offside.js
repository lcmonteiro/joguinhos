(function () {
  // Offside. When a pass or shot leaves the foot, a team-mate is in an offside position
  // if he is in the other half, nearer to their goal line than the ball and than all
  // but one of the opponents (the keeper counts). Level is onside. It is only an offence
  // if he then gets that ball: the other team gets a free kick where he touched it.
  // There is no offside from a throw-in, a goal kick or a corner (rules.js).
  const F = window.Football;
  const S = window.FootballScene;
  const { FIELD, BALL_R: B, scene } = S;
  const { players, ball } = scene;
  const { CONTACT, REACH_Z } = F.constants;
  const match = F.match;
  const LEVEL = 1; // this little beyond the line is still level

  /** The x of the offside line for `team`, now: beyond it, a team-mate is offside. */
  function line(team) {
    const { dir } = S.TEAMS[team];
    const rivals = players.filter((p) => p.team !== team).map((p) => p.x * dir).sort((a, b) => b - a);
    return Math.max(rivals[1], ball.x * dir, FIELD.cx * dir) * dir;
  }

  const beyond = (p) => (p.x - line(p.team)) * S.TEAMS[p.team].dir > LEVEL;

  /** Who would be offside if `passer` played the ball now. */
  const positions = (passer) => players.filter((p) => p.team === passer.team && p !== passer && beyond(p));

  /** `p` has played or been hit by the ball: an offence, or the end of the danger. */
  function touched(run, p) {
    if (match.offside.includes(p)) run.offside = p;
    else match.offside = [];
  }

  /** After each step of a turn: whether somebody has the ball, or has run into it. */
  function check(run) {
    if (run.offside || !match.offside.length || ball.z > REACH_Z) return;
    // A ball on its way past somebody is not his: turn.js sees who it hits.
    const passing = run.ball && !run.ball.stopped && run.t < window.FootballConfig.time.TURN_SECONDS;
    const flying = passing || (run.hop && !run.hop.done);
    const touching = match.offside.find((p) => Math.hypot(p.x - ball.x, p.y - ball.y) <= CONTACT + B / 7);
    const has = flying ? null : run.dribble?.p || F.holder() || touching;
    if (has) touched(run, has);
  }

  F.offside = { line, beyond, positions, touched, check };
})();
