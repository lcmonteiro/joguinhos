(function () {
  // Planning with the finger or mouse, and how the plans are drawn on the pitch.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist } = window.Physics;
  const { FIELD, PLAYER_R: R, BALL_R: B, scene, hooks } = S;
  const { players, ball } = scene;
  const { MAX_MOVE, MAX_KICK } = F.constants;
  const { setPlayerPlan, setBallPlan } = F;

  // While planning, a player's arrow points along his planned path.
  hooks.aim = (p) => {
    const plan = F.match.phase === 'plan' && F.match.plans.get(p);
    return plan ? Math.atan2(plan.y - p.y, plan.x - p.x) : undefined;
  };

  // --- Picking and planning -------------------------------------------------

  // Drag a player (or the ball) to where he should go. Drag the planned spot to
  // change it. Tap the player (or ball) where it is now to cancel its plan.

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
  const PLAYER_TOUCH = R + 10;
  const BALL_TOUCH = B + 11;

  /** The element of yours under a point: the ball (when you have it) or one of your players. */
  function pick(pt) {
    const own = players.filter((p) => p.team === F.match.me).map((p) => [p, p, PLAYER_TOUCH]);
    if (F.holder()?.team === F.match.me) own.push(['ball', ball, BALL_TOUCH]);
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

  S.canvas.addEventListener('pointerdown', (e) => {
    if (drag || F.match.phase !== 'plan' || F.match.locked) return;
    const pt = S.toPitch(e.clientX, e.clientY);
    // The press may be on a piece where it is now, or on the spot it is planned to reach.
    const piece = pick(pt);
    const ghost = ghostAt(pt);
    const at = (sel) => (sel === 'ball' ? ball : sel);
    const planOf = (sel) => (sel === 'ball' ? F.match.ballPlan : F.match.plans.get(sel));
    const onGhost = ghost && (!piece || dist(pt, planOf(ghost)) < dist(pt, at(piece)));
    const hit = onGhost ? ghost : piece;
    if (!hit) return;
    drag = { hit, onGhost, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    F.match.selected = hit;
    S.canvas.setPointerCapture?.(e.pointerId);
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
    // A tap (no drag) on the piece itself cancels its plan.
    if (e.type === 'pointerup' && !drag.moved && !drag.onGhost && F.match.phase === 'plan' && !F.match.locked) {
      clearPlan(drag.hit);
    }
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
    const { phase, selected, plans, ballPlan, me } = F.match;
    if (phase !== 'plan') return;
    const ctx = S.ctx;
    const th = S.theme();
    ctx.save();
    ctx.lineWidth = th.planWidth;
    ctx.setLineDash([6, 5]);

    // How far the piece being dragged can go.
    if (selected) {
      const from = selected === 'ball' ? ball : selected;
      const reach = selected === 'ball' ? MAX_KICK : MAX_MOVE;
      ctx.save();
      ctx.beginPath();
      ctx.rect(FIELD.left, FIELD.top, FIELD.right - FIELD.left, FIELD.bottom - FIELD.top);
      ctx.clip();
      ctx.globalAlpha = th.planOpacity * 0.4;
      ctx.strokeStyle = selected === 'ball' ? th.ball.line : th[me].line;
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
    const { phase, selected } = F.match;
    if (phase !== 'plan' || !selected) return;
    const ctx = S.ctx;
    const at = selected === 'ball' ? ball : selected;
    ctx.save();
    ctx.strokeStyle = S.theme().selectLine;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(at.x, at.y, (selected === 'ball' ? B : R) + 5, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  };

  F.input = { pick };
})();
