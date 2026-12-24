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

Seated play works: the view is raised to standing height when the run starts.

## The mountain

3 km long, about 1,050 m vertical: open groomer with rollers and slalom gates, tree glades, three tabletop jumps, moguls, a corniced powder bowl, a banked gully, an old-growth trail with drops, and a fast finish with one large jump.

## Physics (`src/physics.js`)

A point mass on edged skis at 240 Hz. Nothing is scripted: airtime, speed and turn shape all come from these terms.

- Normal force from terrain curvature. Compressions load the skis, crests unload them, lips launch them.
- Air drag with CdA of 0.60 m² standing and 0.22 m² tucked; snow friction of 0.035 groomed and 0.06 in powder, plus plowing drag.
- Lean turns: r = v² / (g tan φ), limited by a 16 m sidecut. At 6 m/s the radius is about 13 m; at 28 m/s about 115 m.
- Pole plants: the skis unweight and pivot 25° to 63° (less at speed), then edge friction bends the path and scrubs speed.
- Landings are judged on impact speed normal to the snow, so a steep landing forgives what a flat one does not.

`npm test` checks these against closed-form results, rides every jump, skis the gates on lean alone, runs a full descent, and feeds scripted hand motions through the controller code.

## URL options

`?q=low` bakes smaller textures. `?scale=0.8` lowers headset render resolution (for Quest 2), `?scale=1.2` raises it.
