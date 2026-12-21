// Light and dark mode shared by the launcher and every game.
//
// Load this with a plain <script> tag in <head>, before the stylesheets, so the
// page never flashes in the wrong mode. The choice is saved in localStorage, so
// switching on any page changes every page of the site, including tabs that are
// already open. With no saved choice the page follows the system setting.
//
// The mode is set as data-theme="light" or "dark" on <html>; style it in CSS with
// :root[data-theme="dark"]. Any element with data-theme-toggle becomes a button
// that switches the mode. Canvas games read the mode with Theme.get() and redraw
// with Theme.onChange(callback). Everything lives on window.Theme.

(function () {
  const KEY = 'joguinhos:theme';
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const listeners = [];

  function saved() {
    try {
      const value = localStorage.getItem(KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (e) {
      return null; // storage blocked: fall back to the system setting
    }
  }

  /** The saved choice, or the system setting when none was picked. */
  const preferred = () => saved() || (system.matches ? 'dark' : 'light');

  const get = () => root.dataset.theme;

  function apply(mode) {
    if (mode === get()) return;
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    updateToggles();
    for (const callback of listeners) callback(mode);
  }

  /** Sets 'light' or 'dark' on this page and on every other page of the site. */
  function set(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) { /* only this page changes */ }
    apply(mode);
  }

  const toggle = () => set(get() === 'dark' ? 'light' : 'dark');

  /** Calls callback(mode) every time the mode changes. */
  function onChange(callback) {
    listeners.push(callback);
  }

  function updateToggles() {
    const dark = get() === 'dark';
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      button.textContent = dark ? '☀️' : '🌙';
      button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      button.title = button.getAttribute('aria-label');
    }
  }

  apply(preferred());

  // Another page of the site changed the mode.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) apply(preferred());
  });
  // The system setting changed and no mode was picked here.
  system.addEventListener('change', () => {
    if (!saved()) apply(preferred());
  });
  // Coming back with the browser's back button can show an old copy of the page.
  window.addEventListener('pageshow', () => {
    const mode = saved();
    if (mode) apply(mode);
  });

  document.addEventListener('DOMContentLoaded', () => {
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      button.addEventListener('click', toggle);
    }
    updateToggles();
  });

  window.Theme = { get, set, toggle, onChange };
})();
