// Plays full AI-vs-AI matches and checks rules invariants and rally quality.
import assert from 'node:assert';
import { Game, SKILL } from '../js/game.js';
let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const skill of Object.keys(SKILL)) {
  const why = {}, rallies = [], wins = [0, 0]; let pts = 0, faults = 0, sec = 0;
  for (let m = 0; m < 20; m++) {
    const g = new Game({ skill, points: 21 }, rng); g.auto = true; g.newMatch();
    let touches = 0;
    g.on((t, d) => {
      if (t === 'touch' && !d.serve) { touches = d.n; assert(!d.n || d.n <= 3); }
      if (t === 'fault') faults++;
      if (t === 'point') { pts++; const k = d.why.split(':')[0]; why[k] = (why[k] || 0) + 1; rallies.push(g.rally); }
    });
    let i = 0; for (; g.state !== 'over' && i < 2e5; i++) { g.update(1 / 72); assert(Number.isFinite(g.ball.p.x)); }
    if (g.state !== 'over') { const { listeners, track, ...o } = g; console.dir(o, { depth: 2 }); } assert(g.state === 'over', 'match finished'); sec += i / 72;
    const [a, b] = g.score; assert(Math.max(a, b) >= 21 && Math.abs(a - b) >= 2); wins[g.winner]++;
  }
  rallies.sort((a, b) => a - b);
  console.log(skill.padEnd(7), 'wins', wins, 'pts', pts, 'faults', faults, 'net hits/rally mean', (rallies.reduce((a, b) => a + b) / rallies.length).toFixed(2), 'median', rallies[rallies.length >> 1], 'max', rallies.at(-1), 's/pt', (sec / pts).toFixed(1), JSON.stringify(why));
}
