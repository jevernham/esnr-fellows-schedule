#!/usr/bin/env python3
"""python3 tools/textures.py [cacheDir] - fetch CC0 scans from Poly Haven and pack them as neutral, tintable web textures.
Color is divided by its own mean, so the material tint in src/kit.js (and the light bake that uses it) stays valid."""
import io, json, os, sys, urllib.request
import numpy as np
from PIL import Image
PICK = {'wood': 'plywood', 'asphalt': 'asphalt_04', 'sand': 'aerial_beach_01', 'plaster': 'painted_plaster_wall', 'vinyl': 'leather_white', 'fabric': 'rough_linen', 'concrete': 'gravel_concrete'}
CONTRAST = {'wood': 1.0, 'plaster': .8, 'asphalt': 1.0}
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'tex'); cache = sys.argv[1] if len(sys.argv) > 1 else '/tmp/ph-cache'; os.makedirs(root, exist_ok=True); os.makedirs(cache, exist_ok=True)
def get(slug, kind):
    f = os.path.join(cache, f'{slug}_{kind}.jpg')
    if not os.path.exists(f):
        q = urllib.request.Request(f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{slug}/{slug}_{kind}_1k.jpg', headers={'User-Agent': 'texture-build/1.0'})
        with urllib.request.urlopen(q, timeout=60) as r: open(f, 'wb').write(r.read())
    return Image.open(f)
man = {}
for name, slug in PICK.items():
    d = (np.asarray(get(slug, 'diff').convert('RGB'), float) / 255) ** 2.2; m = d.mean((0, 1)); d = np.clip(((d / m - 1) * CONTRAST.get(name, 1) + 1) * .64, 0, 1)
    Image.fromarray((d ** (1 / 2.2) * 255).round().astype('uint8')).save(f'{root}/{name}_c.webp', quality=86)
    get(slug, 'nor_gl').convert('RGB').save(f'{root}/{name}_n.webp', quality=90)
    r = np.asarray(get(slug, 'rough').convert('L').resize((512, 512), Image.LANCZOS), float) / 255; r = np.clip(r / r.mean() * .86, 0, 1); Image.fromarray((r * 255).astype('uint8')).convert('RGB').save(f'{root}/{name}_r.webp', quality=84)
    man[name] = {k: f'./assets/tex/{name}_{s}.webp' for k, s in (('map', 'c'), ('normal', 'n'), ('rough', 'r'))} | {'source': f'https://polyhaven.com/a/{slug}'}
json.dump(man, open(f'{root}/manifest.json', 'w'), indent=1); print('packed', ', '.join(man))
