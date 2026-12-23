(function () {
  // Online play between two phones, over WebRTC with PeerJS.
  //
  // The host makes a match and shares a link or a short code. The guest opens the
  // link (or types the code), connects straight to the host and plays the red team.
  // PeerJS's free broker is only used so the two phones can find each other; after
  // that the moves go directly between them. sync.js holds the match messages
  // (used here as FootballPlay.startOnline / receive / stopOnline); this file is the connection
  // and the dialog.
  //
  // A dropped link does not end the match. Both phones keep it and try for a
  // minute to connect again: the guest calls the host's code back, the host waits
  // for it. Each side also pings the other, to notice a link that died silently.
  const PEER_SCRIPT = '../../shared/vendor/peerjs.min.js';
  const PREFIX = 'joguinhos-football-';
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
  const CODE_LENGTH = 5;
  const NO_MATCH = 'No match found with that code.';
  const NO_SERVICE = 'Could not reach the matchmaking service. Check your connection and try again.';
  const P = window.FootballPlay;

  let peer = null;
  let conn = null;
  let code = '';
  let state = 'idle'; // idle | hosting | joining | connected | reconnecting
  let role = null;    // 'host' | 'guest'
  let token = '';     // tells the host it is the same friend calling back
  let lastHeard = 0;  // when the other phone last sent anything
  let lostAt = 0;     // when the link dropped
  let attemptAt = 0;  // when the guest last tried to call back

  // How often to check the link, and how long to wait for things (ms).
  const timing = { beat: 2000, silent: 8000, retry: 8000, giveUp: 60000 };
  let beatTimer = null;
  let other = null;   // {id, nick} of the player at the other end, for adding as a friend
  let listing = null; // {resolve, reject} of the host() waiting for its code

  // --- Dialog ---------------------------------------------------------------

  const GLOBE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 2.6 15.3 0 18M12 3c-2.6 2.7-2.6 15.3 0 18"/></svg>';
  const nav = document.querySelector('nav');
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'online-open';
  openBtn.innerHTML = GLOBE; // the symbol only; the name is for screen readers and tooltips
  const label = (text) => { openBtn.title = text; openBtn.setAttribute('aria-label', text); };
  label('Play online');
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
      <button type="button" class="primary befriend" hidden></button>
      <p class="hint befriended" hidden></p>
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
    openBtn.classList.toggle('lost', state === 'reconnecting');
    label(state === 'connected' ? 'Online' : state === 'reconnecting' ? 'Reconnecting…' : 'Play online');
  }

  openBtn.addEventListener('click', () => { offerFriend(); dialog.showModal(); });

  /** The button that adds the other player as a friend, when that is possible. */
  function offerFriend() {
    const friends = window.Friends;
    const button = $('.befriend');
    button.hidden = !(friends && other && friends.canAdd(other.id));
    if (!button.hidden) {
      const name = other.nick || 'your opponent';
      button.textContent = friends.wasAskedBy(other.id) ? `Accept ${name} as a friend` : `Add ${name} as a friend`;
    }
    if (!other) $('.befriended').hidden = true;
  }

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
    const [c, p] = [conn, peer];
    conn = peer = null;
    listing?.reject(new Error(message || 'The match was cancelled.'));
    listing = null;
    delete window.Football.match.friendName;
    other = null;
    offerFriend();
    state = 'idle';
    role = null;
    clearInterval(beatTimer);
    const close = () => {
      try { c?.close(); } catch (e) { /* already closed */ }
      try { p?.destroy(); } catch (e) { /* already closed */ }
    };
    // Tell the other phone this is goodbye, not a drop, and let that get there.
    if (c?.open) { c.send({ t: 'bye' }); setTimeout(close, 300); } else close();
    if (wasOnline) P.stopOnline();
    show('idle', message || '', !!message && !/^You left/.test(message));
    // Say why the match ended, even when the dialog was closed.
    if (message && !dialog.open) dialog.showModal();
  }

  const LEFT = 'The other player left. Back to playing the computer.';

  function attach(c) {
    conn = c;
    lastHeard = Date.now();
    c.on('open', () => {
      if (conn !== c) return;
      lastHeard = Date.now();
      const send = (msg) => { if (c.open) c.send(msg); };
      const again = !!P.online;
      state = 'connected';
      if (again) P.resumeOnline(send);
      else {
        P.startOnline(role, send);
        clearInterval(beatTimer);
        beatTimer = setInterval(beat, timing.beat);
      }
      send({ t: 'nick', nick: window.Friends?.nick || '', id: window.Friends?.id || '' });
      $('.me-team').textContent = role === 'host' ? 'blue' : 'red';
      $('.them-team').textContent = role === 'host' ? 'red' : 'blue';
      show('connected', again ? 'Reconnected!' : role === 'host' ? 'Your friend joined!' : 'Connected!');
      // Stay open while there is somebody to add.
      setTimeout(() => dialog.open && $('.befriend').hidden && dialog.close(), 1600);
    });
    c.on('data', (msg) => {
      if (conn !== c) return;
      lastHeard = Date.now();
      if (msg?.t === 'bye') teardown(LEFT);
      else if (msg?.t === 'nick') {
        window.Football.match.friendName = String(msg.nick || '').slice(0, 16);
        window.Football.controls.update();
        const before = other?.id;
        other = { id: String(msg.id || ''), nick: window.Football.match.friendName };
        offerFriend();
        // Somebody new to add: make sure the offer is seen.
        if (other.id !== before && !$('.befriend').hidden && !dialog.open) dialog.showModal();
      } else if (msg?.t === 'friend') {
        window.Friends?.offered(msg);
        offerFriend();
        // They asked: show it, unless that leaves nothing to do.
        if (!$('.befriend').hidden && !dialog.open) dialog.showModal();
      } else if (msg?.t !== 'ping') P.receive(msg);
    });
    c.on('close', () => { if (conn === c) lost(); });
    c.on('error', () => { if (conn === c) lost(); });
  }

  /** The link to the other phone is gone. */
  function lost() {
    if (!P.online) { teardown('The connection failed.'); return; }
    const c = conn;
    conn = null;
    try { c?.close(); } catch (e) { /* already closed */ }
    if (state === 'reconnecting') return;
    state = 'reconnecting';
    lostAt = Date.now();
    attemptAt = 0;
    P.pauseOnline();
    show('connected', 'Connection lost. Reconnecting…', true);
  }

  /** Runs every couple of seconds once a match has started. */
  function beat() {
    const now = Date.now();
    if (state === 'connected') {
      if (now - lastHeard > timing.silent) lost();
      else if (conn?.open) conn.send({ t: 'ping' });
    }
    if (state === 'reconnecting' && now - lostAt > timing.giveUp) {
      teardown('Could not reconnect. Back to playing the computer.');
    } else if (role === 'host') {
      keepListed();
    } else if (state === 'reconnecting' && now - attemptAt >= timing.retry) {
      attemptAt = now;
      callBack();
    }
  }

  /** Host: stay findable under the match code, so the friend can call (back). */
  function keepListed() {
    if (!peer || peer.destroyed) openHostPeer();
    else if (peer.disconnected) peer.reconnect();
  }

  /** Guest: a fresh try at the host, dropping whatever was left of the last one. */
  function callBack() {
    const [c, p] = [conn, peer];
    conn = null;
    try { c?.close(); p?.destroy(); } catch (e) { /* already closed */ }
    peer = new window.Peer();
    const mine = peer;
    mine.on('open', () => { if (peer === mine) call(); });
    // Not reachable yet: the next try comes from beat().
    mine.on('error', () => {});
  }

  /** Guest: connects to the host's code. */
  function call() {
    attach(peer.connect(PREFIX + code, { reliable: true, metadata: { token } }));
  }

  function openHostPeer(attempt = 0) {
    peer = new window.Peer(PREFIX + code);
    const mine = peer;
    mine.on('open', () => {
      if (peer !== mine || state !== 'hosting') return;
      $('.code').textContent = code;
      listing?.resolve(code);
      listing = null;
      show('share', '');
    });
    mine.on('connection', (c) => {
      if (peer !== mine) return;
      const caller = c.metadata?.token || '';
      // One friend at a time, but the same friend may call again after a drop.
      if (P.online ? caller !== token : !!conn) { c.on('open', () => c.close()); return; }
      token = caller;
      const old = conn;
      if (old) { lost(); }
      attach(c);
    });
    mine.on('error', (err) => {
      if (peer !== mine) return;
      // Code already taken while still setting up: pick another one.
      if (err.type === 'unavailable-id' && !$('.code').textContent && attempt < 4) {
        mine.destroy();
        code = randomCode();
        openHostPeer(attempt + 1);
      } else if (!$('.code').textContent) teardown(NO_SERVICE);
      // Otherwise we only lost touch with the matchmaking service, which the match
      // does not need; keepListed() gets us back on it.
    });
  }

  async function host() {
    state = 'hosting';
    role = 'host';
    token = '';
    $('.code').textContent = '';
    show('idle', 'Setting up…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    if (state !== 'hosting' || peer) return; // cancelled, or started again, meanwhile
    code = randomCode();
    openHostPeer();
    clearInterval(beatTimer);
    beatTimer = setInterval(beat, timing.beat);
  }

  async function join(raw) {
    const wanted = String(raw).trim().toUpperCase();
    if (wanted.length !== CODE_LENGTH) { show('idle', `The code has ${CODE_LENGTH} characters.`); return; }
    state = 'joining';
    role = 'guest';
    code = wanted;
    token = randomCode() + randomCode();
    show('idle', 'Connecting…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    peer = new window.Peer();
    const mine = peer;
    mine.on('open', () => {
      if (peer !== mine || state !== 'joining') return;
      call();
      const c = conn;
      // Nobody answered: wrong code, or the host is gone.
      setTimeout(() => { if (state === 'joining' && conn === c) teardown(NO_MATCH); }, 12000);
    });
    mine.on('error', (err) => {
      // Once the match is on, the matchmaking service is only needed to call back.
      if (peer !== mine || P.online) return;
      teardown(err.type === 'peer-unavailable' ? NO_MATCH : NO_SERVICE);
    });
  }

  $('.befriend').addEventListener('click', () => {
    const card = window.Friends.pair(other.id, other.nick);
    if (!card || !conn?.open) return; // no nickname yet: the Friends dialog is now open
    conn.send({ t: 'friend', ...card });
    offerFriend();
    const done = $('.befriended');
    done.textContent = `${other.nick || 'Your opponent'} is in your friends. They show as online once they add you too.`;
    done.hidden = false;
  });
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

  // Closing the page says goodbye; a page only put aside (persisted) keeps the match.
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    try { if (conn?.open) conn.send({ t: 'bye' }); peer?.destroy(); } catch (err) { /* ignore */ }
  });
  // Back from another app: don't count the time away as silence, and check at once.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !role) return;
    if (state === 'connected') lastHeard = Date.now();
    else if (state === 'reconnecting') { lostAt = Date.now(); attemptAt = 0; }
    beat();
  });

  /** Joins the match with this code, showing how it goes. */
  function joinShown(wanted) {
    input.value = String(wanted).toUpperCase().slice(0, CODE_LENGTH);
    if (!dialog.open) dialog.showModal();
    join(wanted);
  }

  // A nickname picked during the match: tell the other player, so both can add each other.
  window.addEventListener('friends:profile', () => {
    if (conn?.open) conn.send({ t: 'nick', nick: window.Friends.nick, id: window.Friends.id });
    offerFriend();
  });

  // Requests to play between friends (shared/friends.js).
  window.Friends?.setGame({
    id: 'football',
    title: 'Football',
    busy: () => !!P.online || state === 'joining',
    /** Hosts a new match and resolves with its code once a friend can join it. */
    host() {
      teardown();
      const ready = new Promise((resolve, reject) => { listing = { resolve, reject }; });
      host();
      return ready;
    },
    join(wanted) { teardown(); joinShown(wanted); },
    cancel() { if (state === 'hosting') teardown(); },
  });

  // Opened from a friend's link: join straight away.
  const joinCode = new URLSearchParams(location.search).get('join');
  if (joinCode) joinShown(joinCode);

  // Test hook: the connection's state, and its timings.
  window.FootballOnline = { timing, get state() { return state; } };
})();
