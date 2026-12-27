(function () {
  // The scoreboard and the Go button under the pitch. Shows what rules.js holds;
  // pressing Go is handed to play.js.
  const F = window.Football;

  const S = window.FootballScene;
  const container = document.getElementById('game');
  const bar = document.createElement('div');
  bar.className = 'board-controls';
  bar.innerHTML = `
    <div class="scoreboard" role="status" aria-live="polite">
      <span class="team home" title="Blue team">
        <span class="who"><span class="name">You</span><i class="has-ball-dot" title="Has the ball" aria-hidden="true"></i></span>
        <b class="n">0</b>
      </span>
      <span class="turn">Turn 1</span>
      <span class="team away" title="Red team">
        <b class="n">0</b>
        <span class="who"><i class="has-ball-dot" title="Has the ball" aria-hidden="true"></i><span class="name">CPU</span></span>
      </span>
    </div>
    <p class="net-status" role="status" aria-live="polite" hidden></p>
    <button type="button" class="go">
      <span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg></span>
      <span class="label">Go</span>
      <span class="badge" hidden>0</span>
    </button>`;
  container.appendChild(bar);
  // A big sign over the middle of the pitch: the teams change ends, or somebody won.
  const sign = document.createElement('div');
  sign.className = 'board-sign';
  sign.setAttribute('role', 'status');
  sign.hidden = true;
  sign.innerHTML = `
    <span class="confetti" aria-hidden="true">${'<i></i>'.repeat(18)}</span>
    <span class="icon" aria-hidden="true"></span>
    <strong></strong>
    <b class="score"></b>
    <span class="detail"></span>`;
  // Each piece of confetti falls from its own place, at its own moment.
  sign.querySelectorAll('.confetti i').forEach((piece, i) => {
    piece.style.left = `${(i * 37) % 97}%`;
    piece.style.animationDelay = `${0.4 + ((i * 7) % 18) / 10}s`;
  });
  const SWAP = '<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 3v5h-5M20 15a8 8 0 0 1-14 3l-2-2M4 21v-5h5"/></svg>';
  container.appendChild(sign);
  const placeSign = () => { sign.style.top = `${S.canvas.offsetTop + S.canvas.offsetHeight / 2}px`; };
  window.addEventListener('resize', placeSign);

  /** Puts up the sign ({ kind, title, score, detail, party }), or takes it down (null). */
  function showSign(what) {
    sign.hidden = !what;
    if (!what) return;
    // Only on a new sign, so that the icon's movement is not started again.
    if (sign.dataset.kind !== what.kind) sign.querySelector('.icon').innerHTML = what.kind === 'change' ? SWAP : '🏆';
    sign.dataset.kind = what.kind;
    sign.classList.toggle('party', Boolean(what.party));
    sign.querySelector('.score').textContent = what.score || '';
    sign.querySelector('strong').textContent = what.title;
    sign.querySelector('.detail').textContent = what.detail;
    placeSign();
  }
  const goButton = bar.querySelector('.go');
  goButton.addEventListener('click', () => F.flow.go());
  // Enter also plays the turn (unless a button has the focus and Enter would press that).
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.repeat && document.activeElement?.tagName !== 'BUTTON') F.flow.go();
  });

  /** Shows the score, who has the ball, the turn and what the Go button can do now. */
  function update() {
    const { plans, ballPlan, phase, turn, score, online, locked, offline, me, friendName } = F.match;
    const friendReady = F.sync.friendReady();
    const moves = plans.size + (ballPlan ? 1 : 0);
    const owner = F.holder()?.team;
    for (const team of [me, F.other(me)]) {
      const side = bar.querySelector(`.team.${team}`);
      side.querySelector('.n').textContent = score[team];
      side.classList.toggle('has-ball', owner === team);
    }
    const over = phase === 'over';
    const replay = F.replay.stage;                       // see replay.js
    const watching = replay === 'playing' || replay === 'holding';
    const result = !over ? '' : F.winner() === me ? 'You win!' : online ? 'You lose' : 'CPU wins';
    bar.querySelector('.turn').textContent = watching ? 'Replay' : over ? result : `Turn ${turn}`;
    bar.querySelector(`.team.${me} .name`).textContent = 'You';
    bar.querySelector(`.team.${F.other(me)} .name`).textContent = !online ? 'CPU'
      : friendReady ? 'Ready ✓' : friendName || 'Friend';
    const status = bar.querySelector('.net-status');
    status.hidden = !online;
    status.textContent = !online ? ''
      : offline ? 'Connection lost. Reconnecting…'
      : phase === 'run' ? 'Playing the turn…'
      : phase === 'goal' ? 'Goal!'
      : over ? 'Full time'
      : phase === 'out' ? 'Out!'
      : locked ? 'Waiting for your friend…'
      : friendReady ? 'Your friend is ready. Press Go!'
      : 'Plan your moves, then press Go';

    const planning = phase === 'plan';
    const needsPass = planning && !locked && F.passMissing();
    goButton.disabled = replay ? !watching : over ? locked : !planning || locked || needsPass;
    goButton.classList.toggle('ready', !replay && planning && !locked && !needsPass && moves > 0);
    goButton.classList.toggle('goal', !watching && phase === 'goal');
    goButton.classList.toggle('running', phase === 'run' || phase === 'out');
    goButton.classList.toggle('waiting', !replay && planning && (locked || needsPass));
    goButton.classList.toggle('replay', watching);
    // The board is only turned at the kick-off, so until then the change is still to come.
    const changing = phase === 'goal' && F.endsChanged() && !S.isTurned();
    const winner = over ? F.winner() : null;
    // Signs wait until the replay has been watched.
    showSign(replay ? null : winner ? {
      kind: winner,
      party: winner === me,      // confetti for your own win only
      title: winner === me ? 'You win!' : online ? `${friendName || 'Your friend'} wins` : 'CPU wins',
      score: `${score[winner]} – ${score[F.other(winner)]}`,
      detail: `${winner === 'home' ? 'Blue' : 'Red'} team`,
    } : changing ? { kind: 'change', title: 'Change ends!', detail: 'The teams swap sides' } : null);
    const label = watching ? (replay === 'playing' ? 'Skip' : 'Continue')
      : replay ? 'Goal!'
      : over ? (offline ? 'Rejoining…' : 'Play again')
      : phase === 'run' ? 'Playing' : phase === 'goal' ? (changing ? 'Change ends!' : 'Goal!') : phase === 'out' ? 'Out!' : offline ? 'Rejoining…' : locked ? 'Waiting…' : needsPass ? 'Pass first' : 'Go';
    goButton.querySelector('.label').textContent = label;
    const badge = goButton.querySelector('.badge');
    badge.hidden = !goButton.classList.contains('ready');
    badge.textContent = moves;
    goButton.setAttribute('aria-label', !replay && planning && !needsPass
      ? (moves ? `Play ${moves} planned move${moves === 1 ? '' : 's'}` : 'Play the turn with no planned moves')
      : label);
    if (phase !== 'run') goButton.style.setProperty('--progress', 0);
  }

  /** How much of the turn has played, from 0 to 1. */
  const progress = (part) => goButton.style.setProperty('--progress', part.toFixed(3));

  /** Highlights the score of the team that just scored (null for none). */
  function showScorer(team) {
    for (const t of ['home', 'away']) bar.querySelector(`.team.${t}`).classList.toggle('scored', t === team);
  }

  const setOnline = (on) => bar.classList.toggle('online', on);

  F.controls = { update, progress, showScorer, setOnline };
})();
