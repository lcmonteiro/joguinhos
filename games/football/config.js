// Every value that calibrates the game, in one place, by category. Change a number
// here and reload the page. Distances are in board pixels (the pitch is 732 x 504),
// times in seconds unless said otherwise, speeds in pixels per second.
//
// Looks (colours, line widths) are in themes.css.
window.FootballConfig = {
  // Sizes of the board and of what is on it.
  board: {
    WIDTH: 800,          // length of the drawing, goals included
    HEIGHT: 520,         // width of the drawing
    MARGIN_END: 34,      // from the drawing's edge to the end lines (room for the goals)
    MARGIN_SIDE: 8,      // ...and to the side lines
    GOAL_HALF: 60,       // half the goal mouth
    GOAL_DEPTH: 28,
    BOX: 110,            // depth of the penalty area; keepers stay inside
    BAR: 30,             // a ball higher than this goes over a goal, not into it
    POST_R: 5,           // thickness (radius) of a goalpost; the two stand just outside the mouth
    POST_BOUNCE: 0.75,   // part of its way the ball keeps after hitting a post
    PLAYER_R: 14,
    BALL_R: 7,
  },

  // The match.
  match: {
    CHANGE_ENDS_AT: 2,   // goals one team needs for both teams to change ends
    WIN_AT: 4,           // goals that win the match and end it
  },

  // Time.
  time: {
    TURN_SECONDS: 1.4,   // how long the moves of a turn take to play out
    TICK: 1 / 120,       // simulation step, the same on every screen
    GOAL_PAUSE: 900,     // ms before the restart after a goal
    CHANGE_PAUSE: 2500,  // ...and after the goal that makes the teams change ends, with a sign up
    TURN_ROUND: 900,     // ms the board takes to swing round when they do
    OUT_PAUSE: 700,      // ms before the restart after the ball goes out
    OFFSIDE_PAUSE: 2000, // ...and after an offside, with a sign up
  },

  // The replay after a goal.
  replay: {
    TURNS: 5,            // how many of the last turns are shown again
    SPEED: 1,            // at 1 the replay takes as long as the turns did
    STILL: 40,           // time goes by with the distance covered, as if at least this many
                         // pixels a second: higher is nearer to the pace it was played at
    GLIDE: 0.5,          // seconds, at most, to glide over to where a restart put everybody
    EASE: 0.4,           // seconds it takes to get under way and to stop
  },

  // Running.
  run: {
    MAX_MOVE: 150,       // the furthest a player goes in one turn: straight ahead
    OVAL: 0.35,          // how much further he reaches forwards (runs and kicks): 0 is a circle
    TURN_RATE: 14,       // how fast a player turns (radians per second)
  },

  // Passes and shots.
  kick: {
    MAX_KICK: 300,       // the furthest the ball goes in one turn: straight ahead
    OUT_REACH: 6,        // how far past a line it can be aimed, on top of the ball's radius
  },

  // Energy, from 0 to 1. It shortens how far a player can run (at 0.5 half as far, at
  // 0 not at all) and, less, how far he can send the ball.
  energy: {
    NEUTRAL: 0.5,        // the run that neither tires nor rests, as a part of MAX_MOVE (between 0 and 1)
    TIRE: 0.2,           // energy lost by running MAX_MOVE
    REST: 0.2,           // energy won by standing still
    KICK_EMPTY: 0.6,     // part of MAX_KICK with no energy, a straight line up to all of it (80% at half)
  },

  // Having, dribbling and stealing the ball. "Extra" is on top of the distance at which
  // the ball touches a player (PLAYER_R + BALL_R).
  ball: {
    HOLD_FRONT: 30,      // a player has a ball this close in front of him...
    HOLD_BACK: 22,       // ...or this close behind him
    LOOSE_EXTRA: 7,      // further than this from a dribbler's feet the ball is loose
    TOUCH_EVERY: 55,     // a dribbling player touches the ball about this often (distance)
    TOUCH_REACH: 24,     // how far a touch pushes the ball ahead of his feet
    STEAL_EXTRA: 14,     // an opponent takes a loose ball this close in front of him...
    STEAL_BACK_EXTRA: 1, // ...or this close behind him
    STEAL_WAIT: 0.15,    // after the ball changes feet, before it can again
    RECEIVE: 0.5,        // to bring a ball won on the run round in front of him
    CLOSE: 0.25,         // in the last moments of a turn he gathers the ball to his foot
  },

  // The pull of the ball on players near it.
  pull: {
    PULL_RANGE: 70,      // the ball pulls players this close to it
    PULL_SPEED: 160,     // how fast it pulls a player right next to it
    PULL_MAX: 55,        // how far it can draw a player off his plan in one turn
  },

  // Players pushing each other.
  contact: {
    GAP: 1,              // space kept between two players that meet
    SOFT: 8,             // the pressure starts this far before they touch
    SOFT_RATE: 6,        // how quickly the soft pressure moves them apart
    SIDEWAYS: 0.6,       // how much they slip past rather than shove straight on
    GIVE: 0.75,          // share of the push taken by a player who isn't running
  },

  // The small area in front of each goal.
  area: {
    DEPTH: 40,           // from the end line, as it is drawn
    HALF: 60,            // half its width
    // Players may run across it, but can't plan a run that ends in it (keepers apart).
    MATES: 0,            // outfield players a team may leave in its own one, besides the keeper
    ATTACKERS: 0,        // 0: the other team may go in, to press the keeper; 1: it can't plan in either
  },

  // The ball in the air.
  air: {
    REACH_Z: 14,         // a player can play a ball no higher than this
    KEEPER_Z: 30,        // ...and a keeper stops one this high: anything under the bar
    HARD_BALL: 260,      // closing speed of ball and player that pops it up
    AGAINST: 60,         // ...if the player is coming at it at least this fast
    HARD_CLASH: 170,     // closing speed of two opponents that pops it up
    NEAR_EXTRA: 12,      // how close to the ball both must be for that, on top of touching it
    CARRY: 0.55,         // flight across the pitch for each unit of closing speed
    RISE: 0.4,           // height of the top of the flight, per unit across
    AIR_SPEED: 260,      // how fast it crosses the pitch while in the air
    MIN_AIR: 0.35,       // never quicker than this, so the hop can be seen
    CHIP_WITHIN: 30,     // a pass or shot that has gone no further than this bounces up off an opponent...
    CHIP_SPEED: 0,       // ...if they meet at least this fast (0: however softly it was kicked)
    CHIP_HEIGHT: 26,     // top of a dead-centre bounce: above REACH_Z to clear him, under BAR to go in
    CHIP_BEND: 0.6,      // how much an off-centre hit turns the ball: 0 not at all, 1 a full glance
  },

  // Throw-ins, goal kicks and kick-offs.
  restart: {
    BACK_OFF: 60,        // how far opponents stand from a restart
    THROW_AHEAD: 100,    // a throw-in with no target goes this far straight in
    MIN_PASS: 40,        // a kick-off has to send the ball at least this far
  },

  // Touch areas for fingers, on top of the player's or the ball's radius.
  touch: {
    PLAYER_EXTRA: 10,
    BALL_EXTRA: 11,
  },

  // The computer ("positional" bot, see bot/RULES.md).
  cpu: {
    shootFrom: 330,      // how far from the goal line it shoots
    wing: 65,            // how far in from the side line a wide player stands
    free: 55,            // a team-mate with no opponent this close is free
    pressed: 90,         // an opponent this close to the ball is pressing
    zone: 190,           // how far from the middle of his zone a defender goes to mark
    mark: 34,            // how close he stands to the opponent he marks
    behind: 130,         // an opponent this far behind the ball is left alone
    keeperOut: 90,       // the keeper may go for a ball this close
    tired: 0.6,          // with less energy than this, a player off the ball runs less...
    tiredRun: 0.5,       // ...this part of what he can do
    clearExtra: 8,       // how much further than PULL_RANGE those not pressing stay from the ball
  },
};
