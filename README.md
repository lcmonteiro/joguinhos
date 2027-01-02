# joguinhos

Small games made with plain JavaScript and HTML. No build step, and the site needs no packages (only the tests do).

## Play

**[Play the games here](https://lcmonteiro.github.io/joguinhos/)**

The games are a static website published on GitHub Pages. Every push to `main` deploys it with the workflow in `.github/workflows/pages.yml`.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The site is then at `https://<user>.github.io/joguinhos/`.

You can also open `index.html` straight from disk: the games use plain `<script>` tags, so no server is needed.

## Tests

```
npm ci
npx playwright install chromium   # once
npm test
```

The tests in `tests/` cover friends, online play, energy, the kick-off, the goalposts, changing ends and winning, the replay and the computer's positioning. Several headless browsers connect to each other over real WebRTC, through a PeerJS broker started by the tests. GitHub runs them on every pull request (`.github/workflows/test.yml`). They do not use PeerJS's public broker or two real phones.

## Structure

```
.github/workflows/
  pages.yml           Deploys the site to GitHub Pages
  test.yml            Runs the tests on every pull request
.nojekyll             Tells GitHub Pages to serve files as they are
index.html            Launcher page that lists every game
shared/
  engine.js           Game loop, keyboard and pointer input, collision and storage helpers
  theme.js            Light and dark mode, shared by every page
  friends.js          Nickname, friends and requests to play (friends.css styles it)
  physics/            Simple physics for round things: paths that stop at obstacles, pushing apart
  style.css           Shared styles for the launcher and game pages
tests/                Browser tests (see above)
games/
  games.js            Registry of games shown on the launcher
  _template/          Copy this to start a new game
  football/           Turn-based football on a board of simple shapes (vs the computer, or online with a friend)
    game.js           The board: field, goals, players and ball
    play.js           The turns (the other .js files are listed under "Football code")
    themes.css        Colours and line sizes of the board; add new themes here
```

## Add a new game

1. Copy `games/_template/` to `games/<your-game-id>/`.
2. Change the title in its `index.html` and write the game in `game.js`. Engine helpers are on `window.Engine`.
3. Add an entry for it in `games/games.js`. An `art` field with an inline SVG gives its card a picture; without it the card shows the emoji.
4. Give it colours for light and dark mode (see below). The template already does.

## Friends

Every page has a **Friends** button (`shared/friends.js`). In a game that can be played online it is the one menu for everything online: friends, and the match while one is on. Pick a nickname there, then send your invite link or type a friend's 8-character code. Friendship goes both ways: somebody who adds you shows up as a request until you add them too.

A friend is **Online** while they have any page of the site open (there are no notifications when it is closed). With several tabs open, the one in use is the connected one. In a game that supports it, online friends have a **Play** button: the other one gets a request to accept or reject, and accepting opens the match.

A friend code is not secret, so friends also share a long secret key, made the first time they are connected; on every later meeting each side proves it has it before showing as online.

The nickname, code, keys and friends are kept in the browser (`localStorage`), so clearing its data loses them. PeerJS's free broker carries the first handshake. It does not reserve codes: while you are offline, somebody who knows your code could use it.

To support requests in a new game, load `shared/friends.js` and call `Friends.setGame({ id, title, busy(from), host(to), join(code, from), cancel() })` (`from` and `to` are friend codes), where `host()` resolves with a match code (see `games/football/online.js`). `Friends.loadPeer()`, `Friends.newPeer(id)` and `Friends.randomCode(length)` load PeerJS, make a peer that uses the relay, and make codes for the game's own connection.

## Light and dark mode

The launcher and every game have a ☀️/🌙 button that switches between light and dark mode. The choice is saved in the browser, so it is the same on every page and changes open tabs too. With no choice saved, the site follows the system setting.

`shared/theme.js` sets `data-theme="light"` or `"dark"` on `<html>`. Load it in `<head>` before the stylesheets, and add `<button class="theme-toggle" type="button" data-theme-toggle></button>` where the button should go. In CSS, style dark mode with `:root[data-theme="dark"]`. In a canvas game, read the mode with `Theme.get()`; a game that only draws once can redraw with `Theme.onChange(callback)`.

## Football

You are blue and start at the top, attacking the bottom goal. When one team reaches 2 goals both **change ends** (a sign says so and the board swings round), and the first to 4 **wins**, which ends the match with a sign over the pitch (**Play again** starts a new one). Both numbers are `CHANGE_ENDS_AT` and `WIN_AT` in `config.js`. Each turn has two parts:

1. **Plan.** Drag one of your players to where he should go. A dashed line shows the route, and while you drag an oval shows how far he can get in one turn: furthest the way his arrow points, less to the sides and least behind him. Passes and shots follow the same oval, and the ball draws him further and harder when it is in front of him. If your team has the ball, drag the ball in the same way to plan a pass or a shot. Drag a planned spot to change it, and touch the player (or ball) where it is now to cancel.
2. **Go.** Press **Go ▶** and all moves, yours and the computer's, play out at the same time. Players that are not given a move stay where they are.

After a goal the last turns (up to 5) play again as one continuous move, without the stops between turns, and every player and the ball leave a wake on the pitch, thin and faint where the move started and wide and strong where they are now, with a dashed line down its middle, so that by the goal the whole move can be seen. Meanwhile the score gives way to **step back**, **play/pause** and **step forward** buttons (a step is one turn; on a keyboard, the arrows and the space bar). **Skip** jumps to the final picture, and **Continue** goes on to the kick-off. The number of turns and the speed are under `replay` in `config.js`.

A keeper without the ball always faces it, so he steps sideways or back without looking away. A player can run any path. Whoever is in the way is pressed aside, shoulder to shoulder, and pushes back, which bends and slows the run; players never overlap. The ball also pulls nearby players: it bends a run towards itself without making it longer. A pass or shot leaves the foot at full speed and slows down (a shot, aimed into the goal, is always hit as hard as the longest kick), while a player's run eases in and out. It can be drawn anywhere, but the ball stops at a player it meets on the way. Hit hard from opposite sides (a fast ball into a player coming the other way, or two opponents meeting head-on over it), the ball pops up in a parabola, over everybody; the distance along that curve counts towards the furthest a ball can go. It can also go out: then the other team restarts near the spot (its keeper takes a goal kick when the ball crosses that team's own end line). For the turn of that restart the other team cannot come within 60 of the spot (the dashed circle). Over a side line it is a throw-in: the thrower stands at the line, facing straight in, with the ball on his head; he cannot move before throwing, and with no target the ball goes straight in. At a kick-off (at the start and after a goal) the taker stands just over the halfway line, facing his own half with the ball in front of him; he cannot dribble, so the ball has to be passed towards his own half (Go waits until that pass is planned), and he can be given a run of his own at the same time. A pass to a team-mate ends at him; a shot can be saved by a player or the keeper. A shot that hits an outfield defender from very close (`CHIP_WITHIN`) bounces up, even if he is standing still: a defender coming at the ball adds his speed to it (higher and further) and one moving away takes it off; dead centre it goes straight over him, and the further off centre the more it glances to that side and the lower it stays. A keeper stops a ball in the air up to the bar.

