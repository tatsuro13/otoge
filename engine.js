'use strict';

// Every note, including a hold, contributes exactly one judgement.
class Round {
  constructor(chart, onJudge) {
    this.notes = chart.map((note) => ({ ...note, state: 'waiting' }));
    this.onJudge = onJudge;
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.combo = this.max = this.points = this.cursor = 0;
    this.held = [null, null, null, null];
    this.window = 0.155;
  }

  get score() {
    return Math.round((1000000 * this.points) / (100 * this.notes.length));
  }
  get rank() {
    return this.score === 1000000
      ? 'SS'
      : this.score >= 950000
        ? 'S'
        : this.score >= 880000
          ? 'A'
          : this.score >= 750000
            ? 'B'
            : this.score >= 600000
              ? 'C'
              : 'D';
  }

  judge(note, grade, delta = 0) {
    note.state = 'done';
    this.counts[grade]++;
    this.points += { perfect: 100, great: 80, good: 50, miss: 0 }[grade];
    this.combo = grade === 'miss' ? 0 : this.combo + 1;
    this.max = Math.max(this.max, this.combo);
    const milestone = this.combo === 10 || this.combo === 25 || (this.combo > 0 && this.combo % 50 === 0);
    this.onJudge({ lane: note.lane, grade, delta, combo: this.combo, milestone });
  }

  advance(time) {
    for (let lane = 0; lane < 4; lane++) {
      const note = this.held[lane];
      if (note && time >= note.time + note.length) this.release(lane, time);
    }
    while (this.cursor < this.notes.length) {
      const note = this.notes[this.cursor];
      if (note.state === 'waiting') {
        if (time <= note.time + this.window) break;
        this.judge(note, 'miss');
      }
      this.cursor++;
    }
  }

  press(lane, time) {
    this.advance(time);
    if (this.held[lane]) return;
    for (let i = this.cursor; i < this.notes.length; i++) {
      const note = this.notes[i];
      const delta = time - note.time;
      if (delta < -this.window) return;
      if (note.lane !== lane || note.state !== 'waiting') continue;
      const grade = Math.abs(delta) <= 0.055 ? 'perfect' : Math.abs(delta) <= 0.105 ? 'great' : 'good';
      if (note.length) {
        this.held[lane] = Object.assign(note, { state: 'held', grade, delta });
        this.onJudge({ lane, grade: 'hold', combo: this.combo });
      } else this.judge(note, grade, delta);
      return note;
    }
  }

  release(lane, time) {
    const note = this.held[lane];
    if (!note) return;
    this.held[lane] = null;
    const grade = time >= note.time + note.length - 0.105 ? note.grade : 'miss';
    this.judge(note, grade, note.delta);
    return grade;
  }
}

if (typeof module !== 'undefined') module.exports = Round;
