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
  const { TURNS, SPEED, STILL, GLIDE, EASE } = window.FootballConfig.replay;
  const { dist, clamp, lerp, smoothstep, angleDiff } = window.Physics;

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
  function wayOf(clips, index, last, pointOf, here) {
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
      // It ends exactly where the thing is now, between two recorded moments.
      if (c === index && here) {
        const [x, y] = pointOf(here);
        points.push({ x, y, time: before + here.t });
      }
      before += lengthOf(clips[c]);
      parts.push(points);
    }
    const now = before - lengthOf(clips[index]) + (here || clips[index].frames[last]).t || 1;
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

  function trails(clips, index, last, here) {
    const ctx = S.ctx;
    const th = S.theme();
    const { width, height } = S.canvas;
    layer.canvas.width = width;  // setting the size also wipes the layer
    layer.canvas.height = height;
    layer.setTransform(ctx.getTransform());
    layer.lineCap = 'round';
    const ways = players.map((p, i) => wayOf(clips, index, last, (f) => f.players[i], here));
    const ballWay = wayOf(clips, index, last, (f) => lifted(f.ball), here);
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

  // --- The timeline ----------------------------------------------------------

  // The turns are not replayed at the pace they were played, where everybody eases to
  // a stop at the end of each. They are laid end to end on one timeline, where time
  // goes by with the distance covered: fast through the slow starts and stops, so
  // that the movement never halts.

  const lengthOf = (clip) => clip.frames[clip.frames.length - 1].t;

  /** How far things went from one recorded moment to the next: the three that went furthest. */
  function moved(a, b) {
    const ways = a.players.map(([x, y], i) => Math.hypot(b.players[i][0] - x, b.players[i][1] - y));
    ways.push(Math.hypot(b.ball[0] - a.ball[0], b.ball[1] - a.ball[1]));
    ways.sort((m, n) => n - m);
    return (ways[0] + ways[1] + ways[2]) / 3;
  }

  /**
   * For each clip, `at`: the place on the timeline of each of its frames, in seconds.
   * Between two turns that don't join up (a restart) there is a short glide.
   */
  function timeline(clips) {
    // Time weighed by movement; STILL keeps a moment when nothing moves from vanishing.
    const weights = clips.map((c) => c.frames.slice(1).map((f, k) => moved(c.frames[k], f) + STILL * (f.t - c.frames[k].t)));
    const total = weights.flat().reduce((sum, w) => sum + w, 0) || 1;
    const seconds = clips.reduce((sum, c) => sum + lengthOf(c), 0);
    let at = 0;
    return clips.map((clip, c) => {
      if (c > 0) {
        const before = clips[c - 1].frames;
        const jump = moved(before[before.length - 1], clip.frames[0]);
        if (jump > 0.5) at += Math.min(GLIDE, jump / 100);
      }
      const places = [at];
      for (const w of weights[c]) places.push(at += (w / total) * seconds);
      return { ...clip, at: places };
    });
  }

  const startOf = (index) => show.clips[index].at[0];
  const endOf = (index) => show.clips[index].at[show.clips[index].at.length - 1];

  /** Everything `u` (0..1) of the way from the recorded moment a to b. */
  const between = (a, b, u) => ({
    t: lerp(a.t, b.t, u),
    players: a.players.map(([x, y, heading], i) => {
      const [bx, by, to] = b.players[i];
      return [lerp(x, bx, u), lerp(y, by, u), heading + angleDiff(heading, to) * u];
    }),
    ball: a.ball.map((v, i) => lerp(v, b.ball[i], u)),
  });

  // --- Playing --------------------------------------------------------------

  /** Draws the place `show.pos` of the timeline, in the turn `show.index`. */
  function draw() {
    const { clips, index, pos } = show;
    const { at, frames, energy } = clips[index];
    let last = 0;
    while (last + 1 < frames.length && at[last + 1] <= pos) last++;
    let here = null;             // where things are now, between two recorded moments
    let shown = frames[last];
    let gliding = false;
    if (last + 1 < frames.length) {
      here = between(frames[last], frames[last + 1], clamp((pos - at[last]) / (at[last + 1] - at[last] || 1), 0, 1));
      shown = here;
    } else if (pos > at[last] && index < clips.length - 1) {
      // On the way to where the next turn starts: nobody leaves a wake doing it.
      const u = smoothstep(clamp((pos - at[last]) / (startOf(index + 1) - at[last] || 1), 0, 1));
      shown = between(frames[last], clips[index + 1].frames[0], u);
      gliding = true;
    }
    S.scene.view = {
      players: players.map((p, i) => {
        const [x, y, heading] = shown.players[i];
        return { ...p, x, y, heading, energy: energy[i] };
      }),
      ball: { r: ball.r, x: shown.ball[0], y: shown.ball[1], z: shown.ball[2] },
      under: () => trails(clips, index, last, gliding ? null : here),
    };
    F.controls.replayProgress(index, clamp((pos - at[0]) / (endOf(index) - at[0] || 1), 0, 1));
    S.drawScene();
  }

  const lastIndex = () => show.clips.length - 1;
  const atEnd = () => show.index === lastIndex() && show.pos >= endOf(show.index);

  /** Plays on from where it is, or from the beginning when it is at the end. */
  function play() {
    if (atEnd()) { show.index = 0; show.pos = 0; }
    show.stage = 'playing';
    draw();
    F.controls.update();
    let last = performance.now();
    function frame(now) {
      // It gets under way, and comes to a stop, gently.
      const gentle = Math.min(1, 0.3 + show.pos / EASE, 0.3 + (endOf(lastIndex()) - show.pos) / EASE);
      show.pos += Math.min((now - last) / 1000, 0.05) * SPEED * gentle;
      last = now;
      while (show.index < lastIndex() && show.pos >= startOf(show.index + 1)) {
        show.index++;
        F.controls.update();
      }
      if (atEnd()) { hold(); return; }
      draw();
      show.frame = requestAnimationFrame(frame);
    }
    show.frame = requestAnimationFrame(frame);
  }

  /** Stands still where it is. At the end of the move it is 'holding', for Continue. */
  function pause() {
    cancelAnimationFrame(show.frame);
    show.pos = Math.min(show.pos, endOf(lastIndex()));
    show.stage = atEnd() ? 'holding' : 'paused';
    draw();
    F.controls.update();
  }

  /** The end of the move, with every wake on the pitch. */
  function hold() {
    show.index = lastIndex();
    show.pos = endOf(show.index);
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
      if (show.pos <= startOf(show.index) && show.index > 0) show.index--;
      show.pos = startOf(show.index);
    } else {
      if (show.pos >= endOf(show.index) && show.index < lastIndex()) show.index++;
      show.pos = endOf(show.index);
    }
    pause();
  }

  /**
   * Replays the turns recorded since the last goal, after `delay` ms, and calls
   * then() once it has been watched. False when there is nothing to show.
   */
  function start(then, delay) {
    if (!history.length) return false;
    show = { clips: timeline(history), index: 0, pos: 0, stage: 'waiting', then };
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
