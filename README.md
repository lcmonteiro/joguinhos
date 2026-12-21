# joguinhos

Small games made with plain JavaScript and HTML. No build step, no dependencies.

## Play

The games are a static website published on GitHub Pages. Every push to `main` deploys it with the workflow in `.github/workflows/pages.yml`.

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The site is then at `https://<user>.github.io/joguinhos/`.

You can also open `index.html` straight from disk: the games use plain `<script>` tags, so no server is needed.

## Structure

```
.github/workflows/
  pages.yml           Deploys the site to GitHub Pages
.nojekyll             Tells GitHub Pages to serve files as they are
index.html            Launcher page that lists every game
shared/
  engine.js           Game loop, keyboard and pointer input, collision and storage helpers
  style.css           Shared styles for the launcher and game pages
games/
  games.js            Registry of games shown on the launcher
  _template/          Copy this to start a new game
  star-catcher/       Sample game
  football/           Football field and pieces in simple shapes (no gameplay yet)
```

## Add a new game

1. Copy `games/_template/` to `games/<your-game-id>/`.
2. Change the title in its `index.html` and write the game in `game.js`. Engine helpers are on `window.Engine`.
3. Add an entry for it in `games/games.js`.
