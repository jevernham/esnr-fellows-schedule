# Roundnet VR

2-on-2 roundnet (Spikeball-style) for Meta Quest, running in the headset's browser with WebXR.
Static files, no build step. Three.js is vendored.

## Play

VR needs HTTPS and a top-level page (not an iframe). With GitHub Pages serving this repo:
`https://jevernham.github.io/esnr-fellows-schedule/roundnet-vr/`. Open it in the Meta Quest Browser and press **Enter VR**.

Locally: `python3 -m http.server` in this folder, then `adb reverse tcp:8000 tcp:8000` and open `localhost:8000` on the headset.

- **Serve:** hold the off-hand trigger, swing up, release to toss. Hit it down onto the net.
- **Rally:** three touches, alternating with your partner. The white ring closes onto the ball at contact time.
- **Menu:** B or Y, or point at the Menu tab. **Thumbstick:** walk.

## What is simulated

| | |
|---|---|
| Set | 91.4 cm net, 20.3 cm high, 5 legs, rim and leg collisions |
| Net bounce | Tuned to the rulebook tension test: 1.5 m drop, 50 cm rebound (checked in `test/`) |
| Pockets | Near-rim hits kick inward unpredictably |
| Ball | 30 cm circumference, 70 g, quadratic drag, Magnus lift, friction-driven spin |
| Hands | Rounded slab, contact swept at about 1.5 ms, uses hand velocity plus rotation; brushing makes spin |
| Rules | IRF July 2026: 2.6 m service line, two serve attempts, three alternating touches, rim and double-bounce faults, 1 m no-drop zone, win by 2 |

**Ball speed** below "Real" slows game time, not the physics, so trajectories stay correct and you get longer to react.

### Known simplifications

- Drag, friction, hand restitution and pocket scatter are estimates. No published roundnet measurements were found.
- The no-hit zone is not enforced on your feet, which the headset cannot see. The ball-landing half of the rule is.
- Bodies do not block the ball, and there are no hinder calls. Your hands pass through the ball when it is not your turn.
- Serve order is the traditional one: the server continues until they lose a point, swapping sides with their partner. IRF rotation details differ.
- "Above the shoulder" is a fixed 1.55 m.

## Footwork

- **Auto-step** (default): one short, constant-speed move per ball, limited to sprint speed, with a vignette.
- **Long stride:** real steps are amplified up to 2.6x.
- **Room only:** 1:1 movement; the AI is scored on whether the shot is within your reach.

## Tests

`node test/physics.test.mjs`, `node test/match.test.mjs` (AI matches), `node test/human.test.mjs` (a simulated person with noisy swings in every mode).
