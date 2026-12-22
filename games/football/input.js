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

  /** The element of yours under a point: the ball (when you have it) or one of your players. */
  function pick(pt) {
    if (F.holder()?.team === F.match.me && dist(pt, ball) <= B + 8) return 'ball';
    let best = null;
    let bestDist = R + 6;
    for (const p of players) {
      if (p.team !== F.match.me) continue;
      const d = dist(pt, p);
      if (d <= bestDist) { best = p; bestDist = d; }
    }
    return best;
  }

  /** A planned spot under a point, if any. */
  function ghostAt(pt) {
    const { ballPlan, plans } = F.match;
    if (ballPlan && dist(pt, ballPlan) <= B + 8) return 'ball';
    for (const [p, plan] of plans) if (dist(pt, plan) <= R) return p;
    return null;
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
    if (F.match.phase !== 'plan' || F.match.locked) return;
    const pt = S.toPitch(e.clientX, e.clientY);
    const hit = pick(pt);
    if (hit) {
      drag = { hit, wasSelected: F.match.selected === hit, x: e.clientX, y: e.clientY, moved: false };
      F.match.selected = hit;
      S.canvas.setPointerCapture?.(e.pointerId);
    } else {
      const ghost = ghostAt(pt);
      if (ghost) { clearPlan(ghost); if (F.match.selected === ghost) F.match.selected = null; }
      else if (F.match.selected) setTarget(F.match.selected, pt);
    }
    F.controls.update();
    S.drawScene();
  });

  S.canvas.addEventListener('pointermove', (e) => {
    if (!drag || F.match.phase !== 'plan' || F.match.locked) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true;
    if (drag.moved) {
      setTarget(drag.hit, S.toPitch(e.clientX, e.clientY));
      F.controls.update();
      S.drawScene();
    }
  });

  function endDrag() {
    if (!drag) return;
    // Tapping the piece that was already selected lets go of it.
    if (!drag.moved && drag.wasSelected) F.match.selected = null;
    drag = null;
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

    // How far the selected piece can go.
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
