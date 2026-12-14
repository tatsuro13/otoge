'use strict';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const pad = (n, width = 2) => String(n).padStart(width, '0');
const formatTime = (t) => Math.floor(t / 60) + ':' + pad(Math.floor(t % 60));

// Individually lit bevelled segments, including the faint inactive segments.
function displayNumber(node, num, digits) {
  const bars = [
    '3,1 21,1 23,3 20,6 4,6 1,3',
    '21,7 24,4 24,19 21.5,21.5 19,19 19,9',
    '21.5,22.5 24,25 24,40 21,37 19,35 19,25',
    '4,38 20,38 23,41 21,43 3,43 1,41',
    '0,25 2.5,22.5 5,25 5,35 3,37 0,40',
    '0,4 3,7 5,9 5,19 2.5,21.5 0,19',
    '3,22 6,19.5 18,19.5 21,22 18,24.5 6,24.5',
  ];
  const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  const value = pad(num, digits);
  if (!node.children.length) {
    node.innerHTML = (
      '<svg viewBox="0 0 24 44">' +
      bars.map((p) => '<path d="M' + p + 'Z"/>').join('') +
      '</svg>'
    ).repeat(digits);
  }
  [...node.children].forEach((el, i) => {
    if (el.dataset.value === value[i]) return;
    el.dataset.value = value[i];
    [...el.children].forEach((segment, j) =>
      segment.classList.toggle('on', !!(masks[+value[i]] & (1 << j))),
    );
  });
  node.setAttribute('aria-label', num);
}

const meter = $('#meter');
meter.innerHTML = '<i></i>'.repeat(12);
function spectrum(phase, playing, combo) {
  [...meter.children].forEach((el, i) => {
    const v = playing
      ? 20 + 75 * Math.abs(Math.sin(phase * 0.45 + i * 1.31) * Math.cos(i + phase * 0.13))
      : [20, 40, 70, 46, 86, 100, 51, 33, 62, 82, 33, 54][i];
    el.style.height = v + '%';
  });
  const g = $('#buddy').getContext('2d');
  g.clearRect(0, 0, 27, 24);
  const sprite = [
    '  ##         ##  ',
    '  ####     ####  ',
    '  #####   #####  ',
    '  #############  ',
    ' ############### ',
    '#################',
    '###  #######  ###',
    '###  #######  ###',
    '#################',
    '###### # # ######',
    ' ###### # ###### ',
    '  #############  ',
    '    #########    ',
    '    #########    ',
    '    #########    ',
    '    #########    ',
    '    #########    ',
  ];
  const pose = phase % 2,
    up = playing || combo >= 10;
  g.save();
  g.translate(4, up ? 3 - pose * 2 : 3);
  g.fillStyle = combo >= 50 && pose ? '#ffbf52' : '#ff682d';
  const block = (x, y, w = 1, h = 1) => g.fillRect(x, y, w, h);
  sprite.forEach((row, y) =>
    [...row].forEach((v, x) => {
      if (combo >= 25 && (y === 6 || y === 7)) {
        const eyes = y === 6 ? '#### ####### ####' : '### # ##### # ###';
        if (eyes[x] === '#') block(x, y);
      } else if (v === '#' || ((y === 6 || y === 7) && phase % 15 === 14 && x > 0 && x < 16))
        block(x, y);
    }),
  );
  block(4, 17, 3, 2);
  block(10, 17, 3, 2);
  block(up && pose ? 3 : 4, 18, 3);
  block(up && !pose ? 11 : 10, 18, 3);
  block(2, 13, 2, up && pose ? -2 : 3);
  block(13, 13, 2, up && !pose ? -2 : 3);
  block(13, 15, 5, 2);
  block(17, 13, 2, 3);
  block(18, 12, 2, 2);
  block(19, pose ? 10 : 11, 2, 2);
  g.restore();
  g.fillStyle = '#fff2cf';
  if (pose || up) {
    block(22, 2, 1, 5);
    block(23, 2, 2, 2);
    block(20, 6, 3, 2);
  } else {
    block(23, 1, 1, 5);
    block(24, 1, 2, 2);
    block(21, 5, 3, 2);
  }
  if (combo >= 10) {
    block(1, 5, 3, 1);
    block(2, 4, 1, 3);
  }
}

