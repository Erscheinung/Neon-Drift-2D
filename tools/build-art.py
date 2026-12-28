#!/usr/bin/env python3
"""Turn painted masters (flat blue background) into game assets.

  python3 tools/build-art.py MASTERS_DIR assets/city

For each strip it writes NAME.webp (colour + alpha) and NAME-light.webp:
  R = how much a pixel glows (window, lantern), G = one random value per window,
  so every window can switch on by itself, B = the soft halo around lit windows. atlas.json holds the sprite rectangles.
Needs numpy, scipy and Pillow (use a virtualenv). Development only; the game never runs this.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as ni

src, out = Path(sys.argv[1]), Path(sys.argv[2])
only = set(sys.argv[3:])
out.mkdir(parents=True, exist_ok=True)
meta_path = out / 'atlas.json'
meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
rng = np.random.default_rng(7)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cut(name, soft=False):
    """Key out pure blue, remove blue spill, and bleed edge colour outward."""
    a = np.asarray(Image.open(src / name / f'{name}.png').convert('RGB')).astype(np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # clouds have no ink line to hide a blue edge, so key them tighter
    alpha = 1 - (step(-.10, .22, b - np.maximum(r, g)) if soft else step(.12, .62, b - np.maximum(r, g)))
    rgb = a.copy()
    rgb[..., 2] = np.minimum(b, np.maximum(r, g) * 1.04 + .01)
    solid = alpha > .97
    if soft: solid = ni.binary_erosion(solid, iterations=3)
    idx = ni.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    edge = ~solid
    rgb[edge] = rgb[idx[0][edge], idx[1][edge]]
    lab, n = ni.label(alpha > .3)
    if n:
        size = ni.sum(alpha > .3, lab, range(1, n + 1))
        alpha[np.r_[False, size < 30][lab]] = 0
    return rgb, alpha


def light(rgb, alpha):
    r, g = rgb[..., 0], rgb[..., 1]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-4)
    m = step(.80, .92, r) * step(.38, .56, sat) * step(.58, .72, g) * alpha
    # group panes of one window together, then give each group its own switch value
    lab, n = ni.label(ni.binary_dilation(m > .35, iterations=3))
    if n:
        size = ni.sum(m > .35, lab, range(1, n + 1))
        val = np.r_[0, rng.uniform(.04, .96, n)]
        m[np.r_[False, size < 26][lab]] = 0
        sw = val[lab]
    else:
        sw = np.zeros_like(m)
    m = ni.gaussian_filter(m, .6)
    near = ni.distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    return m, sw[near[0], near[1]]


def save(name, rgb, alpha, q=86, scale=1.0, with_light=True):
    m, sw = light(rgb, alpha) if with_light else (None, None)
    im = Image.fromarray((np.dstack([rgb, alpha]) * 255 + .5).clip(0, 255).astype('uint8'))
    if scale != 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    im.save(out / f'{name}.webp', quality=q, method=6, exact=True)
    if with_light:
        li = Image.fromarray((np.dstack([m, sw, m * 0]) * 255).astype('uint8'))
        h = li.resize((im.width // 2, im.height // 2), Image.NEAREST)
        halo = ni.gaussian_filter(m, 9) * .9 + ni.gaussian_filter(m, 26) * 1.5
        halo = Image.fromarray((np.round(halo.clip(0, 1) * 42) * 6).astype('uint8')).resize(h.size, Image.BILINEAR)
        soft = Image.fromarray((m * 255).astype('uint8')).resize(h.size, Image.LANCZOS)
        Image.merge('RGB', (soft, h.split()[1], halo)).save(out / f'{name}-light.webp', lossless=True, method=6)
    return im.width / rgb.shape[1]


def spans(on, gap, least):
    runs, start, last = [], None, None
    for i in np.flatnonzero(on):
        if start is None: start = i
        elif i - last > gap:
            runs.append((start, last + 1)); start = i
        last = i
    if start is not None: runs.append((start, last + 1))
    return [(int(a), int(b)) for a, b in runs if b - a >= least]


def boxes(alpha, y0, y1, gap, least):
    res = []
    for a, b in spans((alpha[y0:y1] > .3).sum(0) > 0, gap, least):
        rows = np.flatnonzero((alpha[y0:y1, a:b] > .3).sum(1) > 0)
        res.append([a, int(y0 + rows[0]), b, int(y0 + rows[-1] + 1)])
    return res


def strip(name, gap=6, least=60, scale=1.0, with_light=True):
    rgb, al = cut(name, soft=name == 'clouds')
    if name == 'props':  # brass drones: the red box hazard was retired for good
        d = rgb[:rgb.shape[0] // 2, :rgb.shape[1] // 2]; red = np.clip(d[..., 0] - np.maximum(d[..., 1], d[..., 2]) - .10, 0, 1)
        d[..., 1] += red * .62; d[..., 2] += red * .05
    save(name, rgb, al, scale=scale, with_light=with_light)
    meta[name] = {'size': [al.shape[1], al.shape[0]], 'boxes': boxes(al, 0, al.shape[0], gap, least)}


def decks():
    rgb, al = cut('decks'); H, W = al.shape; rows = spans(al.max(1) > .5, 30, 60); beams, house = [], []
    for a, b in rows:
        full = np.flatnonzero((al[a:b] > .6).sum(1) > W * .9) + a
        y0, y1 = int(full[0]), int(full[-1] + 1)
        x = np.flatnonzero(al[(y0 + y1) // 2] > .6); beams.append([int(x[0]), y0, int(x[-1] + 1), y1])
        # houses hang from the beam; bunting between them is thin, so split where little is solid
        solid = (al[y1 + 3:b] > .5).sum(0) > 34
        for p, q in spans(solid, 20, 230):
            col = np.flatnonzero((al[y1:b, p:q] > .4).sum(1) > 0); house.append([p, y1, q, int(y1 + col[-1] + 1)])
    save('decks', rgb, al); meta['decks'] = {'size': [W, H], 'beams': beams, 'houses': house}


def ship():
    rgb, al = cut('ship'); H, W = al.shape; cw, ch = W / 4, H / 2; names = ['cruise', 'crouch', 'boost', 'tuck', 'glide', 'dive', 'land', 'cheer']
    S = 512; sheet = np.zeros((S * 2, S * 4, 4), np.float32); info = {}; ref = None
    for i, n in enumerate(names):
        x0, y0 = round(i % 4 * cw), round(i // 4 * ch); x1, y1 = round((i % 4 + 1) * cw), round((i // 4 + 1) * ch)
        a = al[y0:y1, x0:x1]; c = rgb[y0:y1, x0:x1]
        # register every pose on the scooter's hover pads: bottom edge and horizontal centre
        rows = np.flatnonzero((a > .5).sum(1) > 20); base = rows[-1]; pad = np.flatnonzero((a[base - 40:base] > .5).sum(0) > 3); mid = (pad[0] + pad[-1]) / 2; width = pad[-1] - pad[0]
        ref = ref or width; k = ref / width * (S / 443.5)
        im = Image.fromarray((np.dstack([c, a]) * 255).clip(0, 255).astype('uint8'))
        ox, oy = S / 2 - mid * k, S - 44 - base * k
        pm = im.convert('RGBa').transform((S, S), Image.AFFINE, (1 / k, 0, -ox / k, 0, 1 / k, -oy / k), Image.BICUBIC).convert('RGBA')
        sheet[i // 4 * S:(i // 4 + 1) * S, i % 4 * S:(i % 4 + 1) * S] = np.asarray(pm).astype(np.float32)
        info[n] = [i % 4, i // 4, round(float(width), 1)]
    Image.fromarray(sheet.astype('uint8')).save(out / 'ship.webp', quality=92, method=6)
    meta['ship'] = {'size': [S * 4, S * 2], 'cell': S, 'cells': info, 'padWidth': round(float(ref * S / 443.5), 1)}


def grid(name, cols, rows, S, q=88):
    # one piece per cell, each centred and scaled to the same share of its new cell
    rgb, al = cut(name); H, W = al.shape; sheet = Image.new('RGBA', (cols * S, rows * S))
    for i in range(cols * rows):
        c, r = i % cols, i // cols; x0, x1 = round(c * W / cols), round((c + 1) * W / cols); y0, y1 = round(r * H / rows), round((r + 1) * H / rows)
        a = al[y0:y1, x0:x1]; ys, xs = np.nonzero(a > .3); box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
        im = Image.fromarray((np.dstack([rgb[y0:y1, x0:x1], a]) * 255).clip(0, 255).astype('uint8')).crop(box); k = S * .92 / max(im.size)
        im = im.convert('RGBa').resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert('RGBA')
        sheet.paste(im, (c * S + (S - im.width) // 2, r * S + (S - im.height) // 2))
    sheet.save(out / f'{name}.webp', quality=q, method=6, exact=True); meta[name] = {'size': list(sheet.size), 'cell': S}


def ribbon():
    # four paintings, one per row, each made to repeat sideways without a seam
    rgb, al = cut('ribbon'); H, W = al.shape; F, RH, TW = 150, 176, 2048; art = np.dstack([rgb * al[..., None], al]); sheet = np.zeros((RH * 4, TW, 4), np.float32)
    for i in range(4):
        y0, y1 = round(i * H / 4), round((i + 1) * H / 4); on = np.flatnonzero((al[y0:y1] > .4).sum(1) > W * .02); mid = y0 + (on[0] + on[-1] + 1) / 2
        top = int(round(mid - RH / 2)); row = np.zeros((RH, W, 4), np.float32); a, b = max(top, y0), min(top + RH, y1); row[a - top:b - top] = art[a:b]
        t = np.linspace(0, 1, F)[None, :, None]; t = t * t * (3 - 2 * t); body = row[:, :W - F].copy(); body[:, :F] = row[:, :F] * t + row[:, W - F:] * (1 - t)
        im = np.stack([np.asarray(Image.fromarray(body[..., c]).resize((TW, RH), Image.LANCZOS)) for c in range(4)], -1); sheet[i * RH:(i + 1) * RH] = im
    a = sheet[..., 3:].clip(0, 1); c = np.where(a > .004, sheet[..., :3] / np.maximum(a, .004), 0)
    idx = ni.distance_transform_edt(a[..., 0] < .5, return_distances=False, return_indices=True); c = np.where(a < .5, c[idx[0], idx[1]], c)
    Image.fromarray((np.dstack([c, a]) * 255).clip(0, 255).astype('uint8')).save(out / 'ribbon.webp', quality=78, method=6, exact=True); meta['ribbon'] = {'size': [TW, RH * 4]}


def tricks():
    # turned views share the pose sheet's scale; a roll turns about its middle, a whirl on its pads
    S = 512; sheet = Image.new('RGBA', (S * 4, S * 4)); ship_al = np.asarray(Image.open(out / 'ship.webp'))[:S, :S, 3] > 128
    ys, xs = np.nonzero(ship_al); mid = (ys[0] + ys[-1]) / 2
    def pads(a):
        base = np.flatnonzero((a > .5).sum(1) > 20)[-1]; x = np.flatnonzero((a[base - max(6, a.shape[0] // 14):base] > .5).sum(0) > 2); return base, x[0], x[-1]
    want = pads(ship_al.astype(np.float32)); want = want[2] - want[1]
    for half, name in enumerate(('roll', 'yaw')):
        rgb, al = cut(name); H, W = al.shape; k = None
        for i in range(8):
            c, r = i % 4, i // 4; x0, x1, y0, y1 = round(c * W / 4), round((c + 1) * W / 4), round(r * H / 2), round((r + 1) * H / 2); a = al[y0:y1, x0:x1]
            if k is None: b, l, q = pads(a); k = want / (q - l)
            ys, xs = np.nonzero(a > .5)
            if name == 'roll': cx, cy, ty = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, mid
            else: cy, l, q = pads(a); cx, ty = (l + q) / 2, S - 44
            im = Image.fromarray((np.dstack([rgb[y0:y1, x0:x1], a]) * 255).clip(0, 255).astype('uint8')).convert('RGBa'); ox, oy = S / 2 - cx * k, ty - cy * k
            sheet.paste(im.transform((S, S), Image.AFFINE, (1 / k, 0, -ox / k, 0, 1 / k, -oy / k), Image.BICUBIC).convert('RGBA'), (c * S, (half * 2 + r) * S))
    sheet.resize((1536, 1536), Image.LANCZOS).save(out / 'tricks.webp', quality=88, method=6); meta['tricks'] = {'size': [1536, 1536], 'cell': 384}


def title():
    # black lettering on white becomes an alpha mask; the dot of the i makes way for a blossom
    a = 1 - np.asarray(Image.open(src / 'word' / 'a.png').convert('L')).astype(np.float32) / 255; a = step(.12, .88, a)
    lab, n = ni.label(a > .4); W = a.shape[1]; best = None
    for i, s in enumerate(ni.find_objects(lab), 1):
        h, w = s[0].stop - s[0].start, s[1].stop - s[1].start
        if s[1].start > W * .55 and .7 < h / w < 1.4 and 20 < h < 160 and (lab[s] == i).mean() > .7 and (best is None or h > best[1]): best = (i, h, s)
    i, h, s = best; a[ni.binary_dilation(lab == i, iterations=5)] = 0; ys, xs = np.nonzero(a > .02); y0, y1, x0, x1 = ys.min() - 6, ys.max() + 7, xs.min() - 6, xs.max() + 7
    dot = [((s[1].start + s[1].stop) / 2 - x0) / (x1 - x0), ((s[0].start + s[0].stop) / 2 - y0) / (y1 - y0), h / (x1 - x0)]
    crop = a[y0:y1, x0:x1]; im = Image.fromarray((np.dstack([np.full_like(crop, v) for v in (1, .965, .88)] + [crop]) * 255).astype('uint8')); im = im.resize((2200, round(im.height * 2200 / im.width)), Image.BICUBIC)
    m = step(.40, .60, ni.gaussian_filter(np.asarray(im)[..., 3].astype(np.float32) / 255, 1.7)); px = np.asarray(im).copy(); px[..., :3] = (255, 246, 224); px[..., 3] = (m * 255).astype('uint8'); im = Image.fromarray(px)
    im.save(out / 'title.webp', quality=90, method=6, exact=True); Image.open(out / 'bloom.webp').crop((0, 0, 192, 192)).save(out / 'blossom.webp', quality=90, method=6); meta['title'] = {'size': list(im.size), 'dot': [round(float(v), 4) for v in dot]}


def neon():
    # glass is painted white; its light map holds R: depth inside the tube, G: glow around it, B: which circuit
    rgb, al = cut('neon'); H, W = al.shape; mn, mx = rgb.min(-1), rgb.max(-1)
    glass = (mn > .74) & (mx - mn < .17) & (al > .6); glass = ni.binary_closing(glass, iterations=1); lab, n = ni.label(glass)
    size = ni.sum(glass, lab, range(1, n + 1)); glass[np.r_[False, size < 260][lab]] = False
    split = int(H * .60); rows = [r for r in spans((al[:split] > .5).sum(1) > 40, 14, 60)]; info = []; circuit = np.zeros((H, W), bool)
    for a, b in rows:
        full = np.flatnonzero(glass[a:b].sum(1) > W * .8) + a; t0, t1 = int(full[0]), int(full[-1] + 1); info.append([a, b, t0, t1]); circuit[t1 + 3:b] = True
    depth = ni.distance_transform_edt(glass); prof = np.clip(depth / np.maximum(ni.maximum_filter(depth, 21), 3), 0, 1)
    m = glass.astype(np.float32); glow = np.clip(ni.gaussian_filter(m, 6) * .75 + ni.gaussian_filter(m, 20) * 1.15, 0, 1)
    signs = []
    for a, b in spans((al[split:] > .4).sum(0) > 0, 8, 60):
        ys = np.flatnonzero((al[split:, a:b] > .4).sum(1) > 0); signs.append([a, int(split + ys[0]), b, int(split + ys[-1] + 1)])
    Image.fromarray((np.dstack([rgb, al]) * 255).clip(0, 255).astype('uint8')).save(out / 'neon.webp', quality=86, method=6)
    Image.fromarray((np.dstack([prof * m, glow, circuit]) * 255).clip(0, 255).astype('uint8')).save(out / 'neon-light.webp', quality=88, method=6)
    meta['neon'] = {'size': [W, H], 'rails': info, 'signs': signs}


def trails():
    # four plumes, one per row, sized alike and made to repeat sideways without a seam
    rgb, al = cut('trails'); H, W = al.shape; F, RH, TW = 140, 208, 2048; raw = np.asarray(Image.open(src / 'trails' / 'trails.png').convert('RGB')).astype(np.float32) / 255
    # violet paint can look like the backdrop to the key: any hole with no pure blue in it is paint
    pure = np.abs(raw - np.array([0, 0, 1])).sum(-1) < .22; lab, n = ni.label(al < .97)
    if n: paint = ni.sum(pure, lab, range(1, n + 1)) == 0; hole = np.r_[False, paint][lab] & (ni.distance_transform_edt(al > .02) >= 0); inner = hole & ~ni.binary_dilation(pure, iterations=4); al = np.where(inner, 1, al); rgb = np.where(inner[..., None], raw, rgb)
    art = np.dstack([rgb * al[..., None], al]); sheet = np.zeros((RH * 4, TW, 4), np.float32)
    for i in range(4):
        y0, y1 = round(i * H / 4), round((i + 1) * H / 4); t = np.linspace(0, 1, F)[None, :, None]; t = t * t * (3 - 2 * t); row = art[y0:y1]; body = row[:, :W - F].copy(); body[:, :F] = row[:, :F] * t + row[:, W - F:] * (1 - t)
        sheet[i * RH + 6:(i + 1) * RH - 6] = np.stack([np.asarray(Image.fromarray(body[..., c]).resize((TW, RH - 12), Image.LANCZOS)) for c in range(4)], -1)
    a = sheet[..., 3:].clip(0, 1); c = np.where(a > .004, sheet[..., :3] / np.maximum(a, .004), 0); idx = ni.distance_transform_edt(a[..., 0] < .5, return_distances=False, return_indices=True); c = np.where(a < .5, c[idx[0], idx[1]], c)
    Image.fromarray((np.dstack([c, a]) * 255).clip(0, 255).astype('uint8')).save(out / 'trails.webp', quality=80, method=6, exact=True); meta['trails'] = {'size': [TW, RH * 4]}


def fall():
    # nine drawings kept at one shared scale, each centred in its cell
    rgb, al = cut('fall'); H, W = al.shape; S = 320; sheet = Image.new('RGBA', (S * 3, S * 3)); lab, n = ni.label(ni.binary_dilation(al > .3, iterations=9)); mid = ni.center_of_mass(al > .3, lab, range(1, n + 1)); group = np.zeros(n + 1, int)
    for i, (y, x) in enumerate(mid, 1): group[i] = 1 + min(2, int(y * 3 / H)) * 3 + min(2, int(x * 3 / W))
    owner = group[lab]
    for i in range(9):
        a = np.where(owner == i + 1, al, 0); ys, xs = np.nonzero(a > .3); im = Image.fromarray((np.dstack([rgb, a]) * 255).clip(0, 255).astype('uint8')).crop((int(xs.min()) - 2, int(ys.min()) - 2, int(xs.max()) + 3, int(ys.max()) + 3)); k = S / (W / 3) * .98; k = min(k, S * .98 / max(im.size))
        im = im.convert('RGBa').resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert('RGBA'); sheet.paste(im, (i % 3 * S + (S - im.width) // 2, i // 3 * S + (S - im.height) // 2))
    sheet.save(out / 'fall.webp', quality=88, method=6, exact=True); meta['fall'] = {'size': [S * 3, S * 3], 'cell': S}


def sky():
    # the koi on its own, then lantern, burst and six badges in one strip of square cells
    rgb, al = cut('sky'); H, W = al.shape; rows = spans((al > .3).sum(1) > 0, 14, 60); full = Image.fromarray((np.dstack([rgb, al]) * 255).clip(0, 255).astype('uint8'))
    y0, y1 = rows[0]; xs = np.flatnonzero((al[y0:y1] > .3).sum(0) > 0); koi = full.crop((int(xs[0]), y0, int(xs[-1]) + 1, y1)); koi.save(out / 'koi.webp', quality=88, method=6, exact=True)
    # the ridge riders land on: the first level line of bamboo behind the head
    ka = al[y0:y1, xs[0]:xs[-1] + 1] > .5; tops = np.where(ka.any(0), ka.argmax(0), 9999); mid = np.median(tops[int(ka.shape[1] * .3):int(ka.shape[1] * .7)]); on = np.flatnonzero(np.abs(tops - mid) < 7)
    meta['koi'] = {'size': list(koi.size), 'ridge': [int(on[0]), int(mid), int(on[-1])]}
    S = 256; sheet = Image.new('RGBA', (S * 4, S * 2)); cells = []
    items = [b for y in rows[1:] for b in boxes(al, y[0], y[1], 22, 60)]; items = items[:2] + items[3:9]      # the awning is not used
    for i, b in enumerate(items):
        im = full.crop(b); k = S * .94 / max(im.size); im = im.convert('RGBa').resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert('RGBA'); sheet.paste(im, (i % 4 * S + (S - im.width) // 2, i // 4 * S + (S - im.height) // 2))
    sheet.save(out / 'wonders.webp', quality=88, method=6, exact=True); meta['wonders'] = {'size': [S * 4, S * 2], 'count': len(items)}
    for i in range(6): sheet.crop(((i + 2) % 4 * S, (i + 2) // 4 * S, ((i + 2) % 4 + 1) * S, ((i + 2) // 4 + 1) * S)).resize((160, 160), Image.LANCZOS).save(out / f'badge-{i}.webp', quality=88, method=6)


def key():
    # the word Ride, lifted off its plaque: once as a texture for the sign (letters, blur), once for the page
    a = np.asarray(Image.open(src / 'key' / 'key.png').convert('RGB')).astype(float)[30:210, 300:1140]
    m = ni.binary_closing((a.min(2) > 150) & (a[..., 0] > 225)); lab, n = ni.label(m); size = ni.sum(m, lab, range(1, n + 1))
    m = np.isin(lab, [k + 1 for k in range(n) if size[k] > 400]); ys, xs = np.where(m); m = np.pad(m[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 70).astype(float)
    big = np.asarray(Image.fromarray((m * 255).astype('uint8')).resize((m.shape[1] * 2, m.shape[0] * 2), Image.BICUBIC)).astype(float) / 255
    ink = np.clip((ni.gaussian_filter(big, 2.6) - .5) * 3.2 + .5, 0, 1); glow = np.clip(ni.gaussian_filter(ink, 13) * .75 + ni.gaussian_filter(ink, 34) * .8, 0, 1)
    fade = np.minimum(np.minimum.outer(np.minimum(np.arange(ink.shape[0]), np.arange(ink.shape[0])[::-1]), np.full(ink.shape[1], 1e9)), np.minimum(np.arange(ink.shape[1]), np.arange(ink.shape[1])[::-1])[None]); glow *= np.clip(fade / 60, 0, 1)
    sign = Image.fromarray((np.dstack([ink, glow, ink * 0]) * 255).astype('uint8')); sign.resize((1024, round(1024 * ink.shape[0] / ink.shape[1])), Image.LANCZOS).save(out / 'ride-sign.webp', quality=92, method=6)
    page = ink[130:-130, 130:-130]; Image.fromarray(np.dstack([np.full_like(page, 255), np.full_like(page, 243), np.full_like(page, 223), page * 255]).astype('uint8')).resize((640, round(640 * page.shape[0] / page.shape[1])), Image.LANCZOS).save(out / 'ride.webp', quality=92, method=6)


jobs = {'key': key, 'trails': trails, 'fall': fall, 'sky': sky, 'neon': neon, 'tricks': tricks, 'title': title, 'bloom': lambda: grid('bloom', 6, 4, 192), 'ribbon': ribbon, 'town': lambda: strip('town'), 'town2': lambda: strip('town2'), 'far': lambda: strip('far', 9999), 'decks': decks, 'ship': ship,
        'clouds': lambda: strip('clouds', 14, 90, .75, False), 'folk': lambda: strip('folk', 4, 20, .6, False),
        'props': lambda: strip('props', 4, 20, .5, False), 'fore': lambda: strip('fore', 14, 60, .6, False),
        'logo': lambda: strip('logo', 40, 60, .55, False)}


needs = {'tricks': [('roll', 'roll.png'), ('yaw', 'yaw.png')], 'title': [('word', 'a.png')]}


def run(k):
    before = json.dumps(meta, sort_keys=True); old = json.loads(before)
    jobs[k]()
    return k, {n: v for n, v in meta.items() if old.get(n) != v}


if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    todo = [k for k in jobs if (not only or k in only) and all((src / d / f).exists() for d, f in needs.get(k, [(k, f'{k}.png')]))]
    # One asset per process. Tricks are matched to the finished ship and the title borrows a finished blossom, so both wait.
    late = ('tricks', 'title')
    for batch in ([k for k in todo if k not in late], [k for k in todo if k in late]):
        with ProcessPoolExecutor(4) as pool:
            for k, v in pool.map(run, batch):
                meta.update(v)
                print(k, json.dumps(v)[:300])
    meta_path.write_text(json.dumps(meta, indent=1))
