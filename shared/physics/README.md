# Physics

A small helper for round things: move a circle along a path without going through other
circles or out of bounds, and push circles apart. Plain script, no dependencies. It is on
`window.Physics` once you load it:

```html
<script src="../../shared/physics/physics.js"></script>
```

A **body** is any object with `x`, `y` and `r` (radius): a player, a ball, a rock. The
functions keep no state. They read your objects and return numbers, so the game stays in
charge of moving things.

## Functions

| Function | What it does |
| --- | --- |
| `sweep(body, tx, ty, options)` | Where `body` ends up if it slides straight towards `(tx, ty)`, stopping before an obstacle, a limit or the edge. Does not move it. Returns `{ x, y, moved, hit, limited }`. |
| `firstHit(body, x, y, obstacles, gap, from)` | The first obstacle `body` would run into at `(x, y)`, or `null`. Use it for one step of an animation. |
| `pushOut(body, obstacle, gap, dirX, dirY)` | Moves `body` out of `obstacle` when they overlap. |
| `freeSpot(body, obstacles, options)` | The nearest spot where `body` overlaps nothing, searching in rings. For a body stuck under several others or against a wall. Returns `{ x, y }` or `null`. |
| `nearest(bodies, x, y, maxDistance)` | The body closest to a point, if any is close enough. |
| `dist`, `clamp`, `lerp`, `smoothstep`, `angleDiff` | Small maths helpers. |

`sweep` options: `obstacles` (bodies it may not go through), `gap` (extra space to keep),
`maxDistance` (how far it may travel), `inside(x, y, body)` (return `false` for a spot that
is out of bounds) and `step` (how finely the path is checked, 2 by default). `freeSpot` takes `gap`, `inside`, `maxRadius`, `step` and `prefer` (a direction to favour).

Two circles collide when their centres are closer than `r + r + gap`. Only a move that
brings a body *closer* to an obstacle counts, so a body that is already touching another
can always move away from it.

## Example

```js
const player = { x: 100, y: 100, r: 14 };
const others = [{ x: 180, y: 100, r: 14 }];

// Where can the player get to if he runs right for 200 px?
const end = Physics.sweep(player, 300, 100, { obstacles: others, gap: 1, maxDistance: 200 });
// end.x is about 151: he stops just short of the other player, and end.hit is that player.

// One step of an animation: is this next position free?
const t = Physics.smoothstep(0.5);
const x = Physics.lerp(player.x, end.x, t);
if (!Physics.firstHit(player, x, player.y, others, 1)) player.x = x;
```

The football game uses it for planning moves and for playing them out
(`rules.js`, `turn.js` and `jostle.js` in `games/football/`).