const colors = ['#ff622a', '#f6f2df', '#f6f2df', '#ff622a'];
const labels = {
  perfect: '#ffda79',
  great: '#e8ffd5',
  good: '#beddfa',
  miss: '#ff6647',
  hold: '#ffed9a',
};
const canvas = $('#lanes');
const ctx = canvas.getContext('2d');
let W, H, line, ratio;
function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  ratio = Math.min(2.5, window.devicePixelRatio || 1);
  W = rect.width;
  H = rect.height;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  line = H - Math.min(W * 0.092, H * 0.105);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}
new ResizeObserver(fitCanvas).observe(canvas);
fitCanvas();
const fieldFX = { particles: [], pulses: [0, 0, 0, 0], last: null, burst: null, finish: null };
function clearEffects() {
  fieldFX.particles.length = 0;
  fieldFX.last = fieldFX.burst = fieldFX.finish = null;
  fieldFX.pulses.fill(-1000);
}
function hitFX(event, reduced) {
  const now = performance.now();
  fieldFX.last = { ...event, now };
  if (event.grade === 'miss') return;
  if (event.milestone) fieldFX.burst = fieldFX.last;
  fieldFX.pulses[event.lane] = now;
  if (reduced) return;
  for (let i = 0; i < (event.finish ? 110 : event.milestone ? 48 : 13); i++) {
    const big = event.milestone && i >= 13;
    const x = big ? Math.random() : (event.lane + 0.5) / 4;
    fieldFX.particles.push({
      now,
      x,
      dx: (Math.random() - 0.5) * (big ? 0.45 : 0.3),
      dy: 0.12 + Math.random() * (big ? 0.94 : 0.32),
      life: 240 + Math.random() * (event.finish ? 1120 : big ? 490 : 200),
      color: i % 3 === 0 ? '#ffcb58' : colors[event.lane],
    });
  }
}
function box(x, y, w, h, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function stroke(x1, y1, x2, y2, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}
function note(lane, y, length = 0, drum = false) {
  const w = W / 4,
    x = w * (lane + 0.1),
    h = Math.min(16, W * 0.033, H * 0.043);
  const orange = lane === 0 || lane === 3;
  if (drum) {
    ctx.shadowColor = '#ffa51d70';
    ctx.shadowBlur = W * 0.018;
    box(x, y - h * 0.62, w * 0.8, h * 1.24, h * 0.62, '#f5a32d');
    ctx.shadowBlur = 0;
    box(x, y - h * 0.62, w * 0.8, h * 1.03, h * 0.51, '#ffda75');
    const middle = x + w * 0.4;
    for (let i = -1; i <= 1; i++) {
      const size = i === 0 ? h * 0.54 : h * 0.24;
      box(middle + i * h * 0.74 - size / 2, y - size / 2 - h * 0.08, size, size, size / 2, '#512b12');
    }
    return;
  }
  const c = colors[lane];
  if (length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + w * 0.1, y - length, w * 0.6, length);
    ctx.clip();
    ctx.fillStyle = orange ? '#ff602d3d' : '#f6f1dd34';
    ctx.fillRect(x, y - length, w, length);
    for (let k = y - length; k < y + w; k += w * 0.1)
      stroke(x, k, x + w, k - w * 0.64, orange ? '#ff773378' : '#fffae368', w * 0.036);
    ctx.restore();
    box(x + w * 0.1, y - length, w * 0.6, h * 0.31, 1, c);
  }
  ctx.shadowColor = orange ? '#ff531480' : '#fff8d641';
  ctx.shadowBlur = W * 0.019;
  box(x, y - h * 0.5, w * 0.8, h, h * 0.25, c);
  ctx.shadowBlur = 0;
  box(x, y + h * 0.28, w * 0.8, h * 0.24, h * 0.1, orange ? '#cd410f' : '#a9a89a');
  box(x + w * 0.015, y - h * 0.45, w * 0.77, h * 0.1, h * 0.05, orange ? '#ffac7c' : '#fffef8');
}
function grid(time, period, travel, playing, held, reduced, now) {
  ctx.fillStyle = '#191b1c';
  ctx.fillRect(0, 0, W, H);
  const w = W / 4;
  for (let i = 0; i < 4; i++) {
    const x = w * i;
    if (i === 1 || i === 2) {
      ctx.fillStyle = '#ffffff05';
      ctx.fillRect(x, 0, w, H);
    }
    if (i) stroke(x, 0, x, H, '#ffffff25');
    const active = held[i] || playing?.held[i];
    const k = Math.max(0, 1 - (now - fieldFX.pulses[i]) / 220);
    if (active || k > 0) {
      const grad = ctx.createLinearGradient(0, line, 0, line - H * 0.58);
      grad.addColorStop(0, colors[i]);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.globalAlpha = (active ? 0.17 : 0) + k * (reduced ? 0.1 : 0.35);
      ctx.fillRect(x, 0, w, line);
      ctx.globalAlpha = 1;
    }
  }
  const interval = playing ? (period * line) / travel : line / 5;
  const pos = playing ? (((time % period) + period) % period) / period : 0;
  if (playing?.combo >= 10) {
    const level = playing.combo >= 50 ? 3 : playing.combo >= 25 ? 2 : 1;
    const beat = reduced ? 0 : Math.pow(1 - pos, 3);
    const warm = level === 3 ? '#ffa633' : '#ff5724';
    for (const side of [0, 1]) {
      const x = W * side;
      const end = x + (side ? -1 : 1) * W * (0.045 + beat * 0.025);
      const g = ctx.createLinearGradient(x, 0, end, 0);
      g.addColorStop(0, warm);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.globalAlpha = 0.06 * level + 0.08 * beat;
      ctx.fillRect(x, 0, end - x, line);
      ctx.globalAlpha = 0.65 + beat * 0.34;
      for (let j = 0; j < level * 5; j++) {
        const y = line * (1 - (j + 1) / 25);
        stroke(x, y, x + (side ? -1 : 1) * W * 0.018, y, warm, W * 0.005);
      }
    }
    ctx.globalAlpha = 1;
  }
  for (let y = line - interval * (1 - pos); y > 0; y -= interval) {
    ctx.setLineDash([3, 5]);
    stroke(0, y, W, y, '#ffffff15');
    ctx.setLineDash([]);
  }
  for (let i = 1; i < 25; i++) {
    const y = line * (1 - i / 25),
      s = W * (i % 5 === 0 ? 0.028 : 0.014);
    stroke(0, y, s, y, '#ffffff42', i % 5 === 0 ? 1.6 : 1);
    stroke(W, y, W - s, y, '#ffffff42', i % 5 === 0 ? 1.6 : 1);
  }
  ctx.fillStyle = '#0f11123d';
  ctx.fillRect(0, line, W, H - line);
  const glow = ctx.createLinearGradient(0, line - W * 0.056, 0, line + W * 0.04);
  glow.addColorStop(0, 'transparent');
  glow.addColorStop(0.6, '#ff521820');
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, line - W * 0.056, W, W * 0.096);
  ctx.shadowColor = '#ff4809';
  ctx.shadowBlur = 7;
  stroke(0, line, W, line, '#ff6029', Math.max(2, W * 0.006));
  ctx.shadowBlur = 0;
  for (const edge of [0, W]) {
    ctx.fillStyle = '#ff6734';
    ctx.beginPath();
    ctx.moveTo(edge, line - W * 0.025);
    ctx.lineTo(edge ? W * 0.967 : W * 0.033, line);
    ctx.lineTo(edge, line + W * 0.025);
    ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    const x = (i + 0.5) * w,
      y = (line + H) * 0.5;
    const k = now - fieldFX.pulses[i] < 140 || held[i];
    ctx.fillStyle = k ? colors[i] : '#727471';
    ctx.beginPath();
    ctx.moveTo(x - W * 0.014, y - W * 0.008);
    ctx.lineTo(x, y + W * 0.008);
    ctx.lineTo(x + W * 0.014, y - W * 0.008);
    ctx.fill();
    if (k) box(x - 0.39 * w, line - 2, 0.78 * w, 4, 2, '#fffadb');
  }
}
const previews = [
  [
    [0, 0.84],
    [2, 0.66],
    [3, 0.48],
    [1, 0.3],
    [0, 0.12],
  ],
  [
    [1, 0.82],
    [2, 0.68, 0.26],
    [0, 0.51],
    [3, 0.33],
    [1, 0.23],
    [0, 0.09],
  ],
  [
    [0, 0.89],
    [2, 0.76],
    [3, 0.76],
    [1, 0.61],
    [0, 0.47],
    [3, 0.34, 0.18],
    [2, 0.19],
    [1, 0.07],
    [0, 0.07],
  ],
];
function render({ round, track, level, held, time, settings }, now) {
  const travel = 1.48 / settings.scroll;
  const period = 60 / track.bpm;
  grid(time - track.origin, period, travel, round, held, settings.reduce, now);
  if (!round) {
    for (const [lane, y, len] of previews[level]) note(lane, y * line, (len || 0) * line);
  } else {
    for (const n of round.notes) {
      if (n.time > time + travel + 0.15) break;
      if (n.state === 'done') continue;
      const distance = ((n.time - time) * line) / travel;
      const y = n.state === 'held' ? line : line - distance;
      const tail = line - distance - (n.length * line) / travel;
      note(n.lane, y, Math.max(0, y - tail), n.drum);
    }
  }
  fieldFX.particles = fieldFX.particles.filter((p) => now - p.now < p.life);
  for (const p of fieldFX.particles) {
    const t = (now - p.now) / p.life;
    ctx.globalAlpha = 1 - t;
    const x = (p.x + t * p.dx) * W,
      y = line + H * (t * t * 0.36 - p.dy * t);
    box(x, y, W * 0.009, W * 0.017, 1, p.color);
  }
  ctx.globalAlpha = 1;
  const last = fieldFX.last,
    burst = fieldFX.burst;
  if (last && now - last.now < 530) {
    const t = (now - last.now) / 530;
    const size = Math.min(W, H * 1.4);
    ctx.save();
    ctx.translate(W / 2, line * 0.76);
    ctx.globalAlpha = clamp((1 - t) * 3, 0, 1);
    if (!settings.reduce) {
      const scale = 1 + 0.13 * Math.max(0, 1 - t * 4);
      ctx.scale(scale, scale);
    }
    ctx.textAlign = 'center';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 5;
    const write = (s, y, font, color) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.strokeStyle = '#151616d9';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(s, 0, y);
      ctx.fillText(s, 0, y);
    };
    if (last.combo >= 2)
      write(last.combo, -size * 0.074, '900 ' + size * 0.084 + 'px Archivo', '#fff8e9');
    write(last.grade.toUpperCase(), 0, '900 ' + size * 0.056 + 'px Archivo', labels[last.grade]);
    if (['great', 'good'].includes(last.grade))
      write(last.delta > 0 ? 'LATE' : 'EARLY', size * 0.043, '600 ' + size * 0.029 + 'px Plex', '#fff');
    ctx.restore();
  }
  if (burst && now - burst.now < 850 && last?.combo > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (850 - now + burst.now) / 250);
    ctx.textAlign = 'center';
    ctx.font = '900 ' + W * 0.046 + 'px Archivo';
    ctx.shadowColor = '#221508';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffb643';
    ctx.fillText('✦  ' + burst.combo + ' COMBO  ✦', W / 2, H * 0.16);
    ctx.restore();
  }
  if (fieldFX.finish) {
    const { perfect, now: start } = fieldFX.finish;
    const t = now - start;
    ctx.save();
    ctx.translate(W / 2, H * 0.42);
    const scale = settings.reduce ? 1 : 1 + Math.sin(Math.min(1, t / 330) * Math.PI) * 0.12;
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff7336';
    ctx.font = '600 ' + W * 0.044 + 'px Plex';
    ctx.fillText('✦  ' + round.max + '  ✦', 0, -W * 0.094);
    ctx.shadowColor = '#ff6915';
    ctx.shadowBlur = W * 0.04;
    ctx.fillStyle = '#fff6df';
    ctx.font = '900 ' + W * 0.098 + 'px Archivo';
    ctx.fillText(perfect ? 'ALL PERFECT' : 'FULL COMBO', 0, W * 0.027);
    ctx.restore();
  }
}
