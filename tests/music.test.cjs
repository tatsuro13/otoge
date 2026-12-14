const test = require('node:test');
const assert = require('node:assert/strict');
const { tracks, makeChart, previewNote, arrange, sectionTimes } = require('../tracks.js');
const { Player, makeTone } = require('../audio.js');
const Round = require('../engine.js');

function makeBuffer(channels, length, rate) {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    length,
    numberOfChannels: channels,
    sampleRate: rate,
    duration: length / rate,
    getChannelData: (c) => data[c],
  };
}

const identity = (n) => n.pulse + '/' + (n.drum || n.pitch);
for (const track of tracks) {
  test(track.title + ' switches instruments with no doubling of charted attacks', () => {
    const parts = sectionTimes(track);
    assert.deepEqual(new Set(parts.map((p) => p.role)), new Set(['keys', 'drums', 'mix']));
    for (let d = 0; d < 3; d++) {
      const { notes, support } = arrange(track, d);
      const players = new Set(notes.map(identity));
      assert.equal(players.size, notes.length);
      for (const n of support) assert.ok(!players.has(identity(n)));
      for (const n of notes) {
        const section = parts.findLast((s) => s.bar * 16 <= n.pulse) || parts[0];
        assert.equal(n.role, section.role);
        if (n.role === 'mix') assert.equal(!!n.drum, n.lane < 2);
        else assert.equal(!!n.drum, n.role === 'drums');
        if (n.drum) {
          assert.equal(n.drum, ['kick', 'snare', 'hat', 'clap'][n.lane]);
          assert.equal(n.length, 0);
        }
      }
      for (const [i, p] of parts.entries()) {
        const inside = (n) =>
          n.pulse >= 16 * p.bar && n.pulse < (parts[i + 1]?.bar ?? Infinity) * 16;
        const hits = notes.filter(inside);
        assert.ok(hits.length > 0);
        if (p.role === 'drums') assert.ok(support.filter(inside).some((n) => n.pitch));
        if (p.role === 'mix') {
          assert.ok(hits.some((n) => n.pitch) && hits.some((n) => n.drum));
          if (d === 2)
            assert.ok(
              hits.some((n, j) => j && n.time === hits[j - 1].time && n.pitch && hits[j - 1].drum),
            );
        }
      }
    }
  });
  test(
    track.title + ' keeps its melody across difficulties and maps high notes to the right',
    () => {
      let previous = [];
      for (let d = 0; d < 3; d++) {
        const notes = makeChart(track, d);
        const ids = new Set(notes.map(identity));
        assert.equal(ids.size, notes.length);
        for (const n of previous) assert.ok(ids.has(identity(n)));
        let steps = 0,
          matching = 0,
          chords = 0;
        for (const [i, n] of notes.entries()) {
          if (!n.drum) assert.ok(Number.isInteger(n.pitch) && n.pitch >= 55 && n.pitch <= 84);
          assert.ok(n.velocity > 0.4 && n.velocity <= 1.1);
          if (!i) continue;
          const last = notes[i - 1];
          if (n.role === 'keys' && last.role === 'keys' && n.pitch !== last.pitch) {
            steps++;
            if ((n.lane - last.lane) * (n.pitch - last.pitch) > 0) matching++;
          }
          if (n.time === last.time) {
            chords++;
            assert.ok(n.lane > last.lane);
            assert.notEqual(n.time, notes[i - 2]?.time);
            if (n.role === 'keys') assert.ok(n.pitch > last.pitch);
          } else assert.ok(n.time - last.time > 0.095);
        }
        assert.ok(matching / steps > 0.9);
        assert.equal(chords > 0, d === 2);
        assert.equal(
          notes.some((n) => n.length > 0),
          d > 0,
        );
        previous = notes;
      }
      const preview = [0, 1, 2, 3].map((l) => previewNote(track, l).pitch);
      assert.ok(preview.every((p, i) => i === 0 || p > preview[i - 1]));
    },
  );
  test(track.title + ' produces one pitched attack with a stereo decay', () => {
    const rate = 24000;
    const pitch = previewNote(track, 2).pitch;
    const sample = makeTone(
      { sampleRate: rate, createBuffer: makeBuffer },
      track.instrument,
      pitch,
    );
    const x = sample.getChannelData(0);
    assert.ok(x.slice(0, rate * 0.003).some((v) => Math.abs(v) > 0.1));
    assert.notDeepEqual(x, sample.getChannelData(1));
    const rms = (a, b) => {
      const s = x.subarray(Math.floor(rate * a), Math.floor(rate * b));
      return Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
    };
    assert.ok(rms(0.02, 0.12) > rms(0.5, 0.6));
    assert.ok(rms(0.5, 0.6) > 0.015);
    // The guitar's upper partials can cross zero several times per period.
    // Measure the recorded fundamental directly after the initial pick.
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    const power = (freq) => {
      let sin = 0,
        cos = 0;
      for (let i = rate * 0.05; i < rate * 0.45; i++) {
        const phase = (2 * Math.PI * i * freq) / rate;
        sin += Math.sin(phase) * x[i];
        cos += Math.cos(phase) * x[i];
      }
      return sin * sin + cos * cos;
    };
    const spectrum = Array.from({ length: 41 }, (_, i) => power(hz - 20 + i));
    assert.ok(Math.abs(spectrum.indexOf(Math.max(...spectrum)) - 20) < 4);
    assert.ok(power(hz) > 10 * Math.max(power(hz - 15), power(hz + 15)));
  });
  test(track.title + ' tracks the next melody attack across chords and section boundaries', () => {
    const { notes, support } = arrange(track, 2);
    const all = [...notes, ...support].filter((n) => !n.drum);
    const times = [...new Set(all.map((n) => n.time))].sort((a, b) => a - b);
    for (const note of all) {
      const next = times.find((time) => time > note.time) ?? track.duration;
      assert.equal(note.gap, next - note.time);
      assert.ok(note.gap > 0);
    }
  });
}

