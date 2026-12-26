(function () {
  // The goalposts. There are two to a goal, round, on the end line, just outside
  // the mouth. A ball no higher than the bar bounces off them, whether it was
  // passed, shot or is in the air, and it can't rest on top of one.
  const F = window.Football;
  const S = window.FootballScene;
  const { pushOut } = window.Physics;
  const { posts, BALL_R: B, FIELD } = S;
  const { ball } = S.scene;
  const { BAR } = F.constants;
  const { POST_BOUNCE } = window.FootballConfig.board;

  /**
   * The ball is about to go from where it is to (x, y), on the straight line `path`
   * ({ sx, sy, tx, ty }), at u (0..1) of the way along it; it was at u = from. When
   * that runs into a post, the rest of the path is mirrored off it and shortened
   * (path is changed), and the spot the ball gets to instead is returned. Else null.
   */
  function rebound(path, from, u, x, y) {
    if (ball.z > BAR) return null;
    const dx = x - ball.x;
    const dy = y - ball.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) return null;
    for (const post of posts) {
      const touch = B + post.r;
      const ox = ball.x - post.x;
      const oy = ball.y - post.y;
      // Where along this step the ball first touches the post, if it does.
      const half = ox * dx + oy * dy;
      const disc = half * half - len2 * (ox * ox + oy * oy - touch * touch);
      if (half >= 0 || disc < 0) continue;       // moving away, or going past
      const t = Math.max(0, (-half - Math.sqrt(disc)) / len2);
      if (t > 1) continue;
      const cx = ball.x + dx * t;
      const cy = ball.y + dy * t;
      const n = Math.hypot(cx - post.x, cy - post.y) || 1;
      const nx = (cx - post.x) / n;
      const ny = (cy - post.y) / n;
      const vx = path.tx - path.sx;
      const vy = path.ty - path.sy;
      const into = 2 * (vx * nx + vy * ny);
      const mx = (vx - into * nx) * POST_BOUNCE;
      const my = (vy - into * ny) * POST_BOUNCE;
      // The new line passes the point of contact at the same moment.
      const at = from + (u - from) * t;
      path.sx = cx - mx * at;
      path.sy = cy - my * at;
      path.tx = path.sx + mx;
      path.ty = path.sy + my;
      return { x: path.sx + mx * u, y: path.sy + my * u };
    }
    return null;
  }

  /** Moves a ball that ended up on a post off it, towards the pitch when in doubt. */
  function clear() {
    if (ball.z > BAR) return;
    for (const post of posts) pushOut(ball, post, 0, post.x < FIELD.cx ? 1 : -1, 0);
  }

  F.posts = { rebound, clear };
})();
