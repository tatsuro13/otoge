"""Prepare continuous beds and four short stereo pad voices per game song."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from backing import SR, read, write


def remove_kit(audio, drums, sections):
    # Crossfade the drums just ahead of each section and reserve space for the pads.
    fade = round(.055 * SR)
    mask = np.zeros(len(audio), dtype=np.float32)
    for section, following in zip(sections, sections[1:]):
        start, stop = [round(row['time'] * SR) for row in (section, following)]
        current, nxt = float(section['role'] != 'keys'), float(following['role'] != 'keys')
        mask[start:stop-fade] = current
        mask[stop-fade:stop] = np.linspace(current, nxt, fade)
    return (audio - drums * mask[:, None]) * (1 - .12*mask[:, None])


def strike(drums, track, bar, pulse, delay, length):
    at = track['origin'] + (16 * bar + pulse) * track['step'] + delay / 1000
    i = round(at * SR)
    voice = np.zeros((SR // 2, 2))
    n = round(SR * length)
    voice[:n] = drums[i:i+n]
    voice[:n] *= np.minimum(1, np.linspace(12,0,n))[:,None]
    return voice / max(.01,np.max(abs(voice)))


def render(root, track, drums):
    name = track['id']
    base = read(root / (name + '-base.mp3'))
    kit = make_kit(name, track, drums)
    bed = remove_kit(base, drums, track['sections'])
    write(root / (name + '-backing.mp3'), bed)
    write(root / (name + '-kit.mp3'), kit)
    print(name, 'pad rms (first 80ms)', [round(float(np.std(x[:3528])),3)
                                        for x in np.split(kit,4)], flush=True)


def charts():
    # Share section boundaries with the chart and the stage display.
    js = """const {tracks,sectionTimes,beatDuration} = require('./tracks.js');
    console.log(JSON.stringify(tracks.map(t=>({...t, step:beatDuration(t)/4, sections:sectionTimes(t)}))))"""
    return json.loads(subprocess.check_output(
        ['node','-e',js], cwd=Path(__file__).resolve().parent.parent
    ))


# Bar, subdivision, transient offset (ms), tail length (s). Isolated attacks
# from this particular recording, before subtracting the kit from the bed.
CUTS = {
    'summer': [(5,4,0,.304), (5,8,17,.114), (5,7,0,.085)],
    'night': [(17,0,1,.238), (17,4,0,.143), (17,6,30,.103)],
    'lemon': [(9,8,0,.203), (18,4,8,.135), (9,10,1,.097)],
}


def make_kit(name, track, drums):
    kick, snare, hat = [strike(drums, track, *cut) for cut in CUTS[name]]
    # Reinforce low attacks on small speakers and give the fourth pad a
    # distinct hand clap with three short, slightly staggered bursts.
    t = np.arange(SR // 2)[:,None] / SR
    attack = np.minimum(1, t*2500)
    kick = kick * .42 + .17 * np.sin(2*np.pi*(69*t+1.34*(1-np.exp(-57*t)))) * np.exp(-t*20)
    snare = snare * .47 + .128 * np.sin(2*np.pi*184*t) * np.exp(-t*28)
    if name == 'night':
        kick *= 1.24
        snare *= 1.12
    hat = hat * (.42 if name == 'summer' else .31)
    noise = np.random.default_rng(track['source']).normal(size=hat.shape)
    noise = np.diff(noise, axis=0, prepend=0)
    claps = np.zeros_like(t)
    for delay in [0,.009,.021]:
        claps += np.where(t >= delay, np.exp(-165 * (t - delay)), 0)
    clap = .12 * snare + .175 * np.tanh(noise*.74) * (claps + .65*np.exp(-t*21))
    return np.concatenate([attack * x for x in [kick, snare, hat, clap]])


if __name__ == '__main__':
    from separate import get_model, separate, torch
    directory = Path(sys.argv[1])
    torch.set_num_threads(5)
    model = get_model('htdemucs').eval()
    for song in charts():
        _, kit, _ = separate(model, directory / (song['id']+'-base.mp3'))
        render(directory, song, kit.T)