async function recorder(track, latency = 0) {
  const plays = [];
  const player = new Player();
  player.ctx = {
    currentTime: 0,
    outputLatency: latency,
    sampleRate: 12000,
    createBuffer: makeBuffer,
    createBufferSource() {
      return {
        connect: (x) => x,
        start(...args) {
          plays.push({ source: this, args });
        },
        stop() {
          this.stopped = true;
        },
      };
    },
    createGain: () => ({
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        setTargetAtTime() {},
        cancelScheduledValues() {},
      },
      connect: (x) => x,
    }),
  };
  player.readBank = async () => [
    makeBuffer(2, Math.ceil(12000 * track.duration), 12000),
    makeBuffer(2, 24000, 12000),
  ];
  await player.prepare(track, arrange(track, 2));
  player.schedule(0, 0);
  return { player, plays };
}

test('changing instruments rebuilds the accompaniment and prepares every playable pitch', async () => {
  const track = tracks[0];
  const chart = arrange(track, 2);
  const { player, plays } = await recorder(track);
  const note = chart.notes.find((n) => !n.drum);
  const first = player.tones.get(note.pitch);
  const backing = player.backing;
  player.stop();
  player.audition('piano', previewNote(track, 2));
  assert.equal(plays.at(-1).source.buffer, player.tones.get(previewNote(track, 2).pitch));
  await player.prepare(track, chart, 'piano');
  assert.notEqual(player.backing, backing);
  const piano = player.backing;
  assert.notDeepEqual(first.getChannelData(0), player.tones.get(note.pitch).getChannelData(0));
  // Audition another voice, then return to the current one while paused.
  player.audition('harp', previewNote(track, 2));
  await player.prepare(track, chart, 'piano');
  assert.equal(player.backing, piano);
  for (const n of chart.notes) if (!n.drum) assert.ok(player.tones.has(n.pitch));
  player.hit(note);
  assert.equal(plays.at(-1).source.buffer, player.tones.get(note.pitch));
});

test('a passing note has a shorter release than a phrase ending', async () => {
  const { player, plays } = await recorder(tracks[0]);
  const note = makeChart(tracks[0], 2).find((n) => !n.drum && !n.length);
  player.hit({ ...note, gap: 0.12 });
  player.hit({ ...note, gap: 0.8 });
  assert.ok(plays.at(-2).args[2] < plays.at(-1).args[2]);
});

