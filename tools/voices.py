"""Build the offline stereo keyboard bank from FreePats and VCSL (CC0)."""
import base64
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote

import numpy as np


GUITAR = 'freepats/electric-guitar-FSBS-clean/192cf0d9bf2c4ba6ead8e3524ba3f78818e4fe91/samples/bridge'
VCSL = 'sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/'
PIANO = VCSL + 'Chordophones/Zithers/Grand Piano, Steinway B/NoSus'
HARP = VCSL + 'Chordophones/Composite Chordophones/Concert Harp'
MARIMBA = VCSL + 'Idiophones/Struck Idiophones/Marimba'
RATE = 24000
FRAMES = RATE * 2
TIME = np.arange(FRAMES) / RATE


def read(folder, name):
    path = cache / name
    if not path.exists():
        url = 'https://raw.githubusercontent.com/' + quote(folder + '/' + name)
        subprocess.run(['curl', '-fsSL', '--retry', '2', '--remove-on-error',
                        '-o', str(path), url], check=True)
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path),
                                    '-t', '3', '-ar', str(RATE), '-ac', '2', '-f', 'f32le', '-'])
    return np.frombuffer(data, dtype='<f4').reshape(-1, 2)


def rms(x):
    return np.sqrt(np.mean(x ** 2))


def take(folder, name, root, target):
    x = read(folder, name)
    # Remove mic rumble and the sharp resonances of the bridge pickup.
    freq = np.fft.rfftfreq(len(x), 1 / RATE)
    cut = 1 / np.sqrt(1 + (140 / np.maximum(freq, 1)) ** 6)
    if folder == GUITAR:
        cut /= np.sqrt(1 + (freq / 1670) ** 4)
    elif folder == PIANO:
        cut *= 1 - .24 * freq ** 2 / (freq ** 2 + 1250 ** 2)
    cut /= np.sqrt(1 + (freq / 7600) ** 8)
    x = np.fft.irfft(np.fft.rfft(x, axis=0) * cut[:, None], n=len(x), axis=0)
    # Center the instrument even when the original mic pair is out of phase.
    if np.corrcoef(x[:4800].T)[0, 1] < 0:
        x[:, 1] *= -1
    x = .5 * x + .5 * x.mean(axis=1, keepdims=True)
    peak = np.max(abs(x), axis=1)
    start = max(0, np.argmax(peak > .24 * peak.max()) - 15)
    x = x[start:]
    # Tune the fundamental (the harp is slightly flat), then transpose layers.
    hz = 440 * 2 ** ((root - 69) / 12)
    window = x[600:10800].mean(axis=1)
    spec = abs(np.fft.rfft(window * np.hanning(len(window)), n=RATE * 8))
    low, high = round(hz * 7.85), round(hz * 8.15)
    measured = (low + np.argmax(spec[low:high])) / 8
    indices = np.arange(FRAMES) * (440 * 2 ** ((target - 69) / 12) / measured)
    y = np.stack([np.interp(indices, np.arange(len(c)), c, right=0) for c in x.T], axis=1)
    return y / rms(y[:2400])


def render(x, wet, decay):
    # Short, decorrelated early reflections and a dark tail. Bake them into
    # each sample so the live signal path has no extra latency.
    x *= np.exp(-decay * TIME[:, None])
    dry = np.fft.rfft(x.mean(axis=1), n=FRAMES * 2)
    rng = np.random.default_rng(404)
    for channel in range(2):
        room = rng.normal(size=FRAMES) * np.exp(-10 * TIME)
        room[:round(RATE * .017)] = 0
        room = np.convolve(room, [.25, .5, .25], mode='same')
        room /= np.linalg.norm(room)
        x[:, channel] += wet * np.fft.irfft(dry * np.fft.rfft(room, n=FRAMES * 2))[:FRAMES]
    x *= np.clip(np.minimum(TIME / .0005, (2 - TIME) / .16), 0, 1)[:, None]
    x *= .149 / rms(x[:2600])
    # Round just the loudest transients without clipping chord attacks.
    x = x / (1 + (x / .45) ** 6) ** (1 / 6)
    return base64.b64encode(np.round(x * 32767).astype('<i2')).decode('ascii')


def build():
    guitar, piano, harp = {}, {}, {}
    # Pick takes with a clear fundamental across the string, especially G4.
    picks = {67: (4, 2), 80: (1, 4), 82: (4, 2)}
    for key, note in [(59, 'B3'), (61, 'C#4'), (64, 'E4'), (67, 'G4'), (71, 'B4'),
                      (74, 'D5'), (77, 'F5'), (80, 'G#5'), (82, 'A#5')]:
        string = 5 if key < 64 else 6
        takes = [take(GUITAR, f'{note}_s{string}_0{i}.flac', key, key)
                 for i in picks.get(key, (1, 2))]
        # Keep the pick in front and tuck a second performance to the sides.
        x = takes[0]
        x[293:] += takes[1][:-293] * [.09, .32]
        guitar[key] = render(x, .16, 1.48)
    for key, note in [(58, 'A#3'), (60, 'C4'), (62, 'D4'), (64, 'E4'), (66, 'F#4'),
                      (68, 'G#4'), (70, 'A#4'), (72, 'C5'), (74, 'D5'), (78, 'F#5'), (82, 'A#5')]:
        x = take(PIANO, f'JHPiano_NoSus_Close_{note}_vl3_rr1.wav', key, key)
        piano[key] = render(x, .165, .54)
    # Marimba filenames use C3 for middle C. Only layer the mallet attack.
    mallets = {65: 'F3', 72: 'C4', 79: 'G4', 83: 'B4'}
    for key, note in [(59, 'B3'), (62, 'D4'), (65, 'F4'), (69, 'A4'), (72, 'C5'),
                      (76, 'E5'), (79, 'G5'), (83, 'B5')]:
        x = take(HARP, f'KSHarp_{note}_mf1.wav', key, key)
        # Keep the upper string harmonics of a firmer pluck for definition.
        attack = take(HARP, f'KSHarp_{note}_f1.wav', key, key)
        freq = np.fft.rfftfreq(FRAMES, 1 / RATE)
        bright = freq ** 4 / (freq ** 4 + 1200 ** 4)
        x += .42 * np.fft.irfft(np.fft.rfft(attack, axis=0) * bright[:, None], axis=0)
        root = min(mallets, key=lambda k: abs(key-k))
        hit = take(MARIMBA, f'Marimba_hit_Outrigger_{mallets[root]}_med_01.wav', root, key)
        if np.sum(x[:1800] * hit[:1800]) < 0:
            hit *= -1
        x += .4 * hit * np.exp(-TIME[:, None] * 13)
        harp[key] = render(x, .175, .75)
    return dict(rate=RATE, guitar=guitar, piano=piano, harp=harp)


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    path = Path(__file__).resolve().parents[1] / 'music' / 'voices.js'
    path.write_text('// CC0, FreePats and VCSL. Generated with tools/voices.py.\n'
                    'const instrumentSamples = ' + json.dumps(build(), indent=2) +
                    ";\nif (typeof module !== 'undefined') module.exports = instrumentSamples;\n")
