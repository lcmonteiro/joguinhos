(function () {
  // Matches between two friends' phones, over WebRTC with PeerJS.
  //
  // A match starts from a request to play (shared/friends.js): the one asking
  // hosts it under a throwaway code and plays blue, and the one accepting connects
  // to that code and plays red. Nobody sees or types the code. PeerJS's free broker
  // is only used so the two phones can find each other; after that the moves go
  // directly between them. sync.js holds the match messages (used here as
  // FootballPlay.startOnline / receive / stopOnline); this file is the connection
  // and the match section of the online menu.
  //
  // A dropped link does not end the match. Both phones keep it and try for a
  // minute to connect again: the guest calls the host's code back, the host waits
  // for it. Each side also pings the other, to notice a link that died silently.
  //
  // Leaving the page is a drop too, not a goodbye: the tab keeps a note of the
  // match (sessionStorage), and coming back within that minute takes it up again.
  // Only "Leave match" ends it at once.
  const PREFIX = 'joguinhos-football-';
  const CODE_LENGTH = 5;
  const NO_MATCH = 'Could not connect to your friend.';
  const NO_SERVICE = 'Could not reach the matchmaking service. Check your connection and try again.';
  const P = window.FootballPlay;
  const SAVED = 'joguinhos:football:match'; // the note to come back with

  let peer = null;
  let conn = null;
  let code = '';
  let state = 'idle'; // idle | hosting | joining | connected | reconnecting
  let role = null;    // 'host' | 'guest'
  let token = '';     // tells the host it is the same friend calling back
  let friendId = '';  // the friend's code (shared/friends.js)
  let lastHeard = 0;  // when the other phone last sent anything
  let lostAt = 0;     // when the link dropped
  let attemptAt = 0;  // when the guest last tried to call back

  // How often to check the link, and how long to wait for things (ms).
  const timing = { beat: 2000, silent: 8000, retry: 8000, giveUp: 60000, unanswered: 90000 };
  let beatTimer = null;
  let listing = null;
  let listed = false;  // host: the broker knows the code
  let unanswered;      // host: gives up when the friend never connects
 // {resolve, reject} of the host() waiting for its code

  // --- Match section ---------------------------------------------------------
  // The match, shown in the same menu as the friends (shared/friends.js).

  const friends = window.Friends;
  const { loadPeer } = friends;
  const randomCode = () => friends.randomCode(CODE_LENGTH);
  const panel = document.createElement('section');
  panel.className = 'online-panel';
  panel.innerHTML = `
    <h3>Match</h3>
    <p class="status" role="status" aria-live="polite" hidden></p>
    <div class="view connected" hidden>
      <div class="teams">
        <span class="chip blue">You: <b class="me-team"></b></span>
        <span class="chip red">Friend: <b class="them-team"></b></span>
      </div>
      <p class="hint">Each of you plans your moves and presses Go. The turn plays when both have.</p>
    </div>
    <button type="button" class="leave" hidden>Leave match</button>`;
  friends.mount(panel, { within: document.getElementById('game'), heading: 'Play online' });

  const $ = (sel) => panel.querySelector(sel);
  const connected = $('.connected');
  const statusEl = $('.status');
  const leaveBtn = $('.leave');

  /** Shows where the match stands. Hidden while there is nothing to say. */
  function show(text, isError = false) {
    const inMatch = !!P.online;
    connected.hidden = !inMatch;
    leaveBtn.hidden = !inMatch && state !== 'joining';
    statusEl.textContent = text || '';
    statusEl.classList.toggle('error', isError);
    statusEl.hidden = !text;
    friends.arrange({
      active: inMatch || state === 'joining',
      hidden: !inMatch && !text,
      link: state === 'connected' ? 'live' : state === 'reconnecting' ? 'lost' : '',
    });
  }
  show();

  function showTeams() {
    $('.me-team').textContent = role === 'host' ? 'blue' : 'red';
    $('.them-team').textContent = role === 'host' ? 'red' : 'blue';
  }

  // --- Coming back ----------------------------------------------------------

  /** Notes down the match being played, for this tab to find if the page is left. */
  function remember() {
    const match = P.online && P.snapshot();
    if (!match) return;
    const note = { role, code, token, friendId, friendName: window.Football.match.friendName, match, at: Date.now() };
    try { sessionStorage.setItem(SAVED, JSON.stringify(note)); } catch (e) { /* storage blocked: no coming back */ }
  }

  function forgetMatch() {
    try { sessionStorage.removeItem(SAVED); } catch (e) { /* storage blocked */ }
  }

  /** The note of a match this tab left a short while ago, if any. */
  function remembered() {
    try {
      const note = JSON.parse(sessionStorage.getItem(SAVED));
      return note && Date.now() - note.at < timing.giveUp ? note : null;
    } catch (e) { return null; }
  }

  /** Back on the page: the match as it was left, then the same as after a drop. */
  async function comeBack(note) {
    ({ role, code, token, friendId } = note);
    state = 'reconnecting';
    listed = true; // the code is ours: if the broker still holds it, try again
    P.startOnline(role, () => {});
    P.restoreOnline(note.match);
    P.pauseOnline();
    window.Football.match.friendName = note.friendName;
    window.Football.controls.update();
    showTeams();
    show('Rejoining your match…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    if (state !== 'reconnecting') return; // left meanwhile
    lostAt = Date.now();
    attemptAt = 0;
    clearInterval(beatTimer);
    beatTimer = setInterval(beat, timing.beat);
    beat();
  }

  // --- Connection -----------------------------------------------------------

  /** Closes the connection and goes back to playing the computer. */
  function teardown(message) {
    const wasOnline = !!P.online;
    const [c, p] = [conn, peer];
    conn = peer = null;
    forgetMatch();
    clearTimeout(unanswered);
    listing?.reject(new Error(message || 'The match was cancelled.'));
    listing = null;
    delete window.Football.match.friendName;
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
    show(message || '', !!message && !/^You left/.test(message));
    // Say why the match ended, even when the dialog was closed.
    if (message) friends.open();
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
      clearTimeout(unanswered);
      if (again) P.resumeOnline(send);
      else {
        P.startOnline(role, send);
        clearInterval(beatTimer);
        beatTimer = setInterval(beat, timing.beat);
      }
      send({ t: 'nick', nick: friends.nick });
      showTeams();
      remember();
      show(again ? 'Reconnected!' : role === 'host' ? 'Your friend joined!' : 'Connected!');
      // Out of the way once read, unless the match has ended or dropped meanwhile.
      setTimeout(() => { if (conn === c && state === 'connected') friends.close(); }, 1600);
    });
    c.on('data', (msg) => {
      if (conn !== c) return;
      lastHeard = Date.now();
      if (msg?.t === 'bye') teardown(LEFT);
      else if (msg?.t === 'nick') {
        window.Football.match.friendName = String(msg.nick || '').slice(0, 16);
        window.Football.controls.update();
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
    show('Connection lost. Reconnecting…', true);
  }

  /** Runs every couple of seconds once a match has started. */
  function beat() {
    const now = Date.now();
    remember();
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
    peer = friends.newPeer();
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
    peer = friends.newPeer(PREFIX + code);
    const mine = peer;
    mine.on('open', () => {
      if (peer !== mine || state !== 'hosting') return;
      listed = true;
      listing?.resolve(code);
      listing = null;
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
      if (err.type === 'unavailable-id' && !listed && attempt < 4) {
        mine.destroy();
        code = randomCode();
        openHostPeer(attempt + 1);
      } else if (!listed) teardown(NO_SERVICE);
      // Otherwise we only lost touch with the matchmaking service, which the match
      // does not need; keepListed() gets us back on it.
    });
  }

  async function host() {
    state = 'hosting';
    role = 'host';
    token = '';
    listed = false;
    show();
    // Accepted or not, a friend who has not connected by now is not coming.
    unanswered = setTimeout(() => { if (state === 'hosting') teardown(NO_MATCH); }, timing.unanswered);
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    if (state !== 'hosting' || peer) return; // cancelled, or started again, meanwhile
    code = randomCode();
    openHostPeer();
    clearInterval(beatTimer);
    beatTimer = setInterval(beat, timing.beat);
  }

  async function join(raw) {
    const wanted = String(raw).trim().toUpperCase();
    if (wanted.length !== CODE_LENGTH) { teardown(NO_MATCH); return; }
    state = 'joining';
    role = 'guest';
    code = wanted;
    token = randomCode() + randomCode();
    show('Connecting…');
    try { await loadPeer(); } catch (e) { return teardown(e.message); }
    peer = friends.newPeer();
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

  leaveBtn.addEventListener('click', () => teardown('You left the match.'));

  // Leaving the page drops the link without a goodbye, to come back to.
  window.addEventListener('pagehide', () => {
    remember();
    try { peer?.destroy(); } catch (err) { /* ignore */ }
  });
  // Shown again from the back button's memory, its link is gone: start over from the note.
  window.addEventListener('pageshow', (e) => { if (e.persisted && role) location.reload(); });
  // Back from another app: don't count the time away as silence, and check at once.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !role) return;
    if (state === 'connected') lastHeard = Date.now();
    else if (state === 'reconnecting') { lostAt = Date.now(); attemptAt = 0; }
    beat();
  });

  /** Joins the match a friend is hosting, showing how it goes. */
  function joinShown(wanted, from) {
    forgetMatch();
    friendId = from || '';
    friends.open();
    join(wanted);
  }

  // Requests to play between friends (shared/friends.js).
  friends.setGame({
    id: 'football',
    title: 'Football',
    // A request from the friend of this very match means they lost it: not busy to them.
    busy: (from) => state === 'joining' || (!!P.online && !(from && from === friendId)),
    /** Hosts a new match and resolves with its code once the friend can join it. */
    host(to) {
      teardown();
      friendId = to;
      const ready = new Promise((resolve, reject) => { listing = { resolve, reject }; });
      host();
      return ready;
    },
    join(wanted, from) { teardown(); joinShown(wanted, from); },
    cancel() { if (state === 'hosting') teardown(); },
  });

  // Sent here by a request accepted on another page. The code is used up at once,
  // so that reloading does not try it again.
  const params = new URLSearchParams(location.search);
  const joinCode = params.get('join');
  const note = remembered();
  if (joinCode) {
    history.replaceState(null, '', location.pathname);
    joinShown(joinCode, params.get('with'));
  } else if (note) comeBack(note);

  // Test hook: the connection's state, and its timings.
  window.FootballOnline = { timing, get state() { return state; } };
})();
