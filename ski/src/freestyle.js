// The freestyle run: which jump is next, and the optional help with speed.
import { FREE, FREE_JUMPS, jumpSpeed } from './course.js';
import { clamp } from './noise.js';

/** The next kicker in the skier's lane, or null. */
export function nextJump(s, x) {
  let best = null; for (const j of FREE_JUMPS) { if (j.s < s) continue; if (best && j.s > best.s) break; if (!best || Math.abs(x - FREE.x - j.x) < Math.abs(x - FREE.x - best.x)) best = j; } return best;
}
/** Where to put a skier back after a fall: past the jump they were on, with room for the next run-in. */
export function resumeAt(s) { for (const j of FREE_JUMPS) if (s > j.s - j.len - 6 && s < j.s + j.table + j.land * 0.6) return j.s + j.table + j.land * 0.6; return s + 3; }

/** Real parks are cut so that a straight run-in gives the right speed. This closes the remaining gap by
 *  solving the energy balance to the lip for the friction needed, and applying it as `trim`. */
export class SpeedAssist {
  constructor(T) { this.T = T; this.v = new Map(FREE_JUMPS.map((j) => [j, jumpSpeed(T, j)])); }
  apply(sk) {
    const s = -sk.p.z, j = nextJump(s, sk.p.x); sk.input.trim = 0; if (!j || !sk.grounded || Math.abs(sk.p.x - FREE.x - j.x) > j.half + 2) return j;
    const d = Math.max(3, j.s - s), v = sk.speed, vt = this.v.get(j), drop = sk.p.y - this.T.heightAt(FREE.x + j.x, -j.s), vm = (v + vt) / 2, cda = 0.6 - 0.38 * sk.input.tuck, air = 0.5 * cda * vm * vm / 80;
    sk.input.trim = clamp((v * v + 19.62 * drop - vt * vt) / (19.62 * d) - 0.035 - air / 9.81, -0.3, 0.45); return j;
  }
}
