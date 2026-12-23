// Registry of games shown on the launcher page.
// To add a game: copy games/_template to games/<id>/ and add an entry here.
window.GAMES = [
  {
    id: 'football',
    title: 'Football',
    emoji: '⚽',
    description: 'Plan where your players and the ball go, press Go, and score against the computer.',
    // Picture on the launcher card (optional, the emoji is shown without it).
    art:
      '<svg viewBox="0 0 208 176" preserveAspectRatio="xMidYMid meet">' +
      '<g fill="none" stroke="var(--chalk)" stroke-width="1.5">' +
      '<rect x="44" y="16" width="120" height="144" rx="2"/><path d="M44 88H164"/>' +
      '<circle cx="104" cy="88" r="19"/>' +
      '<path d="M74 16V40H134V16M74 160V136H134V160M90 16V8H118V16M90 160V168H118V160"/></g>' +
      '<path d="M104 88Q132 112 112 154" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/>' +
      '<circle cx="72" cy="58" r="5.5" fill="#4d7cf0"/>' +
      '<circle cx="136" cy="58" r="5.5" fill="#4d7cf0"/>' +
      '<circle cx="104" cy="72" r="5.5" fill="#4d7cf0"/>' +
      '<circle cx="78" cy="118" r="5.5" fill="#e0604c"/>' +
      '<circle cx="134" cy="120" r="5.5" fill="#e0604c"/>' +
      '<circle cx="104" cy="146" r="5.5" fill="#e0604c"/>' +
      '<circle cx="104" cy="88" r="3.5" fill="#fff" stroke="#14141f" stroke-width="1.5"/></svg>',
  },
];
