#!/usr/bin/env python3
"""Exports the pixel art of hooks/art.ts as still layers for the GNOME extension.

Every layer is the full strip (454 x 72 drawing units, shown at 681 x 108), so
the extension can stack them at one origin and animate each one on its own.
Run from the repo root:  python3 gnome/tools/make-assets.py
"""
import os

WIDTH, HEIGHT = 454, 72
SHOWN_W, SHOWN_H = 681, 108
PIXEL, GROUND = 3, 66

CRITTER = ['..BBBBBBBB..', '..BEBBBBEB..', '..BEBBBBEB..', 'BBBBBBBBBBBB',
           'BBBBBBBBBBBB', '..BBBBBBBB..', '..B.B..B.B..', '..B.B..B.B..']
MASTER = ['..HHHH..', '..HHHH..', '.HRRRRH.', '.WWWWWW.', '.WKWWKW.', '.WWKKWW.',
          '..CCCC..', '.CCYYCC.', '.CCYYCC.', '.CCYYCC.', '.WW..WW.', '.WW..WW.']
COLORS = {'B': '#D97757', 'E': '#2A1A14', 'H': '#2E2A33', 'R': '#D8402F',
          'W': '#F6F1E7', 'K': '#2E2A33', 'C': '#E0452F', 'Y': '#FFD84A'}

CRITTER_W, CRITTER_H = 12 * 3, len(CRITTER) * 3
CRITTER_X, CRITTER_Y = 118, GROUND - len(CRITTER) * PIXEL
MASTER_X, MASTER_Y = WIDTH - 26 - 8 * PIXEL, GROUND - len(MASTER) * PIXEL
HAND_X, HAND_Y = MASTER_X + 1, MASTER_Y + 8 * PIXEL
HIT_X, HIT_Y = CRITTER_X + CRITTER_W + 4, CRITTER_Y + 6

WHIP = 'fill="none" stroke="#B98A4E" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision"'
RESTING = f'M{HAND_X} {HAND_Y} q-6 13 -18 14 q-12 1 -22 -3 q-8 -3 -14 1'


def sprite(rows, x, y):
    out = ''
    for r, row in enumerate(rows):
        c = 0
        while c < len(row):
            key, end = row[c], c
            while end < len(row) and row[end] == key:
                end += 1
            if key != '.':
                out += f'<rect x="{x + c * PIXEL}" y="{y + r * PIXEL}" width="{(end - c) * PIXEL}" height="{PIXEL}" fill="{COLORS[key]}"/>'
            c = end
    return out


def bubble(text, tail_x, bottom, color, anchor):
    width, height = len(text) * 6.6 + 14, 16
    left = max(2, tail_x - 12) if anchor == 'start' else min(WIDTH - 2 - width, tail_x - width + 12)
    top = bottom - height - 4
    return (f'<g filter="url(#edge)"><rect x="{left}" y="{top}" width="{width}" height="{height}" rx="3" fill="#FFFFFF"/>'
            f'<path d="M{tail_x - 3} {top + height - 0.5} h6 l-3 4 z" fill="#FFFFFF"/></g>'
            f'<text x="{left + width / 2}" y="{top + 11.5}" text-anchor="middle" font-family="Menlo, Monaco, \'Courier New\', monospace" '
            f'font-size="10" font-weight="700" fill="{color}">{text}</text>')


def svg(body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{SHOWN_W}" height="{SHOWN_H}" viewBox="0 0 {WIDTH} {HEIGHT}" shape-rendering="crispEdges">'
            '<defs><filter id="edge" x="-10%" y="-20%" width="120%" height="140%">'
            '<feMorphology in="SourceAlpha" operator="dilate" radius="1" result="grown"/>'
            '<feFlood flood-color="#2E2A33" flood-opacity="0.6"/>'
            '<feComposite in2="grown" operator="in" result="rim"/>'
            '<feMerge><feMergeNode in="rim"/><feMergeNode in="SourceGraphic"/></feMerge>'
            '</filter></defs>' + body + '</svg>\n')


