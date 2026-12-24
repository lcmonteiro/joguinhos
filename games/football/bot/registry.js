(function () {
  // The computer opponents. Each one is added here under a name, and the game plays
  // the one named in the page's address (?bot=<name>), or the default. RULES.md in
  // this folder says how to add rules, scenarios and bots.
  const F = window.Football;
  const { players } = window.FootballScene.scene;

  const CPU = 'away';            // red, which attacks the left goal
  const DEFAULT = 'positional';
  const bots = new Map();

  /**
   * A bot is { settings, scenarios }: the first scenario whose `when` fits the turn
   * runs its `rules` in order. A bot that works in some other way is just { plan }.
   */
  const add = (name, bot) => bots.set(name, bot);

  /** A copy of a bot with some of its settings or parts changed. */
  function variant(name, { settings, ...parts }) {
    const base = bots.get(name);
    return { ...base, ...parts, settings: { ...base.settings, ...settings } };
  }

  /** What the rules are told about the turn. */
  function look(settings) {
    const mine = players.filter((p) => p.team === CPU);
    const keeper = mine.find((p) => p.keeper);
    const owner = F.holder();
    return {
      settings,
      owner,                     // who has the ball, if anybody
      ours: owner?.team === CPU,
      keeper,
      field: mine.filter((p) => !p.keeper),
      keeperGoes: false,         // the keeper left his line for the ball
    };
  }

  /** Fills in the red team's plans for a turn. */
  function plan() {
    const bot = bots.get(F.bot.name) || bots.get(DEFAULT);
    if (bot.plan) { bot.plan(); return; }
    const turn = look(bot.settings);
    const scenario = bot.scenarios.find((s) => s.when(turn));
    for (const rule of scenario?.rules || []) rule(turn);
    pace(turn);
  }

  /**
   * Tired players take it easy, so that they get their energy back: their run is cut
   * to half of what they can do. Not the one nearest the ball, nor the keeper.
   */
  function pace({ settings, keeper, field }) {
    const { ball } = window.FootballScene.scene;
    const { dist, lerp } = window.Physics;
    const nearest = [...field].sort((a, b) => dist(a, ball) - dist(b, ball))[0];
    for (const p of field) {
      const to = F.match.plans.get(p);
      if (!to || p === keeper || p === nearest || p.energy >= settings.tired) continue;
      // Half, and never so far that he would not get energy back.
      const half = Math.min(settings.tiredRun * F.maxMove(p) * F.stretch(p, to.x, to.y), F.constants.NEUTRAL * F.constants.MAX_MOVE);
      const length = dist(p, to);
      if (length > half) F.setPlayerPlan(p, lerp(p.x, to.x, half / length), lerp(p.y, to.y, half / length));
    }
  }

  F.bots = { add, variant, names: () => [...bots.keys()] };
  F.bot = { plan, team: CPU, name: new URLSearchParams(location.search).get('bot') || DEFAULT };
})();
