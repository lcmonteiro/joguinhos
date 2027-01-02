(function () {
  // Planning with the finger or mouse, and how the plans are drawn on the pitch.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist } = window.Physics;
  const { FIELD, PLAYER_R: R, BALL_R: B, scene, hooks } = S;
  const { players, ball } = scene;
  const { MAX_KICK, OVAL } = F.constants;
  const { setPlayerPlan, setBallPlan } = F;

  // While planning, a player's arrow points along his planned path. A keeper without
  // the ball keeps his on the ball, however he is going to move.
  hooks.aim = (p) => {
    if (p.keeper && F.holder() !== p) return undefined;
    const plan = F.match.phase === 'plan' && F.match.plans.get(p);
    return plan ? Math.atan2(plan.y - p.y, plan.x - p.x) : undefined;
  };

  /** A selection is one of your players or 'ball': the piece itself and its plan. */
  const pieceOf = (sel) => (sel === 'ball' ? ball : sel);
  const planOf = (sel) => (sel === 'ball' ? F.match.ballPlan : F.match.plans.get(sel));

  // --- Picking and planning -------------------------------------------------

  // Drag a player (or the ball) to where he should go. Drag the planned spot to
  // change it. Touching the player (or ball) where it is now cancels its plan.

  /** Whichever of `candidates` ([thing, spot, radius]) is under a point, nearest first. */
  function nearestAt(pt, candidates) {
    let best = null;
    let bestScore = 1;
    for (const [thing, spot, radius] of candidates) {
      const score = dist(pt, spot) / radius;
      if (score <= bestScore) { best = thing; bestScore = score; }
    }
    return best;
  }

  // Touch areas are a little larger than the drawings, for fingers.
  const PLAYER_TOUCH = R + window.FootballConfig.touch.PLAYER_EXTRA;
  const BALL_TOUCH = B + window.FootballConfig.touch.BALL_EXTRA;

  /** The element of yours under a point: the ball (when you have it) or one of your players. */
  function pick(pt) {
    // A thrower can't move, so touching him picks up the ball on his head.
    const { me, throwIn } = F.match;
    const own = players.filter((p) => p.team === me && p !== throwIn).map((p) => [p, p, PLAYER_TOUCH]);
    if (F.holder()?.team === me) own.push(['ball', ball, throwIn ? PLAYER_TOUCH : BALL_TOUCH]);
    return nearestAt(pt, own);
  }

  /** A planned spot under a point, if any. */
  function ghostAt(pt) {
    const { ballPlan, plans } = F.match;
    const spots = [...plans].map(([p, plan]) => [p, plan, PLAYER_TOUCH]);
    if (ballPlan) spots.push(['ball', ballPlan, BALL_TOUCH]);
    return nearestAt(pt, spots);
  }

  function setTarget(sel, pt) {
    if (sel === 'ball') setBallPlan(pt.x, pt.y);
    else setPlayerPlan(sel, pt.x, pt.y);
  }

  function clearPlan(sel) {
    if (sel === 'ball') F.match.ballPlan = null;
    else F.match.plans.delete(sel);
  }

  let drag = null;

  // Some phones still scroll despite touch-action, and a drag that starts just beside a
  // piece or the board must not move the page either: nothing outside a dialog scrolls.
  document.addEventListener('touchmove', (e) => {
    if (!e.target.closest?.('dialog')) e.preventDefault();
  }, { passive: false });
  // Claiming the touch as it starts also keeps the browser from taking it for a swipe.
  S.canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  S.canvas.addEventListener('pointerdown', (e) => {
    if (drag || F.match.phase !== 'plan' || F.match.locked || F.replay.stage) return;
    const pt = S.toPitch(e.clientX, e.clientY);
    // The press may be on a piece where it is now, or on the spot it is planned to reach.
    const piece = pick(pt);
    const ghost = ghostAt(pt);
    const onGhost = ghost && (!piece || dist(pt, planOf(ghost)) < dist(pt, pieceOf(piece)));
    const hit = onGhost ? ghost : piece;
    if (!hit) return;
    drag = { hit, onGhost, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    F.match.selected = hit;
    // Touching the piece itself drops its old path at once; a drag draws a new one.
    if (!onGhost) clearPlan(hit);
    S.canvas.setPointerCapture?.(e.pointerId);
    F.controls.update();
    S.drawScene();
  });

  S.canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || F.match.phase !== 'plan' || F.match.locked) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true;
    if (drag.moved) {
      setTarget(drag.hit, S.toPitch(e.clientX, e.clientY));
      F.controls.update();
      S.drawScene();
    }
  });

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    F.match.selected = null;
    F.controls.update();
    S.drawScene();
  }
  S.canvas.addEventListener('pointerup', endDrag);
  S.canvas.addEventListener('pointercancel', endDrag);

  // --- Drawing the plans ----------------------------------------------------

  function ghost(ctx, x, y, r, color, fill, number) {
    ctx.globalAlpha = S.theme().planOpacity * 0.5;
    ctx.fillStyle = fill;
    S.circle(x, y, r); ctx.fill();
    ctx.globalAlpha = S.theme().planOpacity;
    ctx.strokeStyle = color;
    S.circle(x, y, r); ctx.stroke();
    // The player's number on his planned spot, so you can tell whose it is.
    if (number !== undefined) S.drawNumber(number, x, y, color);
  }

  function path(ctx, a, b, color) {
    ctx.globalAlpha = S.theme().planOpacity;
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }

  /** The oval of how far something at `at` can go, for a player facing `heading`. */
  function reachOval(ctx, at, heading, base) {
    const long = base / (1 + OVAL); // half the long axis: base is the reach straight ahead
    const short = long * Math.sqrt(1 - OVAL * OVAL);
    const shift = long * OVAL; // from the player (a focus) to the middle
    ctx.beginPath();
    ctx.ellipse(at.x + Math.cos(heading) * shift, at.y + Math.sin(heading) * shift, long, short, heading, 0, Math.PI * 2);
  }

  /**
   * How far player p can run from where he is: his oval, or, for an opponent of the
   * team taking a restart, what is left of it outside the circle he may not enter.
   */
  function moveArea(ctx, p, base) {
    const { zone } = F.match;
    if (!zone || p.team === zone.team) { reachOval(ctx, p, S.headingOf(p), base); return; }
    const ox = p.x - zone.x;
    const oy = p.y - zone.y;
    const out = ox * ox + oy * oy - F.constants.BACK_OFF ** 2; // below 0: he is inside already
    ctx.beginPath();
    for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let reach = base * F.stretch(p, p.x + dx, p.y + dy);
      // A straight run stops where it would first come into the circle.
      const half = ox * dx + oy * dy;
      if (half < 0) {
        const disc = half * half - out;
        if (out <= 0) reach = 0;
        else if (disc > 0) reach = Math.min(reach, -half - Math.sqrt(disc));
      }
      ctx.lineTo(p.x + dx * reach, p.y + dy * reach);
    }
    ctx.closePath();
  }

  /** Keeps what is drawn next inside the lines. */
  function clipToPitch(ctx) {
    ctx.beginPath();
    ctx.rect(FIELD.left, FIELD.top, FIELD.right - FIELD.left, FIELD.bottom - FIELD.top);
    ctx.clip();
  }

  /** The circle the other team has to stay out of while a restart is taken. */
  function drawZone() {
    const { zone } = F.match;
    if (!zone) return;
    const ctx = S.ctx;
    const color = S.theme()[F.other(zone.team)].line;
    ctx.save();
    clipToPitch(ctx);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    S.circle(zone.x, zone.y, F.constants.BACK_OFF);
    ctx.globalAlpha = 0.6; ctx.stroke();
    ctx.restore();
  }

  /** While the ball is pressed and a team-mate is offside: the line he is beyond. */
  function drawOffsideLine() {
    const { phase, selected, me, noOffside } = F.match;
    if (phase !== 'plan' || selected !== 'ball' || noOffside) return;
    if (!F.offside.positions(F.holder()).length) return;
    const ctx = S.ctx;
    const x = F.offside.line(me);
    ctx.save();
    ctx.strokeStyle = S.theme()[F.other(me)].line;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    ctx.setLineDash([2, 6]);
    ctx.beginPath(); ctx.moveTo(x, FIELD.top); ctx.lineTo(x, FIELD.bottom); ctx.stroke();
    ctx.restore();
  }

  hooks.under = function () {
    drawZone();
    drawOffsideLine();
    const { phase, selected, plans, ballPlan, me } = F.match;
    if (phase !== 'plan') return;
    const ctx = S.ctx;
    const th = S.theme();
    ctx.save();
    ctx.lineWidth = th.planWidth;
    ctx.setLineDash([6, 5]);

    // How far the piece being dragged can go.
    if (selected) {
      const from = pieceOf(selected);
      const who = selected === 'ball' ? F.holder() : selected;
      const base = selected !== 'ball' ? F.maxMove(selected) : who ? F.maxKick(who) : MAX_KICK;
      ctx.save();
      clipToPitch(ctx);
      ctx.globalAlpha = th.planOpacity * 0.4;
      ctx.strokeStyle = selected === 'ball' ? th.ball.line : th[me].line;
      // No oval for a player with no energy left: he can't go anywhere.
      ctx.beginPath();
      if (selected !== 'ball') { if (base > 0) moveArea(ctx, who, base); }
      else if (who) reachOval(ctx, from, S.headingOf(who), base);
      else S.circle(from.x, from.y, base);
      ctx.stroke();
      ctx.restore();
    }

    for (const [p, plan] of plans) {
      const color = th[p.team].line;
      path(ctx, p, plan, color);
      ghost(ctx, plan.x, plan.y, R, color, th[p.team].fill, p.number);
    }
    if (ballPlan) {
      const color = th.ball.line;
      path(ctx, ball, ballPlan, color);
      ghost(ctx, ballPlan.x, ballPlan.y, B, color, th.ball.fill);
    }
    ctx.restore();
  };

  hooks.over = function () {
    const { phase, selected } = F.match;
    if (phase !== 'plan' || !selected) return;
    const ctx = S.ctx;
    const at = pieceOf(selected);
    ctx.save();
    ctx.strokeStyle = S.theme().selectLine;
    ctx.lineWidth = 2;
    S.circle(at.x, at.y, (selected === 'ball' ? B : R) + 5); ctx.stroke();
    ctx.restore();
  };

  F.input = { pick };
})();
