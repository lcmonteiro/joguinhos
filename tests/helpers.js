// Two or more "phones" in one headless browser, talking over real WebRTC.
//
// The site is served from this folder, and PeerJS's public broker is replaced by
// one running here, so the tests need no network and share no codes with anybody.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { PeerServer } = require('peer');

const ROOT = path.join(__dirname, '..');
const HOST = '127.0.0.1';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const WAIT = 40000; // ms: connections are retried every few seconds, so be patient

/** Starts the site, the broker and the browser. */
async function start() {
  // It leaves timers running after close(), hence --test-force-exit in package.json.
  const broker = await new Promise((resolve) => {
    PeerServer({ port: 0, host: HOST, path: '/' }, resolve);
  });
  // Points every Peer the site creates at the local broker.
  const patch = `;(() => { const Real = window.Peer; window.Peer = class extends Real {
    constructor(id) { super(id, { host: '${HOST}', port: ${broker.address().port}, path: '/', secure: false, config: { iceServers: [] } }); }
  }; })();`;

  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]).replace(/\/$/, '/index.html');
    const file = path.join(ROOT, url);
    fs.readFile(file, (error, data) => {
      if (error) { response.writeHead(404); response.end(); return; }
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
      response.end(file.endsWith('peerjs.min.js') ? data + patch : data);
    });
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  const origin = `http://localhost:${server.address().port}`;
  const HOME = `${origin}/index.html`;
  const GAME = `${origin}/games/football/index.html`;

  // Without this, Chromium hides local addresses and two pages cannot connect.
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  let contexts = [];
  let errors = [];

  return {
    HOME, GAME,

    /** A new phone: its own storage, opened at `url`. */
    async phone(url = HOME) {
      const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
      context.setDefaultTimeout(WAIT);
      contexts.push(context);
      // Keeps hold of the WebRTC connections, so a test can cut them.
      await context.addInitScript(() => {
        window.connections = [];
        window.RTCPeerConnection = class extends window.RTCPeerConnection {
          constructor(...args) { super(...args); window.connections.push(this); }
        };
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(url);
      return page;
    },

    /** Closes the phones of one test, and returns the errors their pages threw. */
    async reset() {
      await Promise.all(contexts.map((c) => c.close()));
      const thrown = errors;
      contexts = [];
      errors = [];
      return thrown;
    },

    async stop() {
      await browser.close();
      server.closeAllConnections();
      broker.closeAllConnections();
      await Promise.all([server, broker].map((s) => new Promise((resolve) => s.close(resolve))));
    },
  };
}

// --- Things a player does ----------------------------------------------------

const FRIENDS = '.friends-dialog:not(.friends-ask)';
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(`joguinhos:${k}`)), key);

async function closeDialogs(page) {
  await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
}

async function openFriends(page) {
  await closeDialogs(page);
  await page.click('.friends-open');
}

/** Picks a nickname and returns the friend code. */
async function setNick(page, nick) {
  await openFriends(page);
  await page.fill('#friends-nick', nick);
  await page.press('#friends-nick', 'Enter');
  const id = await page.textContent(`${FRIENDS} .my-code b`);
  await closeDialogs(page);
  return id;
}

async function typeFriendCode(page, id) {
  await openFriends(page);
  await page.fill('#friends-code', id);
  await page.press('#friends-code', 'Enter');
}

/** Both type each other's code, and wait until both show as online. */
async function befriend(a, idA, b, idB) {
  await typeFriendCode(a, idB);
  await typeFriendCode(b, idA);
  await a.waitForSelector(`${FRIENDS} li.online`);
  await b.waitForSelector(`${FRIENDS} li.online`);
}

const online = (page, state) => page.waitForFunction((s) => window.FootballOnline?.state === s, state);

/** The host shares a code and the guest joins with it. Both end up in the match. */
async function matchByCode(host, guest, game) {
  await closeDialogs(host);
  await host.click('.online-open');
  await host.click('.online-dialog .host');
  await host.waitForFunction(() => document.querySelector('.online-dialog .code').textContent.length === 5);
  const code = await host.textContent('.online-dialog .code');
  await guest.goto(`${game}?join=${code}`);
  await online(guest, 'connected');
  await online(host, 'connected');
}

module.exports = { start, FRIENDS, stored, closeDialogs, openFriends, setNick, typeFriendCode, befriend, online, matchByCode };
