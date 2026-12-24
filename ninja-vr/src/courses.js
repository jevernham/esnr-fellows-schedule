// Course definitions and assembly: decks, obstacles in between, pool, buzzer.
import * as THREE from 'three';
import { V } from './util.js';
import { Kit, Prop, mat, tube, lathe } from './kit.js';
import { Hold, Platform } from './holds.js';
import { OB, COL, spot } from './obstacles.js';
export const COURSES = [
  { id: 'gym', name: 'Training Gym', sub: 'Learn the moves', venue: 'gym', y: 1.5, par: [95, 60, 42], list: [['steps', { n: 3 }], ['bars', { n: 2, gap: 1.8 }], ['rings', { n: 4 }], ['salmon', { n: 4 }], ['wall', { H: 3.4 }]] },
  { id: 'beach1', name: 'Pacific Qualifier', sub: 'Six obstacles at sunset', venue: 'beach', y: 2.3, par: [140, 90, 65], list: [['steps'], ['dipper'], ['bars', { n: 3 }], ['tictoc'], ['cannon', { n: 5 }], ['wall']] },
  { id: 'city1', name: 'Downtown Qualifier', sub: 'Six obstacles, city lights', venue: 'city', y: 2.3, par: [150, 95, 70], list: [['steps', { gap: 1.6 }], ['rope'], ['pegs'], ['spider'], ['rings', { n: 6 }], ['wall']] },
  { id: 'city2', name: 'Downtown Finals', sub: 'Ten obstacles. The wall is only halfway.', venue: 'city', y: 2.3, par: [260, 175, 130], list: [['steps', { gap: 1.6 }], ['rope'], ['devil'], ['wingnuts'], ['tictoc'], ['wall'], ['salmon'], ['bridge'], ['cliff'], ['climb', { H: 7 }]] },
  { id: 'stage1', name: 'Finals Stage 1', sub: 'Speed. Beat the clock.', venue: 'vegas', y: 2.4, limit: 150, par: [150, 110, 80], list: [['steps', { n: 6, gap: 1.6 }], ['dipper'], ['tictoc', { n: 3, amp: .36 }], ['spider', { L: 5.4 }], ['wall'], ['bars', { n: 3, gap: 2.3 }], ['net']] },
  { id: 'stage2', name: 'Finals Stage 2', sub: 'Power against the clock.', venue: 'vegas', y: 2.4, limit: 210, par: [210, 150, 110], list: [['rope', { n: 2 }], ['salmon', { n: 9 }], ['bridge'], ['wingnuts', { n: 4, gap: 2.25 }], ['flybar', { n: 4 }], ['net', { H: 3.6 }]] },
  { id: 'stage3', name: 'Finals Stage 3', sub: 'No clock. All grip. Almost nobody finishes.', venue: 'vegas', y: 2.6, par: [260, 190, 140], list: [['pegs', { n: 12 }], ['cannon', { n: 7, gap: 1.05 }], ['cliff', { ultimate: true }], ['devil', { n: 6 }], ['bars', { n: 5, gap: 2.35 }], ['flybar', { n: 5, gap: 1.4 }]] },
  { id: 'stage4', name: 'Finals Stage 4', sub: '75 feet of rope. 30 seconds.', venue: 'vegas', y: 1.2, limit: 30, par: [30, 26, 22], list: [['climb', { H: 22.9 }]] },
];
const ACC = { gym: [COL.cyan, COL.orange], beach: [COL.orange, COL.cyan, COL.magenta], city: [COL.cyan, COL.magenta, COL.purple], vegas: [COL.red, 0x1c6bff] };
export const DECK = 2.9;
function deck(c, y, z, len, { hw = 1.75, edge = true, accent, final = false } = {}) { // z = front edge (toward player), extends -len
  const k = c.kit, cz = z - len / 2; k.push(mat(0, y, cz)); k.box('rubber', hw * 2, .07, len, mat(0, -.035, 0), 0xffffff, .012, .34); k.box('paint', hw * 2 + .06, .16, len + .06, mat(0, -.15, 0), final ? COL.red : 0x1c2a4a, .02, .5);
  for (const s of [-1, 1]) { k.strip(V(-hw, -.1, s * (len / 2 + .045)), V(hw, -.1, s * (len / 2 + .045)), accent, { light: 1.1 }); k.strip(V(s * (hw + .045), -.1, -len / 2), V(s * (hw + .045), -.1, len / 2), accent, { light: .9 }); k.box('paint', hw * 2 - .1, .006, .07, mat(0, .002, s * (len / 2 - .09)), COL.yellow, .001, .4); }
  for (const x of [-hw + .2, hw - .2]) for (const q of [-len / 2 + .2, len / 2 - .2]) k.truss(V(x, -y, q), V(x, -.25, q), .3); for (const s of [-1, 1]) { k.box('fabric', hw * 2 - .5, Math.min(1.1, y - .4), .02, mat(0, -.24 - Math.min(1.1, y - .4) / 2, s * (len / 2 - .12)), 0x0f1116, .004, .3); k.box('fabric', .02, Math.min(1.1, y - .4), len - .5, mat(s * (hw - .12), -.24 - Math.min(1.1, y - .4) / 2, 0), 0x0f1116, .004, .3); } k.pop();
  const p = new Platform({ c: V(0, y, cz), hx: hw, hz: len / 2, deck: true }); c.plats.push(p);
  if (edge) { const h = new Hold({ kind: 'ledge', a: V(-hw + .1, y, z), b: V(hw - .1, y, z), r: .06, drain: .8, edge: true, mantle: p, mantleZ: z - .55 }); c.holds.push(h); p.edge = h; } return p;
}
export function buildCourse(def, baked) {
  const kit = new Kit(), dyn = new THREE.Group(), acc = ACC[def.venue]; const C = { def, kit, dyn, holds: [], plats: [], mechs: [], stages: [], ramp: null };
  let z = 1.7, y = def.y, p = deck(C, y, z, 3.4, { edge: false, accent: acc[0] }); z -= 3.4; C.start = V(0, y, .55); C.first = p; let prev = p;
  def.list.forEach(([id, opt], i) => {
    const o = OB[id], accent = new THREE.Color(acc[(i + 1) % acc.length]); kit.push(mat(0, y, z)); const c = { kit, dyn, y, z, accent, holds: C.holds, plats: C.plats, mechs: C.mechs, route: [] }; const h0 = C.holds.length, p0 = C.plats.length; const r = o.build(c, opt || {}); kit.pop(); if (c.ramp) { C.ramp = c.ramp; }
    const zs = z; z -= r.len; y += r.dy; const lastOne = i === def.list.length - 1, len = lastOne ? 3.6 : DECK, d = deck(C, y, z, len, { accent: acc[i % acc.length], edge: !r.noEdge, final: lastOne }); if (c.lip) { c.lip.mantle = d; c.lip.mantleZ = z - .55; }
    for (const s of c.route) if (s.t === 'drop' || s.deck) s.p = d; C.stages.push({ id, name: o.name, kind: o.kind, hint: o.hint, route: c.route, from: prev, to: d, z0: zs, z1: z, y: prev.c.y, holds: C.holds.slice(h0), spawn: V(0, prev.c.y, zs + (id === 'wall' ? 1.2 : .62)) }); C.stages[i].holds.push(...(d.edge ? [d.edge] : [])); prev = d; z -= len;
  });
  // finish: buzzer pedestal
  const bz = z + .75, by = y; kit.push(mat(0, by, bz)); kit.box('paint', .5, .95, .42, mat(0, .475, 0), 0x16181d, .04, .3); kit.box('paint', .54, .05, .46, mat(0, .97, 0), COL.red, .015); kit.strip(V(-.25, .06, .22), V(.25, .06, .22), COL.red, { light: 1 }); for (const s of [-1, 1]) kit.strip(V(s * .255, .06, .215), V(s * .255, .94, .215), COL.red, { light: 1, r: .008 }); kit.pop();
  const B = new Prop(); B.k.add('chrome', lathe([[.16, 0], [.165, .02], [.15, .045], [.14, .045]], 28)); B.k.add('paint', lathe([[.138, .02], [.138, .07], [.125, .1], [.09, .118], [.001, .125]], 28), null, 0xff1420); const btn = B.build(); btn.position.set(0, by + .995, bz); dyn.add(btn); C.buzzer = { p: V(0, by + 1.1, bz), node: btn, y0: by + .995 };
  C.end = V(0, y, z); C.len = -z; C.topY = y; C.finalDeck = prev; C.route = C.stages.flatMap(s => s.route); return C;
}
