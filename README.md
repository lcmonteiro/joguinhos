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
  theme.js            Light and dark mode, shared by every page
  style.css           Shared styles for the launcher and game pages
games/
  games.js            Registry of games shown on the launcher
  _template/          Copy this to start a new game
  star-catcher/       Sample game
  football/           Football field and pieces in simple shapes (no gameplay yet)
    themes.css        Colours and line sizes of the board; add new themes here
```

## Add a new game

1. Copy `games/_template/` to `games/<your-game-id>/`.
2. Change the title in its `index.html` and write the game in `game.js`. Engine helpers are on `window.Engine`.
3. Add an entry for it in `games/games.js`.
4. Give it colours for light and dark mode (see below). The template already does.

## Light and dark mode

The launcher and every game have a ☀️/🌙 button that switches between light and dark mode. The choice is saved in the browser, so it is the same on every page and changes open tabs too. With no choice saved, the site follows the system setting.

`shared/theme.js` sets `data-theme="light"` or `"dark"` on `<html>`. Load it in `<head>` before the stylesheets, and add `<button class="theme-toggle" type="button" data-theme-toggle></button>` where the button should go. In CSS, style dark mode with `:root[data-theme="dark"]`. In a canvas game, read the mode with `Theme.get()`; a game that only draws once can redraw with `Theme.onChange(callback)`.

## Football board themes

All colours and line sizes of the football board live in `games/football/themes.css` as CSS variables. To add a theme, add a block there named with `#game[data-board-theme="<name>"]` and change the values. Open the page with `?theme=<name>` to see it, or set `data-board-theme="<name>"` on `#game`. From code, `FootballScene.setTheme('<name>')` switches and redraws.

The board's colours for the site's dark mode are in the last block of `themes.css`. A named board theme still wins over them.
