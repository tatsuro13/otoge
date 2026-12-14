"""Offline preparation only. Split the permitted game edits into two matched stereo parts."""
import subprocess
import sys
from pathlib import Path

import numpy as np
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

SR = 44100
# First beat and quarter-note tempo for the optional quiet count in unaccompanied bars.
SONGS = {"summer": (0.026, 175), "night": (1.36, 90), "lemon": (0.987, 125)}


def separate(model, path):
    data = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR), "-f", "f32le", "pipe:1"
    ])
    mix = torch.from_numpy(np.frombuffer(data, "<f4").reshape(-1, 2).T.copy())
    ref = mix.mean(0)
    scale, bias = ref.std(), ref.mean()
    with torch.no_grad():
        parts = apply_model(model, ((mix - bias) / scale)[None], device="cpu",
                            shifts=0, split=True, overlap=0.25, progress=True)[0] * scale
    stems = dict(zip(model.sources, parts))
    return mix.numpy(), stems["drums"].numpy(), stems["bass"].numpy()


def clean(samples, floor, open_level):
    # Suppress faint pitched spill during rests on the rhythm tracks.
    size = SR // 50
    n = samples.shape[1] // size
    frames = samples[:, :n * size].reshape(2, n, size)
    power = (frames ** 2).mean(axis=(0, 2))
    env = np.sqrt(np.convolve(power, [0.15, 0.7, 0.15], mode="same"))
    gain = np.clip((env - floor) / (open_level - floor), 0, 1)
    gain = gain * gain * (3 - 2 * gain)
    return samples * np.interp(np.arange(samples.shape[1]),
                               (np.arange(n) + 0.5) * size, gain).astype(np.float32)


def pulse(beat, backing, drums):
    # Take a short, unpitched hi-hat tick from this track for otherwise silent intros.
    origin, bpm = beat
    size = int(SR * 0.062)
    high = np.diff(drums.mean(axis=0), n=2)
    i = np.argmax(np.abs(high))
    start = min(max(0, i - 160), len(high) - size)
    tick = high[start:start + size].copy()
    tick *= np.minimum(1, np.arange(size) / 100) * np.linspace(1, 0, size) ** 2
    tick *= min(0.145 / max(1e-5, abs(tick).max()), 0.024 / max(1e-5, (tick ** 2).mean() ** .5))
    interval = SR * 60 / bpm
    for j in range(int((backing.shape[1] - SR) / interval)):
        at = int(origin * SR + j * interval)
        window = backing[:, max(0, at - SR // 4):at + SR // 4]
        if window.shape[1] and (window ** 2).mean() < .013 ** 2 and at + size <= backing.shape[1]:
            backing[:, at:at + size] += tick * (1 if j % 2 == 0 else .62)


def write(path, audio, bitrate):
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-ar", str(SR), "-ac", "2", "-f", "f32le",
        "-i", "pipe:0", "-codec:a", "libmp3lame", "-b:a", bitrate, str(path)
    ], input=audio.T.astype("<f4").tobytes(), check=True)


def render(folder, name, mix, drums, bass):
    backing = clean(drums, .008, .032) + clean(bass, .005, .022)
    # Preserve the recording's dynamics and stereo image when both parts are played.
    melody = mix - backing
    pulse(SONGS[name], backing, drums)
    peak = max(1, np.abs(backing).max(), np.abs(melody).max())
    print(name, mix.shape, "peak", peak, flush=True)
    write(folder / (name + "-rhythm.mp3"), backing / peak, "128k")
    write(folder / (name + "-melody.mp3"), melody / peak, "192k")


if __name__ == "__main__":
    root = Path(sys.argv[1])
    torch.set_num_threads(4)
    model = get_model("htdemucs").eval()
    for name in SONGS:
        render(root, name, *separate(model, root / (name + "-game.mp3")))