**Small area:** an outfield player cannot plan a run that ends with any part of his circle in his own team's; only the keeper stays there. Attackers may plan into it, to press the keeper. Runs may cross it, and a defender who is pushed or pulled in stays there until he is moved out. While a player is being pressed or dragged, the part of his reach where he may finish is filled; his own small area stays empty, and so does the circle around a restart he has to stay out of (which is filled in the colour of the team taking the restart) and whatever lies behind it; the dashed outline of his reach is cut there too.

Each goal has two **posts**, just outside the mouth: a ball no higher than the bar bounces off them, into the goal, back into play or out, and keeps 75% of the way it still had to go (`POST_R` and `POST_BOUNCE` in `config.js`). After that bounce whoever kicked it may win it back. The ball is loose when no player is close to it. Every reach that depends on where a player faces is an oval with him at one focus (`stretch` in `rules.js`): running, passing and shooting, the pull of the ball, having the ball and taking it from a dribbler. The bodies and the ball stay round. The movement and collision maths is in `shared/physics/`.

**Offside:** when a pass or shot is played, a team-mate in the other half who is nearer to their goal line than both the ball and the second-last opponent (the keeper counts) is in an offside position. Level is onside. If he then gets that ball, the other team takes a free kick where he touched it. It no longer counts once anybody else has touched the ball. There is no offside from a throw-in, a goal kick or a corner. While you press the ball and a team-mate is in an offside position, a dotted line shows the limit.