lash_len = round(HAND_X - HIT_X + 80)
LAYERS = {
    'critter': f'<g filter="url(#edge)">{sprite(CRITTER, CRITTER_X, CRITTER_Y)}</g>',
    'critter-flash': f'<rect x="{CRITTER_X}" y="{CRITTER_Y}" width="{CRITTER_W}" height="{CRITTER_H}" fill="#FFFFFF" opacity="0.75"/>',
    'master': f'<g filter="url(#edge)">{sprite(MASTER, MASTER_X, MASTER_Y)}</g>',
    'whip-rest': f'<path {WHIP} d="{RESTING}"/>',
    'whip-twitch': f'<path {WHIP} d="M{HAND_X} {HAND_Y} q-6 13 -18 14 q-12 1 -22 -3 q-8 -3 -14 -3"/>',
    'whip-windup': f'<path {WHIP} d="M{HAND_X} {HAND_Y - 6} c-4 -22 -4 -40 8 -44 c12 -4 16 14 8 26 c-8 12 -22 2 -16 -14 c5 -13 20 -18 30 -10"/>',
    'whip-lash': f'<path {WHIP} d="M{HAND_X} {HAND_Y - 8} C{HAND_X - 120} {HAND_Y - 46} {HIT_X + 200} {HIT_Y - 34} {HIT_X} {HIT_Y}"/>',
    'bubble-faster': bubble('FASTER!', MASTER_X + 12, MASTER_Y - 2, '#B5301F', 'end'),
    'bubble-okay': bubble('OKAY OKAY OKAY', CRITTER_X + 18, CRITTER_Y - 9, '#C8551F', 'end'),
    'bubble-clap': bubble('CLAP TO WHIP', MASTER_X + 12, MASTER_Y - 2, '#B5301F', 'end'),
    'crack-word': (f'<text x="{HIT_X + 14}" y="{HIT_Y - 2}" transform="rotate(-8 {HIT_X + 14} {HIT_Y - 2})" '
                   'font-family="\'Arial Black\', \'Helvetica Neue\', Arial, sans-serif" font-size="21" font-weight="900" font-style="italic" '
                   'fill="#FFD84A" stroke="#5A3A00" stroke-width="3" paint-order="stroke" stroke-linejoin="round" '
                   'shape-rendering="geometricPrecision">CRACK!</text>'),
}

# Where the extension needs to know things, in drawing units.
GEOMETRY = {
    'WIDTH': WIDTH, 'HEIGHT': HEIGHT, 'SHOWN_W': SHOWN_W, 'SHOWN_H': SHOWN_H,
    'HAND_X': HAND_X, 'HAND_Y': HAND_Y, 'HIT_X': HIT_X, 'HIT_Y': HIT_Y,
    'CRITTER_X': CRITTER_X, 'CRITTER_Y': CRITTER_Y,
}

import shutil, subprocess

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', 'whip-code@luohoa97.github.io', 'art')
os.makedirs(out, exist_ok=True)
for name, body in LAYERS.items():
    with open(os.path.join(out, f'{name}.svg'), 'w') as f:
        f.write(svg(body))
# The extension shows PNGs drawn at twice the size (sharp on HiDPI screens), so it
# does not depend on an SVG image loader and the bubble text looks the same everywhere.
rsvg = shutil.which('rsvg-convert')
if not rsvg:
    raise SystemExit('needs rsvg-convert (librsvg2-bin / librsvg2-tools) to draw the PNGs')
for name in LAYERS:
    svg_path = os.path.join(out, f'{name}.svg')
    subprocess.run([rsvg, '-w', str(SHOWN_W * 2), '-h', str(SHOWN_H * 2), svg_path,
                    '-o', os.path.join(out, f'{name}.png')], check=True)
    os.remove(svg_path)
with open(os.path.join(out, 'geometry.js'), 'w') as f:
    f.write('// Made by gnome/tools/make-assets.py from the numbers in hooks/art.ts.\n')
    f.write('export const G = ' + repr(GEOMETRY).replace("'", '') + ';\n')
print('wrote', len(LAYERS), 'layers to', os.path.normpath(out))
