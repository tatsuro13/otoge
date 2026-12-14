'use strict';

const tracks = [
  {
    id: 'summer',
    instrument: 'guitar',
    title: 'SUMMER TRIANGLE',
    artist: 'しゃろう',
    bpm: 175,
    duration: 128.287,
    origin: 0.026,
    source: 12983,
    sections: [
      [0, 'keys'],
      [4, 'drums'],
      [8, 'keys'],
      [12, 'mix'],
      [19, 'keys'],
      [24, 'drums'],
      [28, 'keys'],
      [32, 'mix'],
      [41, 'keys'],
    ],
  },
  {
    id: 'night',
    instrument: 'piano',
    title: '2:23 AM',
    artist: 'しゃろう',
    bpm: 90,
    duration: 196.075,
    origin: 1.36,
    source: 13494,
    sections: [
      [0, 'keys'],
      [4, 'drums'],
      [8, 'keys'],
      [16, 'drums'],
      [24, 'mix'],
      [32, 'keys'],
      [40, 'drums'],
      [48, 'mix'],
      [56, 'keys'],
      [60, 'mix'],
      [64, 'keys'],
    ],
  },
  {
    id: 'lemon',
    instrument: 'harp',
    title: 'しゅわしゅわハニーレモン350ml',
    artist: 'しゃろう',
    bpm: 125,
    duration: 97.071,
    origin: 0.987,
    source: 14621,
    sections: [
      [0, 'keys'],
      [8, 'drums'],
      [16, 'mix'],
      [23, 'keys'],
      [28, 'drums'],
      [32, 'mix'],
      [40, 'keys'],
    ],
  },
];

const analysis = typeof module !== 'undefined' ? require('./accents.js') : accents;

const songScores = typeof module !== 'undefined' ? require('./score.js') : leadSheets;
const pitchClasses = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midi(note) {
  const accidental = note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0;
  return 12 * (1 + Number(note.at(-1))) + pitchClasses[note[0].toUpperCase()] + accidental;
}