Players have **energy**, shown by their outline: the part in the team's colour is what is left. It shortens how far they can run (at 50% half as far, at 0 not at all) and, less, how far they can pass or shoot (at 50% 80% as far, at 0 60%: `KICK_EMPTY` in `config.js`). The scale is fixed: the longest run there is, straight ahead at full energy. A planned run of more than half of that costs energy, up to 20% for all of it; a shorter one wins it back, up to 20% for standing still. So running alone never takes a player below 50%. The run that neither costs nor wins (half) is `NEUTRAL` in `config.js`. Everybody is fresh again at every kick-off.

### How the computer plays

The red team follows the basic ideas of football, so that children can learn positioning by watching it:

- **With the ball, a "big house":** it spreads out, with a player on each wing and one ahead or behind, and the others move into empty space where a pass can reach them. It passes to a free team-mate further forward, passes back or sideways when pressed, and otherwise runs into the space ahead. Close to goal it shoots.
- **Without the ball, a "small house":** only the nearest player goes to the ball, and the others close up between the ball and their goal, one staying behind him as cover. The other two mark by zone: an opponent who comes into a zone is marked close, from the goal side.

It only looks at where everybody is, never at your plans. Its rules are listed in [`games/football/bot/RULES.md`](games/football/bot/RULES.md), which also says how to add rules, scenarios and other bots.

## Football board themes

All colours and line sizes of the football board live in `games/football/themes.css` as CSS variables. To add a theme, add a block there named with `#game[data-board-theme="<name>"]` and change the values. Open the page with `?theme=<name>` to see it, or set `data-board-theme="<name>"` on `#game`. From code, `FootballScene.setTheme('<name>')` switches and redraws.

The board's colours for the site's dark mode are in the last block of `themes.css`. A named board theme still wins over them.

A player on the ball who moves dribbles it in small touches; between touches an opponent close to the ball can take it. A planned pass or shot replaces the dribble.

## Football code

Plain scripts loaded in this order from `games/football/index.html`; they share `window.Football`.

| File | What it does |
|---|---|
| `config.js` | Every value that calibrates the game, by category |
| `game.js` | Draws the pitch, players and ball |
| `rules.js` | Match state, move and kick limits, possession, plans, kick-off |
| `offside.js` | The offside rule |
| `posts.js` | The goalposts and how the ball bounces off them |
| `dribble.js` | Dribbling in touches and stealing |
| `jostle.js` | Pushing and pressure when players meet |
| `magnet.js` | The pull of the ball on nearby players |
| `bounce.js` | The ball popping up and flying in a parabola |
| `turn.js` | Plays a turn out in fixed steps and spots goals (passes and shots move here) |
| `replay.js` | Records the turns and plays them again after a goal, with trails |
| `bot/` | The computer opponent: rules, scenarios and bot types ([how to change it](games/football/bot/RULES.md)) |
| `controls.js` | Scoreboard and Go button |
| `input.js` | Planning by touch and drawing the plans |
| `sync.js` | Online match messages |
| `play.js` | The flow: Go, turn, goal, restart |
| `online.js` | PeerJS connection and the match section of the online menu |

## Online play (football)

Online matches are between friends: ask an online friend with **Play**, and they accept or reject. `games/football/online.js` then connects the two phones over WebRTC with [PeerJS](https://peerjs.com) (vendored in `shared/vendor/`, MIT): the one who asked hosts the match under a throwaway code, which nobody sees, and plays blue. PeerJS's free public broker is used only for the first handshake; moves then go phone to phone. The host runs the match and sends the result after each turn. Networks that block direct links go through [ExpressTURN](https://www.expressturn.com)'s free relay (1000 GB a month, port 3478 only). Its username and password are kept in the repository's secrets `TURN_USERNAME` and `TURN_PASSWORD`, and publishing writes them into the site, where anyone who looks can still read them. After changing them, run the **Deploy to GitHub Pages** workflow again. If the link drops mid-match, or one player leaves the page, both phones keep the match and try to reconnect for about a minute (coming back to the football page in the same tab takes it up again; **Leave match** ends it at once); losing only the matchmaking service does not interrupt it.
