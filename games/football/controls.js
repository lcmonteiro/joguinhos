(function () {
  // The scoreboard and the Go button under the pitch. Shows what rules.js holds;
  // pressing Go is handed to play.js.
  const F = window.Football;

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
    bar.querySelector('.turn').textContent = `Turn ${turn}`;
    bar.querySelector(`.team.${me} .name`).textContent = 'You';
    bar.querySelector(`.team.${F.other(me)} .name`).textContent = !online ? 'CPU'
      : friendReady ? 'Ready ✓' : friendName || 'Friend';
    const planning = phase === 'plan';
    // Kicking off: Go waits for the pass.
    const passFirst = planning && !locked && F.needsPass();
    const status = bar.querySelector('.net-status');
    status.hidden = !online;
    status.textContent = !online ? ''
      : offline ? 'Connection lost. Reconnecting…'
      : phase === 'run' ? 'Playing the turn…'
      : phase === 'goal' ? 'Goal!'
      : phase === 'out' ? 'Out!'
      : locked ? 'Waiting for your friend…'
      : friendReady ? 'Your friend is ready. Press Go!'
      : passFirst ? 'Pass the ball to kick off'
      : 'Plan your moves, then press Go';

    goButton.disabled = !planning || locked || passFirst;
    goButton.classList.toggle('ready', planning && !locked && !passFirst && moves > 0);
    goButton.classList.toggle('goal', phase === 'goal');
    goButton.classList.toggle('running', phase === 'run' || phase === 'out');
    goButton.classList.toggle('waiting', (planning && locked) || passFirst);
    const label = phase === 'run' ? 'Playing' : phase === 'goal' ? 'Goal!' : phase === 'out' ? 'Out!' : offline ? 'Rejoining…' : locked ? 'Waiting…' : passFirst ? 'Pass first' : 'Go';
    goButton.querySelector('.label').textContent = label;
    const badge = goButton.querySelector('.badge');
    badge.hidden = !goButton.classList.contains('ready');
    badge.textContent = moves;
    goButton.setAttribute('aria-label', passFirst ? 'Pass the ball to kick off' : planning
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
