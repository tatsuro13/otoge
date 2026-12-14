"""Render the always-on game audio from the two separated stereo parts."""
from pathlib import Path
import subprocess
import sys

import numpy as np

SR = 44100
# First downbeat, quarter-note tempo and end of the last bar.
SONGS = {"summer": (.026, 175, 126.20), "night": (1.36, 90, 193.36), "lemon": (.987, 125, 93.15)}


def chord_part(name, instruments):
    """Recover the lower guitar/keyboard voices without replaying the high lead."""
    # Overlap-add with a soft transition between the chord and lead registers.
    size = 4096
    step = size // 2
    freqs = np.fft.rfftfreq(size, 1 / SR)
    edge = {"summer": 316, "night": 349, "lemon": 374}[name]
    gain = np.clip((edge + 44 - freqs) / 82, 0, 1)
    gain *= np.clip((freqs - 51) / 45, 0, 1)
    win = np.hanning(size)[:, None]
    # Only the accompaniment is processed. The automatic part contains no
    # pre-scheduled key sounds, irrespective of the selected difficulty.
    padded = np.pad(instruments, ((step, size), (0, 0)))
    out = np.zeros_like(padded)
    for i in range(0, len(padded) - size + 1, step):
        spectrum = np.fft.rfft(padded[i:i+size] * win, axis=0)
        out[i:i+size] += np.fft.irfft(spectrum * gain[:, None], axis=0)
    chords = out[step:step+len(instruments)]
    # Put a little pick definition back into the remaining lower voices.
    return chords + .075 * np.tanh(8 * chords)


def envelope(audio, block=SR // 4):
    n = len(audio) // block
    rms = (audio[:n*block].reshape(n, block, 2) ** 2).mean(axis=(1, 2))
    return np.sqrt(np.convolve(np.pad(rms, 2, mode='edge'), [.08,.22,.4,.22,.08], mode='valid'))


def levels(gains, n):
    positions = (np.arange(len(gains)) + .5) * (SR // 4)
    return np.interp(np.arange(n), positions, gains).astype(np.float32)[:, None]


def guide(name, audio, quiet):
    """Supply a soft countable groove during the pickups and drum breaks."""
    origin, bpm, last = SONGS[name]
    beat = 60 / bpm
    rng = np.random.default_rng(133)
    t = np.arange(round(SR * .21)) / SR
    noise = rng.normal(size=len(t))
    brush = np.diff(noise, prepend=0) * np.exp(-t * 54)
    tap = np.sin(2*np.pi*(670*t + .13*(1-np.exp(-t*170)))) * np.exp(-t*95)
    kick = np.sin(2*np.pi*(61*t + 1.08*(1-np.exp(-t*55)))) * np.exp(-t*24)
    fade = np.minimum(1, t * 1700) * np.minimum(1, (t[-1] - t) * 50)
    for sub in range(-round(origin / beat) * 2, round(2 * (last - origin) / beat)+1):
        at = max(0, round((origin + sub * beat / 2) * SR))
        level = quiet[min(len(quiet)-1, round(at * 4 / SR))]
        if sub < 0 or at < SR*.55:
            level = 1
        if level == 0:
            continue
        if sub % 2:
            tick = .027 * brush
        elif sub % 4:
            tick = .152 * tap + .057 * brush + .065 * kick
        else:
            tick = .081 * tap + .033 * brush + .24 * kick
        audio[at:at+len(t)] += (level * tick * fade)[:, None]


def comp(name, audio, sparse):
    """Soft, sustained voicings under the quiet breaks of the two guitar tracks."""
    if name == 'lemon':
        return
    origin, bpm, last = SONGS[name]
    beat = 60 / bpm
    half_bar = beat * (4 if name == 'summer' else 2)
    # Chords change on the half bar. Summer's main riff starts on a pickup.
    if name == 'summer':
        progression = [(54, 57, 62), (55, 59, 66), (52, 57, 61), (54, 57, 62)]
        changes = []
        for bar, count in [(0, 8), (20, 8), (42, 8)]:
            for i in range(count):
                changes.append((bar * 2 + .5 + i, progression[i % 4]))
        for bar in (19, 41):
            changes += [(bar * 2, (55, 59, 66)), (bar * 2 + 1, (52, 58, 62))]
    else:
        progression = [(53, 57, 62), (52, 55, 61), (53, 60, 64), (53, 59, 62),
                       (53, 57, 62), (52, 55, 61), (53, 60, 64), (52, 58, 62)]
        changes = [(i, progression[i % 8]) for i in range(144)]
    t = np.arange(int((half_bar + .38) * SR)) / SR
    env = (1-np.exp(-t*135)) * np.exp(-t*1.65) * np.exp(-np.maximum(0, t-half_bar)*16)
    for index, voicing in changes:
        pos = int((origin + index*half_bar) * SR)
        amount = sparse[round(pos*4/SR)]
        if amount <= .08 or pos / SR >= last:
            continue
        for k, pitch in enumerate(voicing):
            at = pos + round(.012*k*SR)
            freq = 440 * 2 ** ((pitch-69)/12)
            for channel in (0,1):
                phase = 2*np.pi*freq*t*(1 + (channel-.5)*.003)
                voice = np.sin(phase + .35*np.sin(2*phase)*np.exp(-t*4))
                bell = np.sin(phase*2.003) + .34*np.sin(phase*3.01)
                pan = 1 + .25*(k-1)*(2*channel-1)
                sample = (voice + .42*bell*np.exp(-t*3)) * env * amount * pan * .051
                dest = audio[at:at+len(t),channel]
                dest += sample[:len(dest)]


def mix(name, rhythm, instruments):
    bed = chord_part(name, instruments)
    drum_level = envelope(rhythm)
    sparse = np.clip((.082 - drum_level) / .064, 0, 1)
    # Smooth gain over about a bar. Keep the contrast of intros and full beats.
    gain = np.clip((.070 + .015 * sparse) / np.maximum(.001, envelope(bed)), .67, 1.55)
    gain = np.convolve(np.pad(gain, 4, mode='edge'), np.ones(9)/9, mode='valid')
    backing = rhythm * .84 + bed * levels(gain, len(bed))
    comp(name, backing, sparse)
    guide(name, backing, sparse)
    # Leave headroom for overlapping player notes, even at full master volume.
    return .72 * np.tanh(backing / .79)


def write(path, audio):
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-ar", str(SR), "-ac", "2", "-f", "f32le",
        "-i", "pipe:0", "-codec:a", "libmp3lame", "-b:a", "192k", str(path)
    ], input=audio.astype("<f4").tobytes(), check=True)


def read(path):
    raw = subprocess.check_output([
        'ffmpeg', '-v', 'error', '-i', str(path), '-ar', str(SR), '-ac', '2', '-f', 'f32le', 'pipe:1'
    ])
    return np.frombuffer(raw, '<f4').reshape(-1, 2)


if __name__ == '__main__':
    root = Path(sys.argv[1])
    for song in SONGS:
        parts = [read(root / (song+'-'+part+'.mp3')) for part in ['rhythm', 'melody']]
        write(root / (song+'-base.mp3'), mix(song, *parts))
