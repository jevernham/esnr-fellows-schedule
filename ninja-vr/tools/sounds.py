#!/usr/bin/env python3
"""python3 tools/sounds.py packDir [extraDir] - level, trim and pack recorded sounds into assets/snd (needs numpy and ffmpeg).
packDir: public/sounds of the npm package game-sound-effects (CC0 recordings by Kenney and OpenGameArt authors).
extraDir: optional; your own cheer*.*, aww*.* or whistle*.* files. The game mixes them in with no code change."""
import glob, json, os, subprocess, sys
import numpy as np
SR = 44100; src = sys.argv[1]; extra = sys.argv[2] if len(sys.argv) > 2 else None; out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd'); os.makedirs(out, exist_ok=True)
O, I, R = 'opengameart/', 'impact-sounds/', 'rpg-audio/'
SHOTS = {  # name: (files, peak-window loudness in dB)
    'metal': ([I + f'impactMetal_light_00{i}' for i in range(4)], -20), 'metalMid': ([I + f'impactMetal_medium_00{i}' for i in range(3)], -18), 'clang': ([O + f'clang-{i}' for i in (1, 2, 3)], -15), 'palm': ([I + f'impactSoft_medium_00{i}' for i in range(4)], -16), 'slap': ([O + 'slap-1'], -20),
    'wood': ([I + f'impactWood_light_00{i}' for i in range(4)], -19), 'cloth': ([R + f'cloth{i}' for i in range(1, 5)], -22), 'land': ([I + f'impactPlank_medium_00{i}' for i in range(4)], -14), 'thud': ([I + f'impactSoft_heavy_00{i}' for i in range(4)], -12), 'step': ([I + f'footstep_concrete_00{i}' for i in range(5)], -18),
    'splash': ([O + 'splash-3'], -13), 'spray': ([O + 'splash-2', O + 'splash-5'], -17), 'swim': ([O + 'swim-1', O + 'bubbles-1'], -20), 'spring': ([O + 'spring-1'], -20), 'wave': ([O + 'ocean_wave-1', O + 'ocean_wave-2'], -22), 'breath': ([O + 'breath-1', O + 'breath-2'], -24)}
LOOPS = {'crowd': (O + 'crowd-1', .5, 13.4, -20), 'clap': (O + 'applause-1', 1.0, 13.6, -22)}
def load(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
def save(x, name, rate): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, f'{out}/{name}.mp3'], input=np.clip(x, -1, 1).astype(np.float32).tobytes(), check=True)
def loud(x, w=.05): n = int(SR * w); k = max(1, len(x) // n); return 20 * np.log10(max(np.sqrt((x[i * n:(i + 1) * n] ** 2).mean()) for i in range(k)) + 1e-9)
def level(x, db): x = x * 10 ** ((db - loud(x)) / 20); p = abs(x).max(); return np.tanh(x / .7) * .7 if p > .9 else x
def trim(x): e = np.convolve(abs(x), np.ones(220) / 220, 'same'); on = np.where(e > e.max() * .04)[0]; a, b = max(0, on[0] - 100), min(len(x), on[-1] + 2000); x = x[a:b].copy(); f = min(len(x) // 3, 1500); x[-f:] *= np.linspace(1, 0, f); return x
man = {'shots': {}, 'loops': {}}
for old in glob.glob(out + '/*.mp3'): os.remove(old)
def add(name, files, db): man['shots'][name] = []; [(save(level(trim(load(f)), db), f'{name}{i}', '96k'), man['shots'][name].append(f'{name}{i}.mp3')) for i, f in enumerate(files)]
for n, (fs, db) in SHOTS.items(): add(n, [f'{src}/{f}.mp3' for f in fs], db)
if extra:
    for n, db in (('cheer', -16), ('aww', -16), ('whistle', -22)):
        fs = sorted(glob.glob(f'{extra}/{n}*'));  fs and add(n, fs, db)
for n, (f, a, b, db) in LOOPS.items():  # equal-power seam, then .25 s of lead-in and tail so decoder padding never reaches the loop points
    x = load(f'{src}/{f}.mp3')[int(a * SR):int(b * SR)]; e = np.sqrt(np.convolve(x ** 2, np.ones(SR) / SR, 'same')) + 1e-6; x = x / e * e.mean(); k = int(1.2 * SR); t = np.linspace(0, np.pi / 2, k); y = x[:-k].copy(); y[:k] = x[:k] * np.sin(t) + x[-k:] * np.cos(t); y *= 10 ** ((db - 20 * np.log10(np.sqrt((y ** 2).mean()))) / 20); y = np.tanh(y / .8) * .8; q = int(.25 * SR); save(np.concatenate([y[-q:], y, y[:q]]), n, '112k'); man['loops'][n] = [f'{n}.mp3', .2, .2 + len(y) / SR]
json.dump(man, open(f'{out}/manifest.json', 'w'), indent=1); print(sum(os.path.getsize(f) for f in glob.glob(out + '/*')) // 1024, 'KB', len(glob.glob(out + '/*.mp3')), 'files')