test('only the backing plays on misses and wrong lanes, with and without output latency', async () => {
  for (const lag of [0, 0.248]) {
    const track = tracks[0];
    const { player, plays } = await recorder(track, lag);
    const chart = makeChart(track, 1).slice(0, 4);
    const round = new Round(chart, () => {});
    assert.equal(plays.length, 1);
    assert.equal(plays[0].source.buffer, player.backing);
    function press(lane, t) {
      player.ctx.currentTime = t + lag;
      const n = round.press(lane, player.clock());
      if (n) player.hit(n);
    }
    const [a, , c] = chart;
    press((a.lane + 1) % 4, a.time);
    assert.equal(plays.length, 1);
    press(a.lane, a.time);
    press(c.lane, c.time + 0.08);
    round.advance(8);
    assert.equal(round.counts.miss, 2);
    assert.equal(plays.length, 3);
    assert.equal(plays[1].source.buffer, player.tones.get(a.pitch));
    assert.equal(plays[2].source.buffer, player.tones.get(c.pitch));
    assert.equal(plays[1].args[0], a.time + lag);
    assert.equal(plays[2].args[0], c.time + 0.08 + lag);
    assert.equal(plays[1].args[1], 0);
    assert.ok(!plays[0].source.stopped);
  }
});

test('retriggering a pad or adding a chord leaves previous tails and backing intact', async () => {
  const track = tracks[1];
  const { player, plays } = await recorder(track);
  const notes = makeChart(track, 2);
  const i = notes.findIndex((n, i) => i && n.role === 'keys' && notes[i - 1].time === n.time);
  const [lower, upper] = notes.slice(i - 1, i + 1);
  player.hit(lower);
  assert.equal(plays.length, 2);
  player.hit(upper);
  assert.notEqual(plays[1].source.buffer, plays[2].source.buffer);
  player.ctx.currentTime += 0.34;
  player.hit(upper);
  assert.ok(plays[2].args[2] > 0.34);
  assert.notEqual(plays[2].source, plays[3].source);
  assert.ok(plays.every((p) => !p.source.stopped));
  plays[1].source.onended();
  assert.equal(player.voices.size, 2);
  player.stop();
  assert.ok(plays[0].source.stopped && plays[2].source.stopped && plays[3].source.stopped);
  assert.equal(player.voices.size, 0);
});

test('only the released hold stops early, and a pause resumes within the same tone', async () => {
  const track = tracks[2];
  const { player, plays } = await recorder(track);
  const n = makeChart(track, 1).find((n) => n.length > 0);
  player.hit(n);
  player.release(n);
  assert.ok(plays[1].source.stopped);
  assert.ok(!plays[0].source.stopped);
  player.hit(n, false, n.time + 0.25);
  assert.ok(Math.abs(plays[2].args[1] - 0.25) < 1e-6);
  assert.equal(plays[1].source.buffer, plays[2].source.buffer);
  player.stop();
  assert.ok(plays[2].source.stopped && plays[0].source.stopped);
});

test('drum hits trigger the matching isolated strike and the two hands are independent', async () => {
  const track = tracks[0];
  const { player, plays } = await recorder(track);
  const { notes } = arrange(track, 2);
  for (const lane of [0, 1, 2, 3]) {
    const hit = notes.find((n) => n.role === 'drums' && n.lane === lane);
    player.hit(hit);
    assert.equal(plays.at(-1).source.buffer, player.kit);
    assert.deepEqual(plays.at(-1).args, [0, lane * 0.5, 0.48]);
  }
  const i = notes.findIndex((n, i) => n.role === 'mix' && n.drum && notes[i + 1]?.time === n.time);
  const [left, right] = notes.slice(i, i + 2);
  const round = new Round([left, right], () => {});
  const press = round.press(right.lane, right.time);
  player.hit(press);
  round.advance(right.time + 1);
  assert.equal(round.counts.miss, 1);
  assert.equal(plays.length, 6);
  assert.equal(plays.at(-1).source.buffer, player.tones.get(right.pitch));
  assert.ok(!plays[0].source.stopped);
});
