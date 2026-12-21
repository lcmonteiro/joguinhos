# joguinhos

Small games made with plain JavaScript and HTML. No build step, no dependencies.

## Run

The games use ES modules, so open them through a local web server (opening `index.html` straight from disk will not load the scripts):

```sh
python3 -m http.server 8000
# or: npx serve .
```

Then go to <http://localhost:8000>.

## Structure

```
index.html            Launcher page that lists every game
shared/
  engine.js           Game loop, keyboard and pointer input, collision and storage helpers
  style.css           Shared styles for the launcher and game pages
games/
  games.js            Registry of games shown on the launcher
  _template/          Copy this to start a new game
  star-catcher/       Sample game
```

## Add a new game

1. Copy `games/_template/` to `games/<your-game-id>/`.
2. Change the title in its `index.html` and write the game in `game.js`.
3. Add an entry for it in `games/games.js`.
