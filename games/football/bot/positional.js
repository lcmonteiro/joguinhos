(function () {
  // The default bot, "positional": a big house with the ball, a small house without it.
  // Its rules are described in RULES.md.
  const F = window.Football;
  const { keep, pressAndMark, spreadOut, onBall, kickOff, shoot, passForward, passUnderPressure, passAnywhere, clear, carry } = F.botRules;

  F.bots.add('positional', {
    settings: {
      shootFrom: 330,            // how far from the goal line it shoots
      wing: 65,                  // how far in from the side line a wide player stands
      free: 55,                  // a team-mate with no opponent this close is free
      pressed: 90,               // an opponent this close to the ball is pressing
      zone: 190,                 // how far from the middle of his zone a defender goes to mark
      mark: 34,                  // how close he stands to the opponent he marks
      behind: 130,               // an opponent this far behind the ball is left alone
      keeperOut: 90,             // the keeper may go for a ball this close
      tired: 0.6,                // with less energy than this, a player off the ball runs less
    },
    // The first that fits the turn is played. The runs come before the ball, so a
    // pass can be played into the space ahead of one.
    scenarios: [
      {
        name: 'defending',
        when: (turn) => !turn.ours,
        rules: [keep, pressAndMark],
      },
      {
        name: 'kick-off',
        when: (turn) => turn.owner === F.match.kicker,
        rules: [keep, spreadOut, onBall(kickOff)],
      },
      {
        name: 'throw-in',
        when: (turn) => turn.owner === F.match.throwIn,
        rules: [keep, spreadOut, onBall(passAnywhere)],
      },
      {
        name: 'keeper has the ball',
        when: (turn) => turn.owner === turn.keeper,
        rules: [spreadOut, onBall(passAnywhere, clear)],
      },
      {
        name: 'attacking',
        when: () => true,
        rules: [keep, spreadOut, onBall(shoot, passForward, passUnderPressure, carry)],
      },
    ],
  });
})();
