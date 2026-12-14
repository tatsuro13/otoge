const test = require('node:test');
const assert = require('node:assert/strict');
const Round = require('../engine.js');
const { tracks, makeChart } = require('../tracks.js');

for (const track of tracks) {
  for (let difficulty = 0; difficulty < 3; difficulty++) {
    test(track.title + ' level ' + difficulty + ' is playable start to finish', () => {
      const chart = makeChart(track, difficulty);
      const last = [-10, -10, -10, -10];
      let tick = -1;
      for (const note of chart) {
        assert.ok(note.lane >= 0 && note.lane < 4 && Number.isInteger(note.lane));
        assert.ok(note.time >= tick);
        assert.ok(note.time + note.length + 0.155 < track.duration);
        assert.ok(note.time - last[note.lane] > 0.2);
        last[note.lane] = note.time + note.length;
        tick = note.time;
      }
      if (difficulty > 0) assert.ok(chart.length > makeChart(track, difficulty - 1).length);
      const events = [];
      const round = new Round(chart, (e) => events.push(e));
      for (const n of chart) round.press(n.lane, n.time);
      round.advance(track.duration);
      assert.equal(round.score, 1000000);
      assert.equal(round.rank, 'SS');
      assert.equal(round.max, chart.length);
      assert.equal(round.counts.perfect, chart.length);
      assert.deepEqual(
        events
          .filter((e) => e.milestone)
          .slice(0, 5)
          .map((e) => e.combo),
        [10, 25, 50, 100, 150],
      );
      const silent = new Round(chart, () => {});
      silent.advance(track.duration);
      assert.equal(silent.counts.miss, chart.length);
      assert.equal(silent.score, 0);
    });
  }
}
test('timing windows and missed notes', () => {
  const chart = [1, 2, 3, 4, 5].map((time) => ({ time, lane: 0, length: 0 }));
  const round = new Round(chart, () => {});
  round.press(1, 1);
  round.press(0, 1.03);
  round.press(0, 1.93);
  round.press(0, 3.14);
  round.press(0, 5);
  assert.equal(round.max, 3);
  assert.equal(round.combo, 1);
  assert.deepEqual(round.counts, { perfect: 2, great: 1, good: 1, miss: 1 });
  assert.equal(round.score, 660000);
});
test('a hold scores only once, and early release breaks a combo', () => {
  const round = new Round(
    [1, 3, 5].map((time) => ({ time, lane: 1, length: 0.8 })),
    () => {},
  );
  round.press(1, 1);
  round.advance(1.85);
  round.release(1, 2);
  round.press(1, 3);
  round.release(1, 3.25);
  assert.equal(round.combo, 0);
  round.press(1, 5.07);
  round.release(1, 5.76);
  round.advance(9);
  assert.deepEqual(round.counts, { perfect: 1, great: 1, good: 0, miss: 1 });
});
