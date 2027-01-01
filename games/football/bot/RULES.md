# The computer opponent

The computer plays red. It decides after you press **Go** and sees only where everybody is now, **never your plans**.

## Rules of the "positional" bot

### Without the ball: a "small house"

1. Only the nearest player goes to the ball, and tries to get on the side of his own goal. He follows it into your small area, to press your keeper.
2. A second one stays behind as cover, between the ball and the goal.
3. The other two each hold a zone. If an opponent without the ball comes into it, they mark him close, from the goal side.
4. An opponent far behind the ball is left alone, so that the team does not open up.
5. Whoever is not going for the ball stays away from it and does not cross it on the way.

### With the ball: a "big house"

1. One player on each wing and a third ahead or behind, in support.
2. Players without the ball look for empty space near their place, where they can receive it.
3. The player on the ball shoots if close to goal (a little less than half the pitch) and nobody is right in the way.
4. Otherwise he passes to a free team-mate further forward.
5. Under pressure, he also passes sideways or back.
6. With no pass, he runs with the ball into free space.
7. Nobody passes to a team-mate who is offside, or is sent beyond the offside line.

### Energy

Running more than half the longest run there is (straight ahead, at full energy) costs energy; less wins it back. A player with little energy (under 60%) only runs half of what he can, to recover. The one nearest the ball keeps running.

### Restarts

- **Kick-off:** pass to the nearest team-mate.
- **Throw-in:** pass to a free team-mate; if there is none, the ball goes straight in.

### Goalkeeper

1. Follows the ball along the line, and only comes out if it is close and he is the nearest to it, or if it is in his small area. Then nobody else goes for the ball.
2. With the ball, passes to a free team-mate or clears it up the pitch. The others spread out: two at the back on the wings and two further up.

## Where it is in the code

| File | What it has |
|---|---|
| `positional.js` | The "positional" bot: which rules each scenario uses (its values are in `../config.js`) |
| `attack.js` | Rules with the ball |
| `defend.js` | Rules without the ball, and for the keeper |
| `tools.js` | Helpers to read the pitch (free space, passing lanes) |
| `registry.js` | The list of bots and which one is playing |

## How to change it

**Change a value** (for example, shoot from closer): `cpu` in `../config.js`.

**New rule:** a function that takes the turn (`turn`: `owner`, `ours`, `keeper`, `field`, `settings`) and writes plans with `setPlayerPlan` or `setBallPlan`. Then add it to the `rules` list of a scenario. A rule for the player on the ball returns `true` when it has decided, and goes into `onBall(...)`, in order of preference.

**New scenario:** one more `{ name, when, rules }` in `scenarios`. The first one whose `when` is true is played, so special cases go before `attacking`.

**Another kind of bot:** a new file, loaded in `../index.html` after `positional.js`. It can be a variant of "positional":

```js
F.bots.add('shooter', F.bots.variant('positional', { settings: { shootFrom: 450 } }));
```

or a completely different bot:

```js
F.bots.add('mine', { plan() { /* writes red's plans */ } });
```

To try it, open the game with `?bot=shooter` in the address. To make it the normal one, change `DEFAULT` in `registry.js`.

If you change a rule, update this file too.
