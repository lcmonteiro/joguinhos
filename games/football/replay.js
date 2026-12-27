(function () {
  // The replay of a goal. Every turn played is recorded, and after a goal the last
  // ones are played again, leaving a fading wake behind each player and the ball,
  // so that by the goal the whole move can be seen. It can be paused and
  // gone through turn by turn, and the last picture stays up until Continue.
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

  const SAMPLE = 5;              // distance between the points a wake is drawn through
  // The wakes are painted on a layer of their own, so that where a wake runs over
  // itself or another the colour does not pile up.
  const layer = document.createElement('canvas').getContext('2d');

  /**
   * The points something passed by, turn by turn, up to frame `last` of clip
   * `index`, each with its age: 0 at the start of the move, 1 now.
   */
  function wayOf(clips, index, last, pointOf) {
    let before = 0;              // time played before the clip
    const parts = [];
    for (let c = 0; c <= index; c++) {
      const { frames } = clips[c];
      const to = c === index ? last : frames.length - 1;
      const points = [];
      for (let k = 0; k <= to; k++) {
        const [x, y] = pointOf(frames[k]);
        const prev = points[points.length - 1];
        if (prev && k < to && Math.hypot(x - prev.x, y - prev.y) < SAMPLE) continue;
        points.push({ x, y, time: before + frames[k].t });
      }
      before += lengthOf(clips[c]);
      parts.push(points);
    }
    const now = before - lengthOf(clips[index]) + clips[index].frames[last].t || 1;
    for (const points of parts) for (const p of points) p.age = p.time / now;
    return parts;
  }

  /**
   * A wake behind something: thin and faint where the move started, wide and strong
   * where it is now. `tail` and `head` are the widths at those two ends.
   */
  function wake(parts, color, tail, head, strength) {
    layer.strokeStyle = color;
    for (const points of parts) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.3) continue; // stood still
        layer.beginPath();
        layer.moveTo(a.x, a.y);
        layer.lineTo(b.x, b.y);
        layer.lineWidth = tail + (head - tail) * b.age;
        // Each piece takes the place of what was under it: the newest is on top.
        layer.globalCompositeOperation = 'destination-out';
        layer.globalAlpha = 1;
        layer.stroke();
        layer.globalCompositeOperation = 'source-over';
        layer.globalAlpha = strength * (0.2 + 0.8 * b.age);
        layer.stroke();
      }
    }
  }

  /** The dashed line down the middle of a wake, along the way that was gone. */
  function centreLine(parts, color) {
    const ctx = S.ctx;
    ctx.strokeStyle = color;
    for (const points of parts) {
      // Standing still draws nothing.
      if (!points.some((p) => Math.hypot(p.x - points[0].x, p.y - points[0].y) > 4)) continue;
      ctx.beginPath();
      for (const p of points) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }

  function trails(clips, index, last) {
    const ctx = S.ctx;
    const th = S.theme();
    const { width, height } = S.canvas;
    layer.canvas.width = width;  // setting the size also wipes the layer
    layer.canvas.height = height;
    layer.setTransform(ctx.getTransform());
    layer.lineCap = 'round';
    const ways = players.map((p, i) => wayOf(clips, index, last, (f) => f.players[i]));
    const ballWay = wayOf(clips, index, last, (f) => lifted(f.ball));
    players.forEach((p, i) => wake(ways[i], th[p.team].line, 3, S.PLAYER_R * 1.2, 0.55));
    wake(ballWay, th.ball.line, 2, S.BALL_R * 1.4, 0.75);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
    // The centre lines go over all the wakes, so that each way can be followed.
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    players.forEach((p, i) => centreLine(ways[i], th[p.team].number));
    centreLine(ballWay, th.ball.fill);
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
    F.controls.replayProgress(index, Math.min(1, t / (lengthOf(clip) || 1)));
    S.drawScene();
  }

  // --- Playing --------------------------------------------------------------

  const lengthOf = (clip) => clip.frames[clip.frames.length - 1].t;
  const lastIndex = () => show.clips.length - 1;
  const atEnd = () => show.index === lastIndex() && show.t >= lengthOf(show.clips[show.index]);

  /** Plays on from where it is, or from the beginning when it is at the end. */
  function play() {
    if (atEnd()) { show.index = 0; show.t = 0; }
    show.stage = 'playing';
    draw(show.index, show.t);
    F.controls.update();
    let last = performance.now();
    function frame(now) {
      show.t += Math.min((now - last) / 1000, 0.05) * SPEED;
      last = now;
      // A short stop between turns, so that each step of the move can be told apart.
      while (show.index < lastIndex() && show.t >= lengthOf(show.clips[show.index]) + STEP_PAUSE) {
        show.t -= lengthOf(show.clips[show.index]) + STEP_PAUSE;
        show.index++;
        F.controls.update(); // the step counter
      }
      if (atEnd()) { hold(); return; }
      draw(show.index, show.t);
      show.frame = requestAnimationFrame(frame);
    }
    show.frame = requestAnimationFrame(frame);
  }

  /** Stands still where it is. At the end of the move it is 'holding', for Continue. */
  function pause() {
    cancelAnimationFrame(show.frame);
    show.t = Math.min(show.t, lengthOf(show.clips[show.index]));
    show.stage = atEnd() ? 'holding' : 'paused';
    draw(show.index, show.t);
    F.controls.update();
  }

  /** The end of the move, with every wake on the pitch. */
  function hold() {
    show.index = lastIndex();
    show.t = lengthOf(show.clips[show.index]);
    pause();
  }

  const watching = () => Boolean(show) && show.stage !== 'waiting';

  function toggle() {
    if (!watching()) return;
    if (show.stage === 'playing') pause();
    else play();
  }

  /**
   * One turn back (dir -1) or forward (1), and stands there: back goes to the start
   * of the turn on show, or of the one before when already there; forward the same
   * with the ends.
   */
  function step(dir) {
    if (!watching()) return;
    if (dir < 0) {
      if (show.t <= 0 && show.index > 0) show.index--;
      show.t = 0;
    } else {
      if (show.t >= lengthOf(show.clips[show.index]) && show.index < lastIndex()) show.index++;
      show.t = lengthOf(show.clips[show.index]);
    }
    pause();
  }

  /**
   * Replays the turns recorded since the last goal, after `delay` ms, and calls
   * then() once it has been watched. False when there is nothing to show.
   */
  function start(then, delay) {
    if (!history.length) return false;
    show = { clips: history, index: 0, t: 0, stage: 'waiting', then };
    history = [];
    show.timer = setTimeout(play, delay);
    return true;
  }

  /** The button: skips to the whole picture, or leaves it. */
  function next() {
    if (show?.stage === 'playing' || show?.stage === 'paused') hold();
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
    record, finish, start, next, clear, toggle, step,
    /** null, or 'waiting' (the goal has just gone in), 'playing', 'paused' or 'holding'. */
    get stage() { return show?.stage ?? null; },
    /** Which turn of the replay is on show, and out of how many. */
    get turn() { return show && { at: show.index + 1, of: show.clips.length }; },
  };
})();