function cells(line) {
  const tokens = line.match(/[A-Ga-g][#b]?\d(?:\/[A-G][#b]?\d)?|[.-]/g);
  if (tokens.join('') !== line.replaceAll(' ', '')) throw new Error('Invalid phrase: ' + line);
  return tokens;
}

// A bar has 16 subdivisions. The 175 BPM track has a half-time groove.
function beatDuration(track) {
  return (track.id === 'summer' ? 120 : 60) / track.bpm;
}
function sectionTimes(track) {
  return track.sections.map(([bar, role]) => ({
    bar,
    role,
    time: bar ? track.origin + bar * 4 * beatDuration(track) : 0,
  }));
}
function melodyEvents(track, difficulty) {
  const { id, origin } = track;
  const score = songScores[id];
  const pickup = score.pickup ? cells(score.pickup) : [];
  const pulses = score.bars
    .join(' ')
    .split(' ')
    .flatMap((key) => {
      const bar = cells(score.phrases[key]);
      if (bar.length !== 16) throw new Error('Invalid bar: ' + key);
      return bar;
    });
  const line = [...pickup, ...pulses, score.final];
  const step = beatDuration(track) / 4;
  const melody = [];
  for (const [i, token] of line.entries()) {
    const pulse = i - pickup.length;
    if (token === '.' || token === '-' || (difficulty < 2 && /^[a-g]/.test(token))) continue;
    const final = i === line.length - 1;
    // Leave about half a second between EASY inputs, reserving room
    // for the cadence and the next downbeat.
    const spacing = id === 'lemon' ? 4 : 3;
    if (!difficulty && !final) {
      if (pulse - (melody.at(-1)?.pulse ?? -16) < spacing || pulses.length - pulse < spacing)
        continue;
      if (pulse % 4 === 3 && /^[A-G]/.test(line[i + 1])) continue;
    }
    const [pitch, harmony] = token.split('/').map(midi);
    const base = origin + pulse * step;
    // Preserve small performance offsets, but ignore nearby unrelated transients.
    const [ms, flux] = analysis[id][pulse < 0 ? 0 : pulse + Number(id === 'night')];
    const drift = ms / 1000 - base;
    const time = base + (Math.abs(drift) < 0.016 && flux > 32 ? drift * 0.55 : 0);
    let ties = 0;
    while (line[i + ties + 1] === '-') ties++;
    const length = difficulty === 0 ? 0 : final ? 0.85 : ties >= 3 ? step * ties : 0;
    const pitches = harmony && difficulty === 2 ? [harmony, pitch] : [pitch];
    const velocity =
      (pulse % 4 === 0 ? 1 : pulse % 2 === 0 ? 0.94 : 0.88) + Math.min(flux, 100) * 0.0007;
    melody.push({ pulse, time, pitches, length, velocity });
  }
  return melody;
}

// Choose a fingering for the full line. Prefer the pitch contour over fixed
// thresholds: a run can move up the keyboard even within a small interval.
function assignPads(melody, range, edges) {
  const singles = [[0], [1], [2], [3]];
  const pairs = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  let paths = [{ cost: 0, free: [0, 0, 0, 0] }];
  for (const event of melody) {
    const { time, length, pitches } = event;
    const next = [];
    for (const lanes of pitches.length === 1 ? singles : pairs) {
      if (
        edges.some(
          (n) => lanes.includes(n.lane) && n.time > time - 0.205 && n.time < time + length + 0.205,
        )
      )
        continue;
      let best;
      for (const path of paths) {
        if (lanes.some((l) => path.free[l] > time)) continue;
        let cost = path.cost;
        for (const [i, lane] of lanes.entries()) {
          const target = Math.max(
            0,
            Math.min(3, (3 * (pitches[i] - range[0])) / (range[3] - range[0])),
          );
          cost += 0.42 * (lane - target) ** 2;
        }
        if (path.event) {
          const move = lanes.at(-1) - path.lanes.at(-1);
          const delta = pitches.at(-1) - path.event.pitches.at(-1);
          if (!delta) cost += Math.abs(move) * 1.6;
          else if (!move || Math.sign(move) !== Math.sign(delta)) cost += !move ? 3.6 : 4.5;
          cost += 0.22 * (Math.abs(move) - Math.min(3, Math.abs(delta) / 3)) ** 2;
          if (time - path.event.time < 0.26 && Math.abs(move) === 3) cost += 1;
        }
        if (!best || cost < best.cost) {
          const free = path.free.slice();
          lanes.forEach((l) => (free[l] = time + length + 0.205));
          best = { cost, free, lanes, event, prev: path };
        }
      }
      if (best) next.push(best);
    }
    paths = next;
  }
  const notes = [];
  let path = paths.reduce((a, b) => (a.cost < b.cost ? a : b));
  while (path.event) {
    const { pitches, time, length, velocity, pulse } = path.event;
    for (let i = pitches.length - 1; i >= 0; i--) {
      const level = pitches.length === 1 ? 1 : i === 0 ? 0.62 : 0.89;
      notes.push({
        lane: path.lanes[i],
        pitch: pitches[i],
        time,
        length,
        velocity: velocity * level,
        pulse,
        role: 'keys',
      });
    }
    path = path.prev;
  }
  return notes.reverse();
}

// Each groove describes one bar on the same grid as the lead sheet.
// Uppercase strokes are the backbone. Lowercase strokes are added on NORMAL.
// The second line is the extra hand on HARD. D kick, F snare, J hat, K clap.
const grooves = {
  summer: [
    ['F.j.D..jF..k.D..', 'j...j.......j..d'],
    ['F...D.j.F..j.D.k', 'jd..j...j.......'],
    ['F.j.D..jF..k.D..', 'jd..j......d...d'],
    ['F..jD.j.F..k.Dj.', 'j.......j..d.k..'],
  ],
  night: [
    ['D.j.F.j.D.d.F.k.', 'j...j..kj.j.j...'],
    ['D.j.F.j.D.d.F.j.', 'j...k...j..kj...'],
    ['D.j.F.j.D.j.F.k.', 'j...j..kj.......'],
    ['D.d.F..kD.j.F.j.', 'j.j.j.j.j.d.k...'],
  ],
  lemon: [
    ['D.j.F.j.D.j.F.k.', 'j...d..kj...d..j'],
    ['D.j.F.j.D.k.F.j.', '...kd...j..jd..k'],
    ['D.k.F.j.D.j.F.j.', 'j...d..kj...d..k'],
    ['D.j.F.k.D.j.F.k.', 'j..kd...j..kd...'],
  ],
};

const drumNames = ['kick', 'snare', 'hat', 'clap'];
function strokes(track, bar, role) {
  let pattern = grooves[track.id][bar % 4];
  // The lemon bridge drops the four-on-the-floor kick and builds a snare roll.
  if (track.id === 'lemon' && bar >= 16 && bar < 23) {
    pattern = [
      bar === 16 ? 'D...F...F...F...' : 'F...F...F...F...',
      bar < 20 ? '..j...j...j...j.' : '..f...f...f...f.',
    ];
  }
  const result = [];
  for (const [layer, line] of pattern.entries()) {
    for (const [i, letter] of [...line].entries()) {
      if (letter === '.') continue;
      const pulse = bar * 16 + i;
      const lane = 'dfjk'.indexOf(letter.toLowerCase());
      const level = layer ? 2 : letter === letter.toUpperCase() ? 0 : 1;
      const soloHat = lane === 2 && pattern[1 - layer][i] === '.';
      const swing = track.id === 'night' && i % 4 === 2 && soloHat ? 0.03 : 0;
      const time = track.origin + (pulse * beatDuration(track)) / 4 + swing;
      const velocity =
        (lane === 2 ? 0.83 : 1) * (i % 4 === 0 ? 1 : 0.91) * (layer && lane > 1 ? 0.82 : 1);
      result.push({ drum: drumNames[lane], lane, time, length: 0, velocity, pulse, role, level });
    }
  }
  return result;
}

// A single arrangement owns both sides of the performance. A stroke goes
// either to the player or into the accompaniment, never both.
function arrange(track, difficulty) {
  const notes = [],
    support = [],
    keysOnly = [];
  const sections = sectionTimes(track);
  const melodic = melodyEvents(track, difficulty);
  const lead = difficulty === 1 ? melodic : melodyEvents(track, 1);
  const barCount = songScores[track.id].bars.join(' ').split(' ').length;
  const addBacking = (n) => support.push({ ...n, velocity: n.velocity * (n.drum ? 0.78 : 0.74) });
  const asLead = (e) => ({ ...e, pitch: e.pitches[0] });
  for (const [i, part] of sections.entries()) {
    const end = sections[i + 1]?.bar ?? barCount;
    const within = (n) =>
      (i === 0 || n.pulse >= 16 * part.bar) && (n.pulse < 16 * end || end === barCount);
    if (part.role === 'keys') {
      keysOnly.push(melodic.filter(within));
      continue;
    }
    if (part.role === 'drums') {
      for (const e of lead.filter(within)) addBacking(asLead(e));
    }
    for (let bar = part.bar; bar < end; bar++) {
      const drums = strokes(track, bar, part.role);
      if (part.role === 'drums') {
        for (const hit of drums) {
          if (hit.level <= difficulty) notes.push(hit);
          else addBacking(hit);
        }
      } else {
        const phrase = lead.filter((n) => Math.floor(n.pulse / 16) === bar);
        duet(drums, phrase, difficulty, notes, addBacking);
      }
    }
  }
  // Let fingers move away from the kit before the first chord and vice versa.
  for (const events of keysOnly) {
    const from = events[0].time;
    const last = events.at(-1);
    const edges = notes.filter(
      (n) => Math.abs(n.time - from) < 0.205 || Math.abs(n.time - last.time - last.length) < 0.205,
    );
    notes.push(...assignPads(events, songScores[track.id].preview, edges));
  }
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  for (let i = 1; i < notes.length; i++) {
    if (notes[i].time === notes[i - 1].time && notes[i - 1].drum) {
      notes[i - 1].velocity *= 0.9;
      notes[i].velocity *= 0.9;
    }
  }
  // Both notes of a chord share the gap to the next distinct attack.
  const leadNotes = [...notes, ...support].filter((n) => !n.drum).sort((a, b) => b.time - a.time);
  let next = track.duration;
  for (const [i, n] of leadNotes.entries()) {
    if (i && n.time < leadNotes[i - 1].time) next = leadNotes[i - 1].time;
    n.gap = next - n.time;
  }
  return { notes, support, difficulty };
}

// In a duet the left hand anchors the groove. On EASY and NORMAL the
// right hand answers it in the gaps. HARD adds simultaneous left/right hits.
function duet(drums, phrase, difficulty, notes, addBacking) {
  const beats = new Set();
  for (const hit of drums) {
    const step = hit.pulse % 16;
    const oddBar = Math.floor(hit.pulse / 16) % 2;
    const anchor = step === 0 || (oddBar ? step >= 12 : step === 8);
    const opening = !phrase.some((e) => Math.abs(e.pulse - hit.pulse) < 2);
    const main = hit.level === 0 && (anchor || (opening && difficulty > 0));
    // Keep the underlying four-on-the-floor kick in the backing when a
    // snare already takes the left hand on this subdivision.
    if (hit.lane < 2 && !beats.has(step) && (main || difficulty === 2)) {
      notes.push(hit);
      beats.add(step);
    } else addBacking(hit);
  }
  let previous;
  for (const e of phrase) {
    const pitch = e.pitches[0];
    const n = { role: 'mix', time: e.time, pulse: e.pulse, velocity: e.velocity, pitch, length: 0 };
    const step = e.pulse % 16;
    const spacing = difficulty === 0 ? 3 : 2;
    const nearBeat = [...beats].some((b) => Math.abs(b - step) < spacing);
    if (beats.has(step)) n.time = drums.find((hit) => hit.pulse === n.pulse && hit.lane < 2).time;
    if (
      difficulty < 2 &&
      (nearBeat || 16 - step < spacing || (previous && e.pulse - previous.pulse < spacing))
    ) {
      addBacking({ ...n, length: e.length });
      continue;
    }
    if (previous && pitch !== previous.pitch) n.lane = pitch > previous.pitch ? 3 : 2;
    else n.lane = previous?.lane ?? (pitch >= 70 ? 3 : 2);
    notes.push(n);
    previous = n;
  }
}

function makeChart(track, difficulty) {
  return arrange(track, difficulty).notes;
}

function previewNote(track, lane) {
  return { lane, pitch: songScores[track.id].preview[lane], time: 0, length: 0, velocity: 0.94 };
}

if (typeof module !== 'undefined')
  module.exports = { tracks, arrange, makeChart, sectionTimes, beatDuration, previewNote };
