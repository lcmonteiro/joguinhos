// A small physics helper for circles: moving a circle along a path without going
// through other circles or out of bounds, and pushing circles apart.
//
// Loaded with a plain <script> tag (no modules), like the rest of the engine.
// Everything lives on window.Physics. See README.md in this folder.
//
// A "body" is any object with x, y and r (the radius). Players, balls, rocks,
// pickups: anything round. The functions never keep state; they read the numbers
// you give them and return new ones, so a game stays in charge of its own objects.

(function () {
  const EPS = 1e-6;

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  /** Eases 0..1 in and out, for moves that start and stop gently. */
  const smoothstep = (t) => t * t * (3 - 2 * t);

  /** The shortest turn from angle `from` to angle `to`, in radians (-PI to PI). */
  const angleDiff = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

  /**
   * The first obstacle that `body` would run into by being at (x, y), or null.
   * Two circles collide when their centres are closer than r + r + gap.
   *
   * Only a move that brings the body closer to an obstacle counts, measured from
   * where it was before (`from`, the body itself by default). So a circle that is
   * already touching or overlapping another one can always move away from it.
   */
  function firstHit(body, x, y, obstacles, gap = 0, from = body) {
    for (const o of obstacles) {
      if (o === body) continue;
      const d = Math.hypot(x - o.x, y - o.y);
      if (d < body.r + o.r + gap && d < dist(from, o) - EPS) return o;
    }
    return null;
  }

  /**
   * Slides `body` in a straight line towards (tx, ty) and reports where it ends up,
   * without moving it. The path stops just before:
   *   - maxDistance (how far it may travel),
   *   - the first obstacle in the way (`hit` is that obstacle),
   *   - the first point where inside(x, y, body) returns false (`limited` is true).
   *
   * options: { obstacles = [], gap = 0, maxDistance = Infinity, inside, step = 2 }
   * returns: { x, y, moved, hit, limited }
   */
  function sweep(body, tx, ty, options = {}) {
    const { obstacles = [], gap = 0, maxDistance = Infinity, inside = null, step = 2 } = options;
    const start = { x: body.x, y: body.y };
    let dx = tx - start.x;
    let dy = ty - start.y;
    const wanted = Math.hypot(dx, dy);
    const result = { x: start.x, y: start.y, moved: 0, hit: null, limited: false };
    if (wanted < EPS) return result;

    const k = Math.min(1, maxDistance / wanted);
    dx *= k;
    dy *= k;
    const steps = Math.max(1, Math.ceil((wanted * k) / step));
    for (let i = 1; i <= steps; i++) {
      const x = start.x + (dx * i) / steps;
      const y = start.y + (dy * i) / steps;
      if (inside && !inside(x, y, body)) { result.limited = true; break; }
      const hit = firstHit(body, x, y, obstacles, gap, start);
      if (hit) { result.hit = hit; break; }
      result.x = x;
      result.y = y;
    }
    result.moved = dist(start, result);
    return result;
  }

  /**
   * Moves `body` out of `obstacle` if they overlap, to just touching (plus gap), along
   * the line between their centres. When the centres are the same, the body is pushed
   * along (dirX, dirY) instead. Returns true when it moved.
   */
  function pushOut(body, obstacle, gap = 0, dirX = 1, dirY = 0) {
    const touch = body.r + obstacle.r + gap;
    const d = dist(body, obstacle);
    if (d >= body.r + obstacle.r) return false;
    let ux = body.x - obstacle.x;
    let uy = body.y - obstacle.y;
    if (d < 0.5) { ux = dirX; uy = dirY; }
    const len = Math.hypot(ux, uy) || 1;
    body.x = obstacle.x + (ux / len) * touch;
    body.y = obstacle.y + (uy / len) * touch;
    return true;
  }

  /**
   * The nearest spot to `body` where it overlaps no obstacle (the spot it is on, if that
   * is free), or null when none is found within maxRadius. Handy for a ball that ended
   * up under several players, or against a wall with a player in front of it.
   * Searches in growing rings; among the spots on the first ring that has any, the one
   * most towards `prefer` ({ x, y }, optional) wins.
   *
   * options: { gap = 0, inside, maxRadius = 120, step = 3, prefer }
   * returns: { x, y } or null
   */
  function freeSpot(body, obstacles, options = {}) {
    const { gap = 0, inside = null, maxRadius = 120, step = 3, prefer = null } = options;
    const free = (x, y) => (!inside || inside(x, y, body))
      && !obstacles.some((o) => o !== body && Math.hypot(x - o.x, y - o.y) < body.r + o.r + gap);
    if (free(body.x, body.y)) return { x: body.x, y: body.y };
    for (let radius = step; radius <= maxRadius; radius += step) {
      const count = Math.max(8, Math.ceil((2 * Math.PI * radius) / step));
      let best = null;
      let bestScore = -Infinity;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const x = body.x + dx * radius;
        const y = body.y + dy * radius;
        if (!free(x, y)) continue;
        const score = prefer ? dx * prefer.x + dy * prefer.y : 0;
        if (score > bestScore) { best = { x, y }; bestScore = score; }
      }
      if (best) return best;
    }
    return null;
  }

  /** The body whose centre is nearest to (x, y) within maxDistance, or null. */
  function nearest(bodies, x, y, maxDistance = Infinity) {
    let best = null;
    let bestDist = maxDistance;
    for (const b of bodies) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d <= bestDist) { best = b; bestDist = d; }
    }
    return best;
  }

  window.Physics = { dist, clamp, lerp, smoothstep, angleDiff, firstHit, sweep, pushOut, freeSpot, nearest };
})();
