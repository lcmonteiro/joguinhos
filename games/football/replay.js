(function () {
  // The replay of a goal. Every turn played is recorded, and after a goal the last
  // ones are played again, drawing behind each player and the ball the way they
  // came, so that by the goal the whole move can be seen. The last picture stays up
  // until Continue is pressed.
  //
  // It only changes what is drawn (scene.view in game.js): the match underneath is
  // never touched, so online each phone watches its own replay.
  const F = window.Football;
  const S = window.FootballScene;
  const match = F.match;
  const { players, ball } = S.scene;
  const { TURNS, SPEED, STEP_PAUSE } = window.FootballConfig.replay;

  let history = [];              // the last turns played: { run, energy, frames, done }
  let show = null;               // the replay being shown: { clips, stage, then, ... }

  // --- Recording ------------------------------------------------------------

  /**
   * Notes where everything is in the turn being played. Call after each step of it.
   * Returns true once the ball is in a goal or out, where the recording stops.
   */
  function record(run) {
    let clip = history[history.length - 1];
    if (clip?.run !== run) {
      clip = { run, energy: players.map((p) => p.energy), frames: [], done: false };
      history = [...history, clip].slice(-TURNS);
    }
    if (clip.done) return true;
    clip.frames.push({
      t: run.t,
      players: players.map((p) => [p.x, p.y, S.headingOf(p)]),
      ball: [ball.x, ball.y, ball.z],
    });
    clip.done = Boolean(F.turn.goalScoredBy()) || Boolean((run.ball || run.hop) && F.ballIsOut());
    return clip.done;
  }

  /**
   * Online, the guest may get the host's result before its own turn has played to
   * the end: this plays the rest at once, so that the recording is whole.
   */
  function finish(run) {
    while (!record(run) && run.t < run.end) F.turn.advance(run, F.turn.TICK);
  }

  // --- Drawing --------------------------------------------------------------

  /** Where a recorded ball is drawn: lifted up the screen when in the air. */
  const lifted = ([x, y, z]) => [x + z * (S.isTurned() ? 0.7 : -0.7), y];

  /** The way something came, over the turns up to frame `last` of clip `index`. */
  function trail(clips, index, last, pointOf, color, dash) {
    const ctx = S.ctx;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    for (let c = 0; c <= index; c++) {
      const { frames } = clips[c];
      const to = c === index ? last : frames.length - 1;
      const points = frames.slice(0, to + 1).map(pointOf);
      const [sx, sy] = points[0];
      if (!points.some(([x, y]) => Math.hypot(x - sx, y - sy) > 4)) continue; // stood still
      ctx.setLineDash(dash);
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.stroke();
      // A dot where each turn's part of the way starts.
      ctx.setLineDash([]);
      S.circle(sx, sy, 3.5);
      ctx.fill();
    }
  }

  function trails(clips, index, last) {
    const ctx = S.ctx;
    const th = S.theme();
    ctx.save();
    ctx.globalAlpha = 0.6;
    players.forEach((p, i) => trail(clips, index, last, (f) => f.players[i], th[p.team].line, []));
    ctx.globalAlpha = 0.9;
    trail(clips, index, last, (f) => lifted(f.ball), th.ball.line, [2, 6]);
    ctx.restore();
  }

  /** Draws the moment `t` seconds into clip `index`. */
  function draw(index, t) {
    const { clips } = show;
    const clip = clips[index];
    let last = 0;
    while (last + 1 < clip.frames.length && clip.frames[last + 1].t <= t) last++;
    const frame = clip.frames[last];
    S.scene.view = {
      players: players.map((p, i) => {
        const [x, y, heading] = frame.players[i];
        return { ...p, x, y, heading, energy: clip.energy[i] };
      }),
      ball: { r: ball.r, x: frame.ball[0], y: frame.ball[1], z: frame.ball[2] },
      under: () => trails(clips, index, last),
    };
    S.drawScene();
  }

  // --- Playing --------------------------------------------------------------

  const lengthOf = (clip) => clip.frames[clip.frames.length - 1].t;

  function play() {
    show.stage = 'playing';
    F.controls.update();
    let index = 0;
    let t = 0;
    let last = performance.now();
    draw(0, 0);
    function frame(now) {
      t += Math.min((now - last) / 1000, 0.05) * SPEED;
      last = now;
      // A short stop between turns, so that each step of the move can be told apart.
      while (index < show.clips.length - 1 && t >= lengthOf(show.clips[index]) + STEP_PAUSE) {
        t -= lengthOf(show.clips[index]) + STEP_PAUSE;
        index++;
      }
      if (index === show.clips.length - 1 && t >= lengthOf(show.clips[index])) { hold(); return; }
      draw(index, t);
      show.frame = requestAnimationFrame(frame);
    }
    show.frame = requestAnimationFrame(frame);
  }

  /** The end of the move, with every trail on the pitch, until Continue. */
  function hold() {
    cancelAnimationFrame(show.frame);
    show.stage = 'holding';
    const index = show.clips.length - 1;
    draw(index, lengthOf(show.clips[index]));
    F.controls.update();
  }

  /**
   * Replays the turns recorded since the last goal, after `delay` ms, and calls
   * then() once it has been watched. False when there is nothing to show.
   */
  function start(then, delay) {
    if (!history.length) return false;
    show = { clips: history, stage: 'waiting', then };
    history = [];
    show.timer = setTimeout(play, delay);
    return true;
  }

  /** The button: skips to the whole picture, or leaves it. */
  function next() {
    if (show?.stage === 'playing') hold();
    else if (show?.stage === 'holding') {
      const { then } = show;
      show = null;
      delete S.scene.view;
      then?.();
      // Online the other phone may have moved on while this one was watching.
      if (match.phase !== 'goal') S.setTurned(F.endsChanged());
      F.controls.update();
      S.drawScene();
    }
  }

  /** Drops the replay and the recordings: a new match. */
  function clear() {
    clearTimeout(show?.timer);
    cancelAnimationFrame(show?.frame);
    show = null;
    history = [];
    delete S.scene.view;
  }

  F.replay = {
    record, finish, start, next, clear,
    /** null, or 'waiting' (the goal has just gone in), 'playing' or 'holding'. */
    get stage() { return show?.stage ?? null; },
  };
})();
