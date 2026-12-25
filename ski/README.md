# Fall Line VR

A downhill skiing game for Meta Quest headsets, running in the Quest browser through WebXR. It also plays on a desktop or phone. There is no build step: it is static files plus a vendored copy of three.js.

## Play in a headset

WebXR needs HTTPS. Serve this folder from any HTTPS static host (GitHub Pages works), open the address in the Quest browser, and press **Enter VR**. For local testing over USB, run `python3 -m http.server 8000` here, then `adb reverse tcp:8000 tcp:8000`, and open `http://localhost:8000` on the headset.

| Action | Quest | Keyboard |
| --- | --- | --- |
| Sharp turn | Plant a pole: flick the tip forward and jab it down on the side you want to turn toward (or pull that trigger) | Q / E |
| Long carved turn | Tilt both controllers left or right (or thumbstick) | ← → |
| Tuck | Crouch, or stick forward | Shift |
| Pop off a lip | Stand up fast, or A / X | Space |
| Snowplow | Squeeze both grips | ↓ |
| Pole push | Plant both poles and pull back | ↑ |
| Pause / recenter | B or Y / click a stick | Esc |

Freestyle, in the air (choose **Course: Freestyle** in the menu):

| Action | Quest | Keyboard |
| --- | --- | --- |
| Spin, flip, off-axis | Throw both arms as you leave the lip: sideways to spin, up for a backflip, down for a frontflip, diagonally for a cork, rodeo or misty | ← → spin, ↑ ↓ flip, Q / E roll |
| Steer the rotation | Tilt both controllers the way you want to turn, or the other way to stop | Same keys |
| Rotate faster | Pull the hands in | Shift |
| Grabs | Left trigger safety, right trigger mute, both truck driver, left grip Japan, right grip tail | 1 to 5: safety, mute, tail, Japan, truck driver |
| Ski moves | X daffy, A iron cross, Y backscratcher, B spread eagle, A + X twister | 6 to 0, in that order |

Let go before landing. Actually reaching the ski with the controller during a grab scores 25% more.

Moguls (choose **Course: Moguls**, then a level):

| Action | Quest | Keyboard |
| --- | --- | --- |
| Turn around a bump | One pole plant per bump, alternating hands, as the ring closes on the pad (or that trigger) | Q / E |
| Run faster / slower | Crouch / squeeze the grips | Shift / ↓ |
| Change line | Hold a strong tilt | Hold ← → |
| Tricks off the two jumps | Same as freestyle | Same as freestyle |

Seated play works: the view is raised to standing height when the run starts.

## The mountain

3 km long, about 1,050 m vertical: open groomer with rollers and slalom gates, tree glades, three tabletop jumps, moguls, a corniced powder bowl, a banked gully, an old-growth trail with drops, and a fast finish with one large jump.

**The Airline** is a separate freestyle run through the forest: 11 jumps in 1.1 km, from 10 to 31 m, two of them with a small and a big side. Scoring rewards rotation, grab time, combinations, clean landings, landing backward and consecutive tricks; repeating a trick pays less.

**The Zipper** is three mogul runs beside the main descent, each on a slope of the right pitch:

| | Pitch | Length | Bumps | Turns | Perfect plant | Still counts |
| --- | --- | --- | --- | --- | --- | --- |
| Beginner | 17° | 176 m | 6.0 m apart | 21 | ±130 ms | ±360 ms |
| Advanced | 24° | 215 m | 4.8 m apart, slightly uneven | 31 | ±95 ms | ±260 ms |
| Olympic | 29° | 236 m | 4.0 m apart, ±10% | 39 | ±65 ms | ±190 ms |

The Olympic layout follows published FIS figures: 235 ± 35 m, 28 ± 4°, airs about 15% from the top and 20% from the finish, scoring of 60 turns, 20 air, 20 speed, and speed points of 48 − 32 × time / pace. The pace speeds here (5.8, 7.6 and 9.8 m/s) are tuned for this game, not official values, and the kickers are much wider than real ones.

## Physics (`src/physics.js`)

A point mass on edged skis at 240 Hz. Nothing is scripted: airtime, speed and turn shape all come from these terms.

- Normal force from terrain curvature. Compressions load the skis, crests unload them, lips launch them.
- Air drag with CdA of 0.60 m² standing and 0.22 m² tucked; snow friction of 0.035 groomed and 0.06 in powder, plus plowing drag.
- Lean turns: r = v² / (g tan φ), limited by a 16 m sidecut. At 6 m/s the radius is about 13 m; at 28 m/s about 115 m.
- Pole plants: the skis unweight and pivot 25° to 63° (less at speed), then edge friction bends the path and scrubs speed.
- Rotation in the air (`src/tricks.js`) is torque-free: the arm throw, measured as the hands' r × v about the chest, sets angular momentum about one fixed axis, and pulling the hands in lowers the moment of inertia. The throw is amplified, since arms alone could not turn a real skier over. Tilting mid-air adds or removes rotation, which is a game control and not physics.
- **Speed and landing help** (on by default) adjusts friction on the run-in to reach the right take-off speed, and nudges rotation toward a whole number of turns. In a test of random throw strengths off the 25 m jump, about 98% land with it on and 40% with it off.
- Buildings, signs, arches and lift towers are solid. Netting catches you. Gate poles, markers and jump flags are hinged: they bend, spring back and cost about 1% of speed.
- Moguls (`src/moguls.js`): the legs absorb up to 86% of each bump and the skis swing around it while the body goes straight. A well-timed plant pivots the skis fast to the angle that balances the slope, so good turns hold the speed; a late or weak one pivots slowly, scrubs less and absorbs worse, so you speed up, bounce, and finally lose it. Two things are simplified: the ruts steer you back to your line, and a balance value decides when a string of bad turns becomes a fall.
- Landings are judged on impact speed normal to the snow, so a steep landing forgives what a flat one does not.

`npm test` checks these against closed-form results, rides every jump, skis the gates on lean alone, runs a full descent, feeds scripted hand motions through the controller code, rides into each kind of obstacle, rides the freestyle course on both sides, and skis all three mogul runs with good, late, early, wrong and missing plants and with scripted two-handed pole strokes.

## Shadows and sound

Trees, terrain and structures are baked into one shadow map at load. The skier's shadow is live, from the skis, poles and an unseen body posed from the headset and hands. The low sun throws it to the right and behind, so a soft patch directly below the skis (not physical) marks height in the air.

Edges, glide, landings, pole plants, gates and impacts are recordings; the continuous ski sounds are built from many short slices of recorded snow footsteps, because no freely licensed ski recording was found. Wind, lift hum and chimes are synthesized. Edges, trees, gates and the lift are placed in 3D around the head.

Recordings: [Kenney](https://kenney.nl) "Impact Sounds", CC0 1.0. `tools/make-samples.py` rebuilds `src/samples.js` from that pack.

## Comfort

Full rotation in the headset is intense. **Trick view** limits it to spins only, or keeps the view steady while the trick is still scored. The vignette tightens with rotation.

## URL options

`?q=low` bakes smaller textures. `?scale=0.8` lowers headset render resolution (for Quest 2), `?scale=1.2` raises it.
