(function () {
  // The default bot, "positional": a big house with the ball, a small house without it.
  // Its rules are described in RULES.md.
  const F = window.Football;
  const { keep, pressAndMark, spreadOut, onBall, kickOff, shoot, passForward, passUnderPressure, passAnywhere, clear, carry } = F.botRules;

  F.bots.add('positional', {
    settings: { ...window.FootballConfig.cpu },     // the values are in ../config.js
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
