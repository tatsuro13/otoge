# OTOGE RM–04

A four-pad rhythm game for the browser. Play the melody, take over the drums, then split the two parts between your hands. Each hit plays a note in the song. Miss one and the backing track carries on without it.

**3 songs by [Sharou (しゃろう)](https://www.youtube.com/channel/UCfjca6Z_wpyinTqHdIYJ49Q) · 9 charts · Keyboard and touch · Offline play**

![SUMMER TRIANGLE on Hard with a 150-note combo, drums on D and F, and melody on J and K](docs/screenshots/mix.png)

[Play locally](#play-locally) · [Controls](#controls) · [Tracklist](#tracklist) · [Deploy to Cloudflare](#deploy-to-cloudflare) · [Development](#development)

## Play locally

Download the project, keep the folders together, and open `index.html` in a desktop browser. The game includes all the audio, artwork, and fonts it needs to run offline.

For local development, run `npm run dev` from the project root and open [localhost on port 5173](http://127.0.0.1:5173/). Set `PORT` to use a different port. The game, local server, tests, and static build require no package installation. The Node.js scripts have been tested with Node.js 24.

## Controls

1. Click the cover to open the track list, or use **←** and **→** to switch songs. Choose **Easy**, **Normal**, or **Hard**. Try the four pads to hear the selected instrument before you start.
2. Press **Space** or **Start**. When a note reaches the orange line, press **D F J K** from left to right. On a touchscreen, tap the pads or the lanes themselves.
3. Hold striped notes to the end. Hit notes that line up horizontally together. Each successful note adds to your combo. A miss resets it.
4. Press **Space** to pause or resume. Switching tabs pauses the game automatically.

The display announces the next part four beats ahead. Rounded gold notes are drum hits. Rectangular notes carry the melody.

| Part | D | F | J | K |
| --- | --- | --- | --- | --- |
| **Melody** | Melody | Melody | Melody | Melody |
| **Drums** | Kick | Snare | Hi-hat | Clap |
| **Mix** | Kick | Snare | Melody | Melody |

During **Drums**, the backing track takes over the melody. Start with **Easy** for a groove built around the kick and snare. On **Hard**, some **Mix** passages pair a drum hit with a melody note on the same beat.

<p align="center">
  <a href="docs/screenshots/song-select.png"><img src="docs/screenshots/song-select.png" width="75%" alt="Song selection on desktop with Honey Lemon ready to play on Normal"></a>
  <a href="docs/screenshots/drums-mobile.png"><img src="docs/screenshots/drums-mobile.png" width="23%" alt="Portrait view of the drum section in 2:23 AM with a 50-note combo"></a>
</p>

### Sound and timing

The settings menu is in Japanese. Use the sliders icon to open it, including during a pause.

| Setting | What it changes |
| --- | --- |
| 音量 · Master volume | Adjusts the entire mix. The volume knob does the same thing. |
| 演奏音量 · Player volume | Adjusts the notes you play. Set it to 0% to hear the backing alone. |
| メロディの音色 · Instrument | Tap guitar, piano, or harp to compare the same pitch. The game remembers your choice for each song. |
| ノーツ速度 · Note speed | Changes how fast notes move down the screen while the song stays at its original tempo. |
| 判定タイミング · Timing offset | Positive values delay the notes and the hit window. If the sound itself arrives late, try wired headphones or built-in speakers. |
| エフェクトを控えめにする · Reduced effects | Reduces flashes and particles. |

Your browser saves best scores by song and difficulty. Scores and settings can differ between a local file, a local server, and a hosted copy.

## Tracklist

The difficulty columns show how many notes you play. Each title links to the original recording on OpenTracks, formerly DOVA-SYNDROME.

| Song by Sharou | BPM | Easy | Normal | Hard | Default instrument |
| --- | ---: | ---: | ---: | ---: | --- |
| [SUMMER TRIANGLE](https://opentracks.com/bgm/detail/12983) | 175 | 177 | 264 | 460 | Clean electric guitar |
| [2:23 AM](https://opentracks.com/bgm/detail/13494) | 90 | 273 | 473 | 808 | Grand piano |
| [しゅわしゅわハニーレモン350ml](https://opentracks.com/bgm/detail/14621) | 125 | 161 | 302 | 491 | Harp with a marimba attack |

### Music and asset credits

**Please do not extract the bundled songs for other uses or redistribute them as audio assets.** The game uses converted versions of Sharou’s recordings. For another project, get the music from the original track pages and follow the [OpenTracks audio license](https://opentracks.com/help/articles/license/) and [terms for games](https://opentracks.com/help/articles/game_trpg/).

The melody instruments use CC0 recordings from [FreePats Electric Guitar FSBS Clean](https://github.com/freepats/electric-guitar-FSBS-clean) and the [Versilian Community Sample Library](https://github.com/sgossner/VCSL) (Steinway B, concert harp, and marimba). The cover art and pixel graphics were made for OTOGE. The repository includes the font licenses for [Archivo](fonts/archivo-LICENSE.txt) and [IBM Plex Mono](fonts/plex-LICENSE.txt).

## Deploy to Cloudflare

Connect the Git repository to **one** of the following services. Use the repository root as the project root and select the branch you want to publish.

| Setting | [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) | [Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/) |
| --- | --- | --- |
| Project | Worker named `otoge-rm-04` | Static site, framework preset **None** |
| Build command | `npm run build` | `npm run build` |
| Publish | Deploy command `npx wrangler deploy` | Build output directory `dist` |

For [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), the Worker name must match `name` in [wrangler.jsonc](wrangler.jsonc). If you rename the Worker, update that file too. For Pages, set the output directory in the dashboard.

The build recreates `dist/` with the game, audio, artwork, fonts, and font licenses. Publish only `dist/` so the README, screenshots, tests, and audio preparation tools stay out of the deployed site.

The build needs the four packaged game files in `music/`. Keep the original recordings and separate audio tracks outside the repository. Git ignores the generated `dist/` directory.

## Development

Run `npm test` to check all nine charts, scoring, holds, chords, part changes, instrument switching, and the separation between player notes and backing audio. Run `npm run build` to produce the static site.

- [score.js](score.js) stores the lead sheets. Uppercase notes form the main line. Lowercase passing notes and the second pitch after `/` appear on Hard. A dot marks a rest and a dash extends the preceding note.
- [tracks.js](tracks.js) assigns parts, drum patterns, and lanes. [accents.js](accents.js) supplies timing and dynamics measured from the recordings.
- [audio.js](audio.js) prepares the backing and playable sounds. Each press starts an independent voice. Fast runs have shorter tails, while phrase endings ring out.
- [engine.js](engine.js) handles timing and scoring. [display.js](display.js) draws the lanes and effects. [game.js](game.js) handles input, settings, and screen transitions.

<details>
<summary>How the audio was prepared and how to rebuild it</summary>

The prebuilt audio ships with the game. These steps are optional and run separately from the Cloudflare build.

### Melody instruments

With Python 3.11, NumPy 1.26.4, FFmpeg, and curl available, run `python tools/voices.py ../otoge-samples`. The script downloads the instrument recordings, adjusts their tuning, levels, and ambience, and writes 24 kHz, 16-bit stereo samples to `music/voices.js`.

### Backing tracks and drums

Demucs separates drums and bass from the stereo recordings. The backing also includes lower guitar and keyboard parts, with timing cues and chords added in sparse passages. The game uses drum hits cut from each track and a layered clap. Some of the original lead can bleed through the separation. The playable melody was transcribed and adapted to fit four pads.

Use Python 3.11, Demucs 4.0.1, PyTorch and torchaudio 2.6.0, NumPy 1.26.4, FFmpeg, and Node.js. Put the permitted game edits in a separate directory outside the repository as `summer-game.mp3`, `night-game.mp3`, and `lemon-game.mp3`. Run these commands from the repository root, replacing `../otoge-audio` with that directory.

```sh
python tools/separate.py ../otoge-audio
node tools/analyze.cjs ../otoge-audio
python tools/backing.py ../otoge-audio
python tools/kit.py ../otoge-audio
node tools/pack.cjs ../otoge-audio
```

The analysis step updates `accents.js`. Edit the melody by hand in `score.js`. If you only change the boundaries between parts, rerun the last two commands using the existing intermediate audio.

</details>
