(function () {
  // Nickname, friends and requests to play, shared by every page of the site.
  //
  // Each browser keeps a nickname and a permanent friend code. While a page of the
  // site is open it listens on PeerJS's free broker under that code, and calls its
  // friends' codes: whoever answers is online. Friendship goes both ways: somebody
  // who adds your code shows up as a request until you add them too, and only then
  // do they see you online. There is no server of our own: the profile and the
  // friends live in localStorage.
  //
  // A friend code is not secret, so two friends also agree on a long secret key,
  // the first time they are connected as friends. Each time their pages meet again,
  // both prove they hold it (a random challenge answered with an HMAC), and only
  // then count as online or may ask to play.
  //
  // A game that can be played online registers itself with Friends.setGame(), and
  // then every online friend gets a Play button. It can also show the match it is
  // playing in the same menu, with Friends.mount().
  const root = new URL('..', document.currentScript.src);
  const PEER_SCRIPT = new URL('shared/vendor/peerjs.min.js', root).href;
  const PREFIX = 'joguinhos-user-';
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
  const CODE = new RegExp(`^[${ALPHABET}]{8}$`);
  const NICK_LENGTH = 16;
  // How often to talk, and how long to wait for things (ms).
  const timing = { beat: 3000, silent: 10000, dial: 10000, answer: 45000 };

  // --- Reaching the other phone ---------------------------------------------

  // Two phones often cannot connect directly (mobile data and home Wi-Fi, for
  // one), and then everything goes through a relay (TURN). This one is
  // ExpressTURN's free plan. Its username and password are not in the
  // repository: publishing the site writes them over the two marks below, from
  // the repository's secrets (.github/workflows/pages.yml). The published page
  // still shows them to whoever looks. A copy that was not published has no relay.
  const RELAY = 'turn:free.expressturn.com:3478';
  const RELAY_USER = '__TURN_USERNAME__';
  const RELAY_PASSWORD = '__TURN_PASSWORD__';
  const ICE = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    sdpSemantics: 'unified-plan',
  };
  if (!RELAY_USER.startsWith('__')) {
    ICE.iceServers.push({ urls: [`${RELAY}?transport=udp`, `${RELAY}?transport=tcp`], username: RELAY_USER, credential: RELAY_PASSWORD });
  }
  /** A PeerJS peer under `id`, or under one the broker picks. */
  const newPeer = (id) => new window.Peer(id, { config: ICE });

  // Which publish of the site this is, for the connection log: publishing writes
  // the commit over the mark, like the relay's password above.
  const BUILD = '__VERSION__';
  const VERSION = BUILD.startsWith('__') ? 'unpublished' : BUILD;

  // --- Saved on this device -------------------------------------------------

  const KEY = { profile: 'joguinhos:profile', friends: 'joguinhos:friends', requests: 'joguinhos:requests', ignored: 'joguinhos:ignored', keys: 'joguinhos:keys', ignoredAdds: 'joguinhos:ignored-adds' };
  const load = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; }
  };
  const save = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked: kept until the page closes */ }
  };

  let profile, friends, requests, ignored, keys, ignoredAdds;
  function read() {
    profile = load(KEY.profile, null); // {id, nick}
    friends = load(KEY.friends, []);   // [{id, nick}]
    requests = load(KEY.requests, []); // [{id, nick}] added me, or came in an invite link
    ignored = load(KEY.ignored, []);   // [id] not to be asked about again
    // id -> the `add` they were saying when ignored. Each time somebody taps Add
    // they make a new one, which is how a fresh request gets past `ignored`.
    ignoredAdds = load(KEY.ignoredAdds, {});
    // id -> {key, ok}: ok once the friend is known to have it too. Kept when a
    // friend is removed, so that adding them again still recognises them, unless
    // the key had stopped matching: then removing is how to start again.
    keys = load(KEY.keys, {});
  }
  read();

  const clean = (nick) => String(nick ?? '').replace(/\s+/g, ' ').trim().slice(0, NICK_LENGTH);
  const friend = (id) => friends.find((f) => f.id === id);
  const nameOf = (f) => f.nick || f.id;

  /** A random code of friend-code characters, of any length. */
  function randomCode(length = 8) {
    let c = '';
    for (const b of crypto.getRandomValues(new Uint8Array(length))) c += ALPHABET[b % ALPHABET.length];
    return c;
  }

  // --- Secret keys ----------------------------------------------------------

  const SECRET = /^[0-9a-f]{64}$/;
  const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const randomHex = (length) => hex(crypto.getRandomValues(new Uint8Array(length)));

  function setKey(id, key, ok) {
    keys[id] = { key, ok };
    save(KEY.keys, keys);
  }

  /** Proof that `from` holds the key, answering `to`'s challenge n. */
  async function sign(key, n, from, to) {
    const raw = Uint8Array.from(key.match(/../g), (x) => parseInt(x, 16));
    const k = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${n}|${from}|${to}`)));
  }

  // --- Connection log -------------------------------------------------------
  // What happened to the connections, to read or copy from the menu: a phone has
  // no console. It is kept on this device and says nothing about keys or addresses.
  const LOG = 'joguinhos:log';
  const LOG_LINES = 400;

  /** Adds a line. A `repeated` one (a retry) is noted only once a minute. */
  function log(text, repeated = false) {
    const lines = load(LOG, []);
    const now = Date.now();
    if (repeated && lines.some(([at, line]) => line === text && now - at < 60000)) return;
    lines.push([now, text]);
    save(LOG, lines.slice(-LOG_LINES));
  }

  const logText = () => load(LOG, []).map(([at, line]) => `${new Date(at).toISOString().slice(5, 19).replace('T', ' ')} ${line}`).join('\n');
  const called = (id) => nameOf(friend(id) || { id });

  /** Notes whether an open connection goes straight across or through the relay. */
  async function logRoute(who, pc) {
    try {
      const stats = await pc.getStats();
      const all = [...stats.values()];
      const transport = all.find((s) => s.type === 'transport' && s.selectedCandidatePairId);
      const pair = transport ? stats.get(transport.selectedCandidatePairId) : all.find((s) => s.type === 'candidate-pair' && s.nominated);
      const [mine, theirs] = [stats.get(pair?.localCandidateId), stats.get(pair?.remoteCandidateId)];
      if (mine && theirs) log(`${who}: route ${mine.candidateType} to ${theirs.candidateType}`);
    } catch (e) { /* no statistics: nothing to note */ }
  }

  /** The three lists that change together when somebody is added or turned down. */
  function saveLists() {
    save(KEY.friends, friends); save(KEY.requests, requests); save(KEY.ignored, ignored);
  }

  function setNick(raw) {
    const nick = clean(raw);
    if (!nick) return false;
    profile = { id: profile?.id || randomCode(), nick };
    save(KEY.profile, profile);
    use();
    connect();
    beat();
    render();
    return true;
  }

  function addFriend(id, nick = '') {
    if (!CODE.test(id) || id === profile?.id) return false;
    const asked = requests.find((r) => r.id === id);
    if (!friend(id)) friends.push({ id, nick: clean(nick || asked?.nick) });
    friend(id).add = randomCode();
    requests = requests.filter((r) => r.id !== id);
    ignored = ignored.filter((x) => x !== id);
    saveLists();
    beat();
    render();
    return true;
  }

  /** Removes a friend, or turns a request down, for good. */
  function forget(id) {
    const theirs = friend(id)?.theirs || requests.find((r) => r.id === id)?.add;
    if (theirs) {
      ignoredAdds[id] = theirs;
      save(KEY.ignoredAdds, ignoredAdds);
    }
    friends = friends.filter((f) => f.id !== id);
    requests = requests.filter((r) => r.id !== id);
    if (!ignored.includes(id)) ignored.push(id);
    if (seen.get(id)?.stranger) {
      delete keys[id];
      save(KEY.keys, keys);
      seen.delete(id);
    }
    saveLists();
    send(id, { t: 'bye' }, true);
    render();
  }

  function addRequest(id, nick, add) {
    if (friend(id) || id === profile?.id) return;
    if (ignored.includes(id)) {
      if (!add || add === ignoredAdds[id]) return;
      // They tapped Add since being turned down: ask again.
      ignored = ignored.filter((x) => x !== id);
      save(KEY.ignored, ignored);
    }
    const asked = requests.find((r) => r.id === id);
    if (asked && (!add || asked.add === add)) return;
    requests = [...requests.filter((r) => r.id !== id), { id, nick: clean(nick), add }].slice(-20);
    save(KEY.requests, requests);
    render();
  }

  // --- One tab at a time ----------------------------------------------------

  // Only one page can listen under the friend code. The one in use takes it (a
  // Web Lock says which): on being opened, shown, focused or touched, never on a
  // timer, so two pages in view do not keep taking it from each other. The others
  // wait, and one of them takes over when it closes. A match has a connection of
  // its own, and carries on. Without Web Locks, the first page keeps the code.
  const LOCK = 'joguinhos:friends';
  let owner = !navigator.locks;
  let taking = false;
  let queued = false;

  /** `now` takes the code from whoever has it; otherwise waits for it to be free. */
  function claim(now) {
    if (!profile || owner || (now ? taking : queued)) return;
    if (now) taking = true; else queued = true;
    const done = () => { if (now) taking = false; else queued = false; };
    navigator.locks.request(LOCK, now ? { steal: true } : {}, () => {
      done();
      owner = true;
      beat();
      return new Promise(() => {}); // held until the page goes, or another takes it
    }).catch(() => {
      done();
      release();
    });
  }

  /** Another page took over: say goodbye, so that friends call that one. */
  function release() {
    log('another tab took over the connection');
    owner = false;
    for (const id of links.keys()) send(id, { t: 'bye' }, true);
    const old = peer;
    peer = null;
    listed = 'no';
    for (const map of [links, dialled, seen, unreachable]) map.clear();
    if (outgoing) finish('');
    closeAsk();
    setTimeout(() => old?.destroy(), 200); // time for the goodbye to leave
    claim(false);
    render();
  }

  /** The page is being used. */
  const use = () => { if (!document.hidden) claim(true); };

  // --- Connections ----------------------------------------------------------

  let peer = null;
  let loading = false;
  let listed = 'no';        // 'no' | 'yes' | 'taken' (open in another tab)
  const links = new Map();  // friend code -> Set of connections, {c, heard, since, nonce, verified}
  const seen = new Map();   // friend code -> {at, playing, waiting, stranger}
  const dialled = new Map();
  const unreachable = new Set(); // friend codes whose page answered, but no connection could be made

  const linksOf = (id) => links.get(id) || links.set(id, new Set()).get(id);
  const isOnline = (id) => Date.now() - (seen.get(id)?.at || 0) < timing.silent;

  /** Sends to a friend over one open, verified connection. Returns false when there is none. */
  function send(id, msg, anyLink = false) {
    // The one heard from last: an older one may be a page the friend has left.
    const [link] = [...(links.get(id) || [])].filter((l) => l.c.open && (anyLink || l.verified)).sort((a, b) => b.heard - a.heard);
    link?.c.send(msg);
    return !!link;
  }

  const hello = (id) => ({ t: 'hello', nick: profile.nick, playing: game?.title || '', add: friend(id)?.add, v: VERSION });
  /** Notes which version the other page runs; one too old to say is noted as such. */
  const logVersion = (id, msg) => log(`${called(id)}: runs version ${/^[\w-]{1,20}$/.test(msg.v) ? msg.v : 'unknown (older)'}`, true);
  /** The `add` of a hello, if it has a sensible one. */
  const addOf = (msg) => (/^[A-Z0-9]{8}$/.test(msg.add) ? msg.add : undefined);

  /** Notes whether the other page has answered a connection that is not open yet. */
  function noteAnswer(link) {
    if (!link.opened && link.c.peerConnection?.remoteDescription) link.answered = true;
  }

  /** A connection is over. One that was answered but never opened is blocked by a network. */
  function ended(id, link) {
    if (!link.opened && link.answered) unreachable.add(id);
  }

  /** Drops every connection to a friend; beat() calls them again. */
  function hangUp(id) {
    for (const link of links.get(id) || []) setTimeout(() => link.c.close(), 0);
    links.delete(id);
    dialled.delete(id);
  }

  /** Agrees on a key with a friend if needed, checks it is them, and says hello. */
  function greet(id, link) {
    const k = keys[id];
    // The side with the smaller code makes the key, and repeats it until it is known to have arrived.
    if (profile.id < id && !k?.ok) {
      if (!k) setKey(id, randomHex(32), false);
      link.c.send({ t: 'key', key: keys[id].key });
    }
    if (keys[id] && !link.verified) {
      link.nonce ||= randomHex(16);
      link.c.send({ t: 'challenge', n: link.nonce });
    }
    link.c.send(hello(id));
  }

  function attach(c) {
    const id = c.peer.slice(PREFIX.length);
    const link = { c, heard: 0, since: Date.now() };
    linksOf(id).add(link);
    const current = () => !!links.get(id)?.has(link);
    const drop = () => { if (links.get(id)?.delete(link)) ended(id, link); };
    c.on('open', () => {
      link.opened = true;
      unreachable.delete(id);
      link.heard = Date.now();
      log(`${called(id)}: connection open`);
      logRoute(called(id), c.peerConnection);
      if (friend(id)) greet(id, link);
    });
    c.on('data', (msg) => { if (!current()) return; link.heard = Date.now(); receive(id, msg, link); });
    c.on('iceStateChanged', (state) => log(`${called(id)}: network ${state}`, true));
    c.on('close', () => { if (current() && link.opened) log(`${called(id)}: connection closed`); drop(); });
    c.on('error', (err) => { log(`${called(id)}: connection error ${err?.type || err?.message || ''}`, true); drop(); });
  }

  async function receive(id, msg, link) {
    if (!profile || !msg) return;
    const { c } = link;
    const f = friend(id);
    if (msg.t === 'bye') {
      log(`${called(id)}: said goodbye`);
      if (link.verified) {
        seen.delete(id);
        // That page is closing: drop its connections, so the next one gets called.
        hangUp(id);
        gone(id);
      } else {
        links.get(id)?.delete(link);
        c.close();
      }
      render();
    } else if (!f) {
      if (msg.t !== 'hello') return;
      logVersion(id, msg);
      addRequest(id, msg.nick, addOf(msg));
      if (ignored.includes(id)) log(`${called(id)}: request hidden, you removed or ignored them and they have not tapped Add since`, true);
      c.send({ t: 'pending' });
    } else if (msg.t === 'pending') {
      // Only said by somebody who does not have us, even over a link proved earlier.
      link.verified = false;
      seen.set(id, { at: 0, waiting: true });
      render();
    } else if (msg.t === 'key') {
      const k = keys[id];
      if (!SECRET.test(msg.key) || (k?.ok && k.key !== msg.key)) return;
      if (k?.key !== msg.key) link.verified = false;
      setKey(id, msg.key, true);
      c.send({ t: 'keyok' });
      greet(id, link);
    } else if (msg.t === 'keyok') {
      if (keys[id]) setKey(id, keys[id].key, true);
    } else if (msg.t === 'challenge') {
      if (keys[id] && /^[0-9a-f]{32}$/.test(msg.n)) {
        const mac = await sign(keys[id].key, msg.n, profile.id, id);
        if (c.open) c.send({ t: 'proof', mac });
      }
    } else if (msg.t === 'proof') {
      const k = keys[id];
      if (!k || !link.nonce) return;
      if (msg.mac === await sign(k.key, link.nonce, id, profile.id)) {
        link.verified = true;
        if (!k.ok) setKey(id, k.key, true);
        if (c.open) c.send(hello(id));
      } else if (k.ok && !isOnline(id)) seen.set(id, { at: 0, stranger: true });
      render();
    } else if (!link.verified) {
      // Nothing else counts until they have proved who they are.
    } else if (msg.t === 'hello') {
      logVersion(id, msg);
      const nick = clean(msg.nick);
      const theirs = addOf(msg) || f.theirs;
      if ((nick && nick !== f.nick) || theirs !== f.theirs) {
        f.nick = nick || f.nick;
        f.theirs = theirs;
        save(KEY.friends, friends);
      }
      seen.set(id, { at: Date.now(), playing: clean(msg.playing) });
      render();
    } else if (msg.t === 'invite') {
      invited(f, msg);
    } else if (msg.t === 'cancel') {
      if (incoming?.id === msg.id) closeAsk();
    } else if (msg.t === 'answer') {
      answered(f, msg);
    }
  }

  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = PEER_SCRIPT;
      s.onload = resolve;
      s.onerror = () => { s.remove(); reject(new Error('Could not load the connection library.')); };
      document.head.appendChild(s);
    });
  }

  /** Makes sure this page is listed under the friend code. */
  async function connect() {
    if (!profile || loading || !owner) return;
    if (peer && !peer.destroyed) {
      if (peer.disconnected) peer.reconnect();
      return;
    }
    loading = true;
    try { await loadPeer(); } catch (e) { return; } finally { loading = false; }
    if (!owner || (peer && !peer.destroyed)) return;
    const mine = newPeer(PREFIX + profile.id);
    peer = mine;
    mine.on('open', () => { if (peer === mine) { log('matchmaking service: connected'); listed = 'yes'; beat(); render(); } });
    mine.on('connection', (c) => {
      if (peer === mine && c.peer.startsWith(PREFIX) && CODE.test(c.peer.slice(PREFIX.length))) attach(c);
    });
    mine.on('disconnected', () => { if (peer === mine && listed !== 'taken') { log('matchmaking service: disconnected', true); listed = 'no'; render(); } });
    mine.on('error', (err) => {
      if (peer !== mine) return;
      const missing = err.type === 'peer-unavailable' && String(err.message).split(PREFIX)[1];
      log(missing ? `${called(missing)}: not on the site (no page answers to the code)` : `matchmaking service: ${err.type}`, true);
      // Another browser window (or the page just left) still holds the code: beat() tries again.
      if (err.type === 'unavailable-id') { listed = 'taken'; mine.destroy(); render(); }
      // The broker has no page under that code: the friend is away, not blocked.
      if (err.type === 'peer-unavailable') {
        unreachable.delete(String(err.message).split(PREFIX)[1]);
        render();
      }
    });
  }

  let lastBeat = Date.now();
  const wasOnline = new Set();

  /** Runs every few seconds: stay listed, call missing friends, say hello. */
  function beat() {
    const now = Date.now();
    // The phone stops the page's timers when it puts it to sleep.
    if (now - lastBeat > timing.silent) log(`page was paused for ${Math.round((now - lastBeat) / 1000)} s`);
    lastBeat = now;
    if (!profile) return;
    claim(false);
    connect();
    for (const [id, set] of links) {
      for (const link of set) {
        noteAnswer(link);
        const dead = link.c.open ? now - link.heard > timing.silent : now - link.since > timing.dial;
        if (dead) log(link.c.open ? `${called(id)}: nothing heard for ${Math.round((now - link.heard) / 1000)} s, hanging up` : `${called(id)}: call not completed`, !link.c.open);
        if (dead) { set.delete(link); ended(id, link); try { link.c.close(); } catch (e) { /* already closed */ } }
      }
    }
    for (const { id } of friends) {
      const set = linksOf(id);
      for (const link of set) if (link.c.open) greet(id, link);
      if (!set.size && listed === 'yes' && peer.open && now - (dialled.get(id) || 0) >= timing.dial) {
        dialled.set(id, now);
        log(`${called(id)}: calling`, true);
        const c = peer.connect(PREFIX + id, { reliable: true });
        if (c) attach(c);
      }
    }
    if (outgoing && !isOnline(outgoing.to)) gone(outgoing.to);
    if (incoming && !isOnline(incoming.from)) gone(incoming.from);
    render();
  }

  // --- Requests to play -----------------------------------------------------

  let game = null;     // {id, title, busy(from), host(to) -> Promise<code>, join(code, from), cancel()}
  let outgoing = null; // {to, id, timer}
  let incoming = null; // {from, id, game, code}
  let notice = '';

  function setGame(g) {
    game = g;
    render();
  }

  async function invite(f) {
    if (!game || outgoing || game.busy()) return;
    const mine = { to: f.id, id: randomCode() };
    outgoing = mine;
    notice = '';
    render();
    let code;
    try { code = await game.host(f.id); } catch (e) {
      if (outgoing === mine) finish(e.message || 'Could not set up a match.');
      return;
    }
    if (outgoing !== mine) return;
    if (!send(f.id, { t: 'invite', id: mine.id, game: game.id, title: game.title, code })) {
      finish(`${nameOf(f)} is no longer online.`);
      return;
    }
    mine.timer = setTimeout(() => { send(f.id, { t: 'cancel', id: mine.id }); finish(`${nameOf(f)} did not answer.`); }, timing.answer);
  }

  /** The request is over without a match. */
  function finish(text) {
    clearTimeout(outgoing?.timer);
    outgoing = null;
    notice = text;
    game?.cancel();
    render();
  }

  function answered(f, msg) {
    if (!outgoing || outgoing.to !== f.id || outgoing.id !== msg.id) return;
    if (!msg.ok) {
      finish(msg.busy ? `${nameOf(f)} is in a match.` : `${nameOf(f)} said no.`);
      return;
    }
    clearTimeout(outgoing.timer);
    outgoing = null;
    notice = '';
    dialog.close();
    render();
  }

  function invited(f, msg) {
    if (!/^[a-z0-9_-]+$/.test(msg.game) || !/^[A-Z0-9]{5}$/.test(msg.code)) return;
    if (incoming || outgoing || game?.busy(f.id)) {
      send(f.id, { t: 'answer', id: msg.id, ok: false, busy: true });
      return;
    }
    incoming = { from: f.id, id: msg.id, game: msg.game, code: msg.code };
    ask.querySelector('h2').textContent = `${nameOf(f)} wants to play`;
    ask.querySelector('p').textContent = clean(msg.title) || msg.game;
    ask.showModal();
  }

  function closeAsk() {
    incoming = null;
    if (ask.open) ask.close();
  }

  function answer(ok) {
    const request = incoming;
    if (!request) return;
    closeAsk();
    send(request.from, { t: 'answer', id: request.id, ok });
    if (!ok) return;
    dialog.close();
    if (game?.id === request.game) game.join(request.code, request.from);
    // The match is on another page: go there, giving the answer time to leave.
    else setTimeout(() => { location.href = new URL(`games/${request.game}/index.html?join=${request.code}&with=${request.from}`, root).href; }, 400);
  }

  /** A friend went offline: whatever was pending with them is off. */
  function gone(id) {
    if (incoming?.from === id) closeAsk();
    if (outgoing?.to === id && outgoing.timer) finish('Your friend went offline.');
  }

  // --- Dialog ---------------------------------------------------------------

  const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.4c2.1.8 3.5 2.8 3.5 5.6"/></svg>';

  const svg = (path) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const COPY_ICON = svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>');
  const COPIED_ICON = svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>');

  const el = (tag, className, html = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.innerHTML = html; // fixed markup only; names go in through textContent
    return node;
  };

  const style = el('link');
  style.rel = 'stylesheet';
  style.href = new URL('shared/friends.css', root).href;
  document.head.appendChild(style);

  const openBtn = el('button', 'friends-open', `${ICON}<span class="friends-label">Friends</span><span class="friends-count" hidden></span>`);
  openBtn.type = 'button';
  const themeBtn = document.querySelector('[data-theme-toggle]');
  themeBtn?.parentNode.insertBefore(openBtn, themeBtn);

  const dialog = el('dialog', 'friends-dialog', `
    <button type="button" class="close" aria-label="Close">✕</button>
    <h2>Friends</h2>
    <p class="invited" hidden></p>
    <form class="nick-form">
      <label for="friends-nick">Your nickname</label>
      <div class="row">
        <input id="friends-nick" maxlength="${NICK_LENGTH}" autocomplete="off" placeholder="Nickname">
        <button type="submit" class="primary">Save</button>
      </div>
    </form>
    <div class="mine">
      <p class="notice" role="status" aria-live="polite" hidden></p>
      <button type="button" class="cancel" hidden>Cancel request</button>
      <ul class="requests"></ul>
      <ul class="list"></ul>
      <p class="empty">No friends yet. Send your invite link, or type a friend's code.</p>
      <form class="add-form">
        <label for="friends-code">Add a friend</label>
        <div class="row">
          <input id="friends-code" class="code-field" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="Friend code">
          <button type="submit" class="primary">Add</button>
        </div>
      </form>
      <div class="my-code">
        <span>Your code <b></b></span>
        <button type="button" class="share">Share invite link</button>
      </div>
    </div>
    <div class="game-panel" hidden></div>
    <details class="log">
      <summary>Connection log</summary>
      <div class="box">
        <textarea readonly rows="10" aria-label="Connection log"></textarea>
        <button type="button" class="copy" aria-label="Copy log" title="Copy log">${COPY_ICON}</button>
      </div>
    </details>`);

  const ask = el('dialog', 'friends-dialog friends-ask', `
    <h2></h2>
    <p></p>
    <div class="row">
      <button type="button" class="reject">Reject</button>
      <button type="button" class="primary accept">Accept</button>
    </div>`);

  document.body.append(dialog, ask);
  // Typing here is not for the game underneath (Enter would press Go).
  for (const d of [dialog, ask]) d.addEventListener('keydown', (e) => e.stopPropagation());

  const $ = (sel) => dialog.querySelector(sel);
  const nickInput = $('#friends-nick');
  const codeInput = $('#friends-code');

  function row(f, status, state, buttons) {
    const li = el('li', state, '<span class="dot" aria-hidden="true"></span><span class="who"><b></b><small></small></span>');
    li.querySelector('b').textContent = nameOf(f);
    li.querySelector('small').textContent = status;
    for (const [text, className, label, action] of buttons) {
      const b = el('button', className);
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.dataset.key = `${className}:${f.id}`;
      b.addEventListener('click', action);
      li.appendChild(b);
    }
    return li;
  }

  let removing = null; // friend whose ✕ was tapped once
  let drawn = '';
  let title = 'Friends';

  // --- The game's own panel -------------------------------------------------

  const slot = $('.game-panel');

  /**
   * Puts a game's panel in the dialog, below the friends, and renames the menu.
   * The dialog moves inside `within`, to take on the game's colours.
   */
  function mount(panel, { within, heading }) {
    title = heading;
    $('h2').textContent = heading;
    slot.appendChild(panel);
    slot.hidden = false;
    within.appendChild(dialog);
    render();
  }

  /**
   * While a match is being set up or played, the game's panel goes to the top.
   * `hidden` takes it away when there is nothing to say.
   */
  function arrange({ active, hidden, link }) {
    const before = $(active ? '.nick-form' : '.log');
    if (slot.nextElementSibling !== before) dialog.insertBefore(slot, before);
    slot.hidden = hidden;
    openBtn.classList.toggle('live', link === 'live');
    openBtn.classList.toggle('lost', link === 'lost');
    matchLink = link;
    render();
  }
  let matchLink = '';

  function render() {
    const online = friends.filter((f) => isOnline(f.id));
    // Noted here, as every change passes through: a friend can come and go between beats.
    for (const { id } of friends) {
      if (isOnline(id) === wasOnline.has(id)) continue;
      if (isOnline(id)) wasOnline.add(id); else wasOnline.delete(id);
      log(`${called(id)}: ${isOnline(id) ? 'Online' : 'Offline'}`);
    }
    const count = openBtn.querySelector('.friends-count');
    count.hidden = !online.length && !requests.length;
    count.textContent = requests.length || online.length;
    count.classList.toggle('new', !!requests.length);
    const about = requests.length ? 'new friend request'
      : matchLink === 'live' ? 'in a match'
        : matchLink === 'lost' ? 'reconnecting'
          : online.length ? `${online.length} online` : '';
    const label = about ? `${title}: ${about}` : title;
    openBtn.title = label;
    openBtn.setAttribute('aria-label', label);
    openBtn.querySelector('.friends-label').textContent = profile?.nick || 'Friends';

    // Without a nickname the requests are out of sight: say that one is waiting.
    const asking = profile ? null : requests.at(-1);
    $('.invited').textContent = asking ? `${nameOf(asking)} wants to be your friend. Save a nickname, then tap Add.` : '';
    $('.invited').hidden = !asking;
    $('.mine').hidden = !profile;
    if (!profile) return;
    $('.my-code b').textContent = profile.id;
    const status = outgoing ? `Asking ${nameOf(friend(outgoing.to) || { id: outgoing.to })} to play…`
      : listed === 'taken' || !owner ? 'Friends are open in another tab.' : notice;
    $('.notice').textContent = status;
    $('.notice').hidden = !status;
    $('.cancel').hidden = !outgoing;

    const busy = !!game?.busy();
    const rows = friends.map((f) => {
      const s = seen.get(f.id);
      const on = isOnline(f.id);
      return {
        f, on,
        status: on ? (s.playing ? `Online · ${s.playing}` : 'Online') : s?.waiting ? 'Has not added you yet'
          : s?.stranger ? 'Not recognised. If it is them, you both remove and add each other.'
            : unreachable.has(f.id) ? 'Cannot connect from this network. Try another Wi-Fi.' : 'Offline',
        play: on && !!game && !busy && !outgoing,
      };
    }).sort((a, b) => b.on - a.on || nameOf(a.f).localeCompare(nameOf(b.f)));

    // Rebuilding the lists on every beat would swallow taps and lose the focus.
    const now = JSON.stringify([requests, rows, removing]);
    if (now === drawn) return;
    drawn = now;
    const focused = document.activeElement?.dataset?.key;
    $('.requests').replaceChildren(...requests.map((r) => row(r, 'Wants to be your friend', 'request', [
      ['Add', 'primary add', `Add ${nameOf(r)}`, () => addFriend(r.id)],
      ['Ignore', 'ignore', `Ignore ${nameOf(r)}`, () => forget(r.id)],
    ])));
    $('.list').replaceChildren(...rows.map(({ f, on, status: text, play }) => {
      const buttons = [];
      if (play) buttons.push(['Play', 'primary play', `Ask ${nameOf(f)} to play`, () => invite(f)]);
      buttons.push([removing === f.id ? 'Remove?' : '✕', 'remove', `Remove ${nameOf(f)}`, () => {
        if (removing === f.id) { removing = null; forget(f.id); } else { removing = f.id; render(); }
      }]);
      return row(f, text, on ? 'online' : 'offline', buttons);
    }));
    $('.empty').hidden = !!(friends.length || requests.length);
    if (focused) dialog.querySelector(`[data-key="${focused}"]`)?.focus();
  }

  function open() {
    removing = null;
    notice = outgoing ? notice : '';
    if (!dialog.open) $('.log').open = false; // folded each time the menu opens
    if (!dialog.open) nickInput.value = profile?.nick || '';
    render();
    if (!dialog.open) dialog.showModal();
  }

  openBtn.addEventListener('click', open);
  $('.close').addEventListener('click', () => dialog.close());
  $('.nick-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (setNick(nickInput.value)) { nickInput.value = profile.nick; nickInput.blur(); }
  });
  $('.add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = codeInput.value.trim().toUpperCase();
    if (addFriend(id)) { codeInput.value = ''; notice = ''; }
    else notice = id === profile.id ? 'That is your own code.' : 'A friend code has 8 characters.';
    render();
  });
  codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase(); });
  $('.cancel').addEventListener('click', () => {
    send(outgoing.to, { t: 'cancel', id: outgoing.id });
    finish('');
  });
  $('.share').addEventListener('click', async (e) => {
    const url = new URL('index.html', root);
    url.searchParams.set('friend', profile.id);
    url.searchParams.set('name', profile.nick);
    const button = e.currentTarget;
    if (navigator.share) {
      try { await navigator.share({ title: 'Joguinhos', text: `Add me on Joguinhos! My code is ${profile.id}`, url: url.href }); } catch (err) { /* cancelled */ }
      return;
    }
    try { await navigator.clipboard.writeText(url.href); button.textContent = 'Link copied ✓'; }
    catch (err) { button.textContent = url.href; }
    setTimeout(() => { button.textContent = 'Share invite link'; }, 2500);
  });
  ask.querySelector('.accept').addEventListener('click', () => answer(true));
  ask.querySelector('.reject').addEventListener('click', () => answer(false));
  ask.addEventListener('cancel', (e) => { e.preventDefault(); answer(false); }); // Esc or the back button

  $('.log').addEventListener('toggle', () => {
    if (!$('.log').open) return;
    const box = $('.log textarea');
    box.value = logText() || 'Nothing yet.';
    box.scrollTop = box.scrollHeight;
    $('.log').scrollIntoView({ block: 'nearest' }); // Copy and the log in view
  });
  $('.log .copy').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    const box = $('.log textarea');
    box.value = logText();
    // A tick says it worked; if it did not, the text is selected to copy by hand.
    try { await navigator.clipboard.writeText(box.value); } catch (err) { box.select(); return; }
    button.innerHTML = COPIED_ICON;
    button.setAttribute('aria-label', 'Copied');
    setTimeout(() => { button.innerHTML = COPY_ICON; button.setAttribute('aria-label', 'Copy log'); }, 2500);
  });

  document.addEventListener('visibilitychange', () => log(document.hidden ? 'page hidden' : 'page on screen'));
  window.addEventListener('online', () => log('phone is back on a network'));
  window.addEventListener('offline', () => log('phone lost its network'));
  window.addEventListener('error', (e) => log(`error: ${e.message}`, true));

  // Changed in another tab.
  window.addEventListener('storage', (e) => {
    if (Object.values(KEY).includes(e.key)) { read(); beat(); render(); }
  });
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    for (const id of links.keys()) send(id, { t: 'bye' }, true);
    peer?.destroy();
  });
  // Back from another app: don't count the time away as silence, and check at once.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    use();
    for (const set of links.values()) for (const link of set) link.heard = Date.now();
    dialled.clear();
    beat();
  });

  window.addEventListener('focus', use);
  document.addEventListener('pointerdown', use, true);

  window.Friends = {
    setGame, timing, mount, arrange, open, log,
    loadPeer, newPeer, randomCode, // for a game's own connection
    close: () => dialog.close(),
    get isOpen() { return dialog.open; },
    get nick() { return profile?.nick || ''; },
  };

  // Opened from a friend's invite link: offer to add them.
  const params = new URLSearchParams(location.search);
  const from = String(params.get('friend') || '').toUpperCase();
  if (CODE.test(from)) {
    ignored = ignored.filter((x) => x !== from);
    addRequest(from, params.get('name'));
    history.replaceState(null, '', location.pathname);
    open();
  }

  log(`opened ${location.pathname.includes('/games/') ? 'a game' : 'the games page'}${profile ? ` as ${profile.nick}` : ''}; version ${VERSION}; relay ${ICE.iceServers.length > 1 ? 'set up' : 'not set up'}`);
  render();
  use();
  beat();
  setInterval(beat, timing.beat);
})();
