(function () {
  // Online play between two phones, over WebRTC with PeerJS.
  //
  // The host makes a match and shares a link or a short code. The guest opens the
  // link (or types the code), connects straight to the host and plays the red team.
  // PeerJS's free broker is only used so the two phones can find each other; after
  // that the moves go directly between them. sync.js holds the match messages
  // (used here as FootballPlay.startOnline / receive / stopOnline); this file is the connection
  // and the dialog.
  const PEER_SCRIPT = '../../shared/vendor/peerjs.min.js';
  const PREFIX = 'joguinhos-football-';
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
  const CODE_LENGTH = 5;
  const P = window.FootballPlay;

  let peer = null;
  let conn = null;
  let code = '';
  let state = 'idle'; // idle | hosting | joining | connected

  // --- Dialog ---------------------------------------------------------------

  const GLOBE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 2.6 15.3 0 18M12 3c-2.6 2.7-2.6 15.3 0 18"/></svg>';
  const nav = document.querySelector('nav');
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'online-open';
  openBtn.innerHTML = `${GLOBE}<span>Play online</span>`;
  nav.insertBefore(openBtn, nav.querySelector('[data-theme-toggle]'));

  const dialog = document.createElement('dialog');
  dialog.className = 'online-dialog';
  dialog.innerHTML = `
    <form method="dialog"><button class="close" aria-label="Close">✕</button></form>
    <header>
      <span class="globe" aria-hidden="true">${GLOBE}</span>
      <h2>Play online</h2>
    </header>
    <p class="status" role="status" aria-live="polite" hidden></p>
    <div class="view idle">
      <section class="card">
        <h3>Start a match</h3>
        <p class="sub">You play <b class="blue">blue</b>. Your friend joins with a link or a code.</p>
        <button type="button" class="primary host">Host a match</button>
      </section>
      <section class="card">
        <h3>Join a friend</h3>
        <p class="sub">You play <b class="red">red</b>. Type the code your friend shows you.</p>
        <form class="join-form">
          <input class="code-input" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false"
                 maxlength="${CODE_LENGTH}" placeholder="• • • • •" aria-label="Match code">
          <button type="submit" class="primary">Join</button>
        </form>
      </section>
    </div>
    <div class="view share" hidden>
      <button type="button" class="code" aria-label="Match code, tap to copy"></button>
      <p class="hint">Tap the code to copy it</p>
      <div class="row">
        <button type="button" class="primary share-link">Share link</button>
        <button type="button" class="copy-link">Copy link</button>
      </div>
      <p class="waiting"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Waiting for your friend</p>
    </div>
    <div class="view connected" hidden>
      <div class="teams">
        <span class="chip blue">You: <b class="me-team"></b></span>
        <span class="chip red">Friend: <b class="them-team"></b></span>
      </div>
      <p class="hint">Each of you plans your moves and presses Go. The turn plays when both have.</p>
    </div>
    <button type="button" class="leave" hidden>Leave match</button>`;
  document.getElementById('game').appendChild(dialog); // inside #game so it gets the board's colours

  const $ = (sel) => dialog.querySelector(sel);
  const views = { idle: $('.idle'), share: $('.share'), connected: $('.connected') };
  const statusEl = $('.status');
  const leaveBtn = $('.leave');
  const input = $('.code-input');

  function show(view, text, isError = false) {
    for (const [name, el] of Object.entries(views)) el.hidden = name !== view;
    leaveBtn.hidden = view === 'idle';
    statusEl.textContent = text || '';
    statusEl.classList.toggle('error', isError);
    statusEl.hidden = !text;
    openBtn.classList.toggle('live', state === 'connected');
    openBtn.querySelector('span').textContent = state === 'connected' ? 'Online' : 'Play online';
  }

  openBtn.addEventListener('click', () => dialog.showModal());

  const link = () => `${location.origin}${location.pathname}?join=${code}`;

  // --- Connection -----------------------------------------------------------

  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PEER_SCRIPT;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the connection library.'));
      document.head.appendChild(s);
    });
  }

  function randomCode() {
    let c = '';
    const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
    for (const b of bytes) c += ALPHABET[b % ALPHABET.length];
    return c;
  }

  /** Closes the connection and goes back to playing the computer. */
  function teardown(message) {
    const wasOnline = !!P.online;
    try { conn?.close(); } catch (e) { /* already closed */ }
    try { peer?.destroy(); } catch (e) { /* already closed */ }
    conn = peer = null;
    state = 'idle';
    if (wasOnline) P.stopOnline();
    show('idle', message || '', !!message && !/^You left/.test(message));
    // Say why the match ended, even when the dialog was closed.
    if (message && !dialog.open) dialog.showModal();
  }

  function attach(c, role) {
    conn = c;
    c.on('open', () => {
      state = 'connected';
      P.startOnline(role, (msg) => { if (c.open) c.send(msg); });
      $('.me-team').textContent = role === 'host' ? 'blue' : 'red';
      $('.them-team').textContent = role === 'host' ? 'red' : 'blue';
      show('connected', role === 'host' ? 'Your friend joined!' : 'Connected!');
      setTimeout(() => dialog.open && dialog.close(), 1600);
    });
    c.on('data', (msg) => P.receive(msg));
    c.on('close', () => { if (conn === c) teardown('The other player left. Back to playing the computer.'); });
    c.on('error', () => { if (conn === c) teardown('The connection failed.'); });
  }

  async function host(attempt = 0) {
    state = 'hosting';
    show('idle', 'Setting up…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    code = randomCode();
    peer = new window.Peer(PREFIX + code);
    peer.on('open', () => {
      $('.code').textContent = code;
      show('share', '');
    });
    peer.on('connection', (c) => {
      if (conn) { c.on('open', () => c.close()); return; } // one friend at a time
      attach(c, 'host');
    });
    peer.on('disconnected', () => { if (state === 'hosting') peer.reconnect(); });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && attempt < 4) {
        peer.destroy();
        host(attempt + 1);
      } else teardown('Could not reach the matchmaking service. Check your connection and try again.');
    });
  }

  async function join(raw) {
    const wanted = String(raw).trim().toUpperCase();
    if (wanted.length !== CODE_LENGTH) { show('idle', `The code has ${CODE_LENGTH} characters.`); return; }
    state = 'joining';
    show('idle', 'Connecting…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    peer = new window.Peer();
    peer.on('open', () => {
      const c = peer.connect(PREFIX + wanted, { reliable: true });
      attach(c, 'guest');
      // Nobody answered: wrong code, or the host is gone.
      setTimeout(() => { if (state === 'joining' && conn === c) teardown('No match found with that code.'); }, 12000);
    });
    peer.on('error', (err) => {
      teardown(err.type === 'peer-unavailable'
        ? 'No match found with that code.'
        : 'Could not reach the matchmaking service. Check your connection and try again.');
    });
  }

  $('.host').addEventListener('click', () => host());
  $('.join-form').addEventListener('submit', (e) => { e.preventDefault(); join(input.value); });
  input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
  leaveBtn.addEventListener('click', () => teardown('You left the match.'));

  $('.code').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code); $('.share .hint').textContent = 'Code copied ✓'; } catch (e) { /* ignore */ }
  });
  $('.copy-link').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(link()); e.target.textContent = 'Copied ✓'; }
    catch (err) { e.target.textContent = link(); }
    setTimeout(() => { e.target.textContent = 'Copy link'; }, 2000);
  });
  $('.share-link').addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Football · Joguinhos', text: `Play football with me! Code ${code}`, url: link() }); } catch (e) { /* cancelled */ }
    } else $('.copy-link').click();
  });

  window.addEventListener('pagehide', () => { try { peer?.destroy(); } catch (e) { /* ignore */ } });

  // Opened from a friend's link: join straight away.
  const joinCode = new URLSearchParams(location.search).get('join');
  if (joinCode) {
    input.value = joinCode.toUpperCase().slice(0, CODE_LENGTH);
    dialog.showModal();
    join(joinCode);
  }

  // Test hook: the same connection, over a stand-in transport.
  window.FootballOnline = { attach, show, get state() { return state; } };
})();
