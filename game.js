'use strict';

const defaults = {
  vol: 70,
  melody: 80,
  instruments: {},
  scroll: 1,
  offset: 0,
  reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
};
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('otoge:' + key)) ?? fallback;
  } catch {
    return fallback;
  }
};
function save(key, value) {
  try {
    localStorage.setItem('otoge:' + key, JSON.stringify(value));
  } catch {}
}
const settings = { ...defaults, ...read('settings', {}) };
const player = new Player();
const tags = ['EASY', 'NORMAL', 'HARD'];
const keys = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const pads = $$('.pad');
const padLabels = pads.map((p) => p.querySelector('small'));
const partNames = { keys: 'MELODY', drums: 'DRUMS', mix: 'MIX' };
const padNames = {
  keys: ['KEY 1', 'KEY 2', 'KEY 3', 'KEY 4'],
  drums: ['KICK', 'SNARE', 'HAT', 'CLAP'],
  mix: ['KICK', 'SNARE', 'KEY 1', 'KEY 2'],
};
const down = new Map();
const held = [false, false, false, false];
const dialog = $('#dialog');
const content = $('#content');
const game = { track: tracks[0], level: 1, round: null, held, time: 0, settings };
const selectedInstrument = () => settings.instruments[game.track.id] ?? game.track.instrument;
let song = 0,
  mode = 'ready',
  position = 0,
  page = '',
  countdown = 0;
let lastFrame = -100,
  lastPhase = -1,
  labelTimer;
const active = () => mode === 'play' || mode === 'count';
const recordKey = () => game.track.id + '-' + game.level;
const judgeTime = () => player.clock() - settings.offset / 1000;
let parts = [];
function updatePart() {
  const time = game.time;
  const index =
    mode === 'play' || mode === 'count' ? parts.findLastIndex((p) => p.time <= time + 0.012) : -1;
  const current = parts[index];
  const role = current?.role;
  const panel = $('#panel');
  if (panel.dataset.part !== (role || '')) {
    panel.dataset.part = role || '';
    padLabels.forEach((label, i) => {
      label.textContent = role ? padNames[role][i] : pad(i + 1);
      pads[i].setAttribute(
        'aria-label',
        'パッド ' + 'DFJK'[i] + (role ? ' ' + label.textContent : ''),
      );
    });
  }
  if (mode === 'play' && role && $('#state').textContent !== partNames[role])
    $('#state').textContent = partNames[role];
  const next = parts[index + 1];
  const remaining = next && Math.ceil((next.time - time) / beatDuration(game.track));
  const cue =
    role && next && remaining > 0 && remaining <= 4
      ? '→ ' + partNames[next.role] + ' ' + remaining
      : '';
  if ($('#next-part').textContent !== cue) $('#next-part').textContent = cue;
}

function setMode(value) {
  mode = value;
  $('#panel').dataset.mode = mode;
  $('#state').textContent = {
    ready: 'READY',
    load: 'LOAD',
    count: 'READY',
    play: 'PLAY',
    pause: 'PAUSE',
    end: 'FINISH',
  }[mode];
  updatePart();
  const pause = active();
  $('#action-icon').setAttribute('href', pause ? '#pause-icon' : '#play-icon');
  $('#action').textContent = pause
    ? 'PAUSE'
    : mode === 'pause'
      ? 'RESUME'
      : mode === 'end'
        ? 'RETRY'
        : 'START';
  $('#start').setAttribute(
    'aria-label',
    pause ? '一時停止' : mode === 'pause' ? '再開' : mode === 'end' ? 'リトライ' : 'スタート',
  );
  $('#start').disabled = mode === 'load';
  $$('.skip,.level,#cover').forEach((el) => (el.disabled = mode !== 'ready'));
  $$('.utilities button').forEach((el) => (el.disabled = mode === 'load'));
  lastFrame = -100;
}

function cue(value = '') {
  const node = $('#cue');
  if (node.textContent === String(value)) return;
  node.textContent = value;
  node.classList.remove('flash');
  if (value && !settings.reduce) {
    void node.offsetWidth;
    node.classList.add('flash');
  }
}
function scores() {
  displayNumber($('#score'), game.round?.score ?? 0, 7);
  displayNumber($('#combo'), game.round?.combo ?? 0, 3);
}
function updateTimer(seconds) {
  const value = clamp(seconds, 0, game.track.duration);
  $('#elapsed').textContent = formatTime(value);
  $('#progress').style.transform = 'scaleX(' + value / game.track.duration + ')';
}
function choose(index = song, level = game.level) {
  if (dialog.open) dialog.close();
  player.stop();
  releaseAll();
  clearEffects();
  game.round = null;
  game.time = 0;
  song = (index + tracks.length) % tracks.length;
  game.track = tracks[song];
  game.level = level;
  parts = sectionTimes(game.track);
  $('#changes').innerHTML = parts
    .slice(1)
    .map((p) => '<i style="left:' + (100 * p.time) / game.track.duration + '%"></i>')
    .join('');
  setMode('ready');
  scores();
  cue();
  updateTimer(0);
  $('#track-index').textContent = pad(song + 1);
  $('#title').textContent = game.track.title;
  $('#title').classList.toggle('jp', game.track.id === 'lemon');
  $('#artist').textContent = game.track.artist;
  $('#speed').textContent = game.track.bpm;
  $('#duration').textContent = formatTime(game.track.duration);
  $('#jacket').src = 'art/' + game.track.id + '.svg';
  $('#best').textContent = pad(read(recordKey(), 0), 7);
  $$('.level').forEach((el, i) => el.setAttribute('aria-pressed', i === level));
}
function setVolume(value, hint = false) {
  settings.vol = clamp(Math.round(value), 0, 100);
  const knob = $('#knob');
  knob.style.setProperty('--angle', settings.vol * 2.7 - 135 + 'deg');
  knob.setAttribute('aria-valuenow', settings.vol);
  player.setLevels(settings.vol, settings.melody);
  if (hint) {
    clearTimeout(labelTimer);
    $('#volume-label').textContent = settings.vol + '%';
    labelTimer = setTimeout(() => ($('#volume-label').textContent = 'VOLUME'), 1100);
  }
  save('settings', settings);
}
function onJudge(event) {
  event.finish = event.combo === game.round.notes.length;
  if (event.finish) {
    fieldFX.finish = { now: performance.now(), perfect: game.round.score === 1000000 };
  }
  hitFX(event, settings.reduce);
  if (event.grade !== 'miss') {
    const button = pads[event.lane];
    button.classList.add('lit');
    setTimeout(() => button.classList.remove('lit'), 130);
  }
  if (event.milestone && !event.finish) {
    if (!settings.reduce)
      $('#combo').animate(
        [{ transform: 'scale(1.13)', color: '#ff6a29' }, { transform: 'scale(1)' }],
        {
          duration: 340,
        },
      );
  }
  scores();
}
async function start(resume = false) {
  if (mode === 'load') return;
  if (dialog.open) dialog.close();
  releaseAll();
  clearEffects();
  cue();
  setMode('load');
  try {
    await player.unlock();
    player.setLevels(settings.vol, settings.melody);
    const arrangement = arrange(game.track, game.level);
    if (!resume) {
      position = 0;
      game.round = new Round(arrangement.notes, onJudge);
      scores();
      updateTimer(0);
    }
    // Auditioning a different voice while paused may have changed the tone cache.
    await player.prepare(game.track, arrangement, selectedInstrument());
    countdown = beatDuration(game.track);
    player.schedule(position, countdown * 3);
    player.count(countdown);
    setMode('count');
    if (document.hidden) pauseGame();
  } catch (err) {
    console.error(err);
    choose();
    show('error');
  }
}
function pauseGame() {
  if (!active()) return;
  position = Math.max(position, player.clock());
  game.time = position - settings.offset / 1000;
  player.stop();
  setMode('pause');
  cue();
  releaseAll();
  clearEffects();
  show('pause');
}
function toggle() {
  if (mode === 'ready' || mode === 'end') start();
  else if (mode === 'pause') start(true);
  else if (active()) pauseGame();
}
function end() {
  setMode('end');
  player.stop();
  releaseAll();
  cue();
  const score = game.round.score;
  const best = read(recordKey(), 0);
  if (score > best) {
    save(recordKey(), score);
    $('#best').textContent = pad(score, 7);
  }
  updateTimer(game.track.duration);
  show('result', score > best);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!active() && now - lastFrame < 65) return;
  lastFrame = now;
  if (active()) {
    const time = player.clock();
    if (mode === 'count') {
      if (time >= position) {
        setMode('play');
        cue();
        // Pausing mid-hold gives the player the count-in to put a finger back.
        game.round.held.forEach((n, i) => {
          if (!n) return;
          if (held[i]) player.hit(n, false, game.time);
          else game.round.release(i, judgeTime());
        });
      } else cue(Math.min(3, Math.ceil((position - time) / countdown)));
    }
    game.time = judgeTime();
    updatePart();
    updateTimer(Math.max(position, time));
    if (mode === 'play') {
      game.round.advance(game.time);
      if (time >= player.backing.duration) end();
    }
  }
  const phase = active()
    ? Math.floor(((game.time - game.track.origin) * game.track.bpm) / 60) + 20
    : Math.floor(now / 540);
  if (phase !== lastPhase) {
    spectrum(phase, active(), game.round?.combo || 0);
    lastPhase = phase;
  }
  render(game, now);
}
async function audition(lane) {
  const track = game.track;
  const instrument = selectedInstrument();
  try {
    await player.unlock();
    if (game.track !== track || selectedInstrument() !== instrument) return;
    if (mode !== 'ready' && !(mode === 'pause' && page === 'settings')) return;
    player.setLevels(settings.vol, settings.melody);
    player.audition(instrument, previewNote(track, lane));
  } catch (err) {
    console.error(err);
  }
}
function press(id, lane) {
  if (dialog.open || down.has(id) || mode === 'load') return;
  down.set(id, lane);
  if (held[lane]) return;
  held[lane] = true;
  pads[lane].classList.add('down');
  if (mode === 'play') {
    const note = game.round.press(lane, judgeTime());
    if (note) {
      const combo = game.round.combo;
      player.hit(note, combo === 10 || combo === 25 || (combo > 0 && combo % 50 === 0));
    }
  }
  if (mode === 'ready') audition(lane);
  lastFrame = -100;
}
function release(id) {
  const lane = down.get(id);
  if (lane === undefined) return;
  down.delete(id);
  if ([...down.values()].includes(lane)) return;
  held[lane] = false;
  pads[lane].classList.remove('down');
  if (mode === 'play') {
    const hold = game.round.held[lane];
    if (game.round.release(lane, judgeTime()) === 'miss') player.release(hold);
  }
  lastFrame = -100;
}
function releaseAll() {
  for (const id of down.keys()) release(id);
}

function show(next, record = false) {
  if (active()) pauseGame();
  page = next;
  const titles = {
    tracks: '選曲',
    help: '遊び方',
    credits: '楽曲クレジット',
    settings: '設定',
    pause: 'PAUSE',
    result: 'RESULT',
    error: '音源を読み込めません',
  };
  $('#dialog-title').textContent = titles[page];
  const back = '<button class="key dialog-button" data-close>戻る</button>';
  if (page === 'tracks' || page === 'credits') {
    const credits = page === 'credits';
    content.innerHTML =
      '<div class="list">' +
      tracks
        .map((t, i) => {
          const inside =
            '<img alt="" src="art/' +
            t.id +
            '.svg"><div><b>' +
            t.title +
            '</b><small>' +
            t.artist +
            '  /  ' +
            t.bpm +
            ' BPM  /  ' +
            formatTime(t.duration) +
            '</small></div>';
          return credits
            ? '<a href="https://opentracks.com/bgm/detail/' +
                t.source +
                '" target="_blank" rel="noopener">' +
                inside +
                '↗</a>'
            : '<button data-song="' +
                i +
                '" aria-pressed="' +
                (song === i) +
                '">' +
                inside +
                '</button>';
        })
        .join('') +
      '</div>' +
      (credits
        ? '<p class="terms">作曲・演奏　<a target="_blank" rel="noopener" href="https://www.youtube.com/channel/UCfjca6Z_wpyinTqHdIYJ49Q">しゃろう</a><br>音源提供　<a target="_blank" rel="noopener" href="https://opentracks.com/help/articles/game_trpg/">OpenTracks（旧DOVA-SYNDROME）</a><br>ゲームに組み込まれた音源を抽出して他の用途に利用することや、再配布することを禁止します。利用条件を守ってお楽しみください。</p>' +
          '<p class="terms">メロディ用サンプル（CC0）　<a target="_blank" rel="noopener" href="https://github.com/freepats/electric-guitar-FSBS-clean">FreePats</a> ／ <a target="_blank" rel="noopener" href="https://github.com/sgossner/VCSL">VCSL</a></p>' +
          back
        : '');
  }
  if (page === 'help') content.replaceChildren($('#instructions').content.cloneNode(true));
  if (page === 'settings') {
    content.replaceChildren($('#preferences').content.cloneNode(true));
    const instruments = $$('[data-voice]');
    const update = () => {
      for (const button of instruments) {
        button.setAttribute('aria-pressed', button.dataset.voice === selectedInstrument());
      }
      for (const input of $$('.preferences input')) {
        if (input.type === 'checkbox') input.checked = settings.reduce;
        else {
          input.value = settings[input.id];
          input.previousElementSibling.textContent =
            input.id === 'scroll'
              ? Number(input.value).toFixed(1) + '×'
              : input.id === 'offset'
                ? (input.value > 0 ? '+' : '') + input.value + ' ms'
                : input.value + '%';
        }
      }
      setVolume(settings.vol);
    };
    for (const button of instruments) {
      button.onclick = () => {
        settings.instruments = { ...settings.instruments, [game.track.id]: button.dataset.voice };
        update();
        player.stop();
        audition(2);
      };
    }
    for (const el of $$('.preferences input')) {
      el.oninput = () => {
        settings[el.id] = el.type === 'checkbox' ? el.checked : Number(el.value);
        update();
      };
    }
    $('#reset').onclick = () => {
      Object.assign(settings, defaults);
      update();
    };
    update();
  }
  const gameInfo = '<p class="game-info">' + game.track.title + '　/　' + tags[game.level] + '</p>';
  const actions =
    '<div class="dialog-actions"><button class="key dialog-button" data-menu>選曲に戻る</button><button class="key dialog-button ' +
    (page === 'result' ? 'orange' : '') +
    '" data-retry>リトライ</button></div>';
  if (page === 'pause')
    content.innerHTML =
      gameInfo +
      '<button class="key dialog-button orange" data-resume>▶　再開</button>' +
      actions +
      '<button class="link" data-open="settings">設定</button>';
  if (page === 'result') {
    const r = game.round;
    const full = r.max === r.notes.length;
    content.innerHTML =
      gameInfo +
      '<div class="result-board"><b>' +
      r.rank +
      '</b><div><small>' +
      (record ? 'NEW BEST' : 'SCORE') +
      '</small><strong>' +
      pad(r.score, 7) +
      '</strong></div></div>' +
      (full
        ? '<div class="full">' + (r.score === 1000000 ? 'ALL PERFECT' : 'FULL COMBO') + '</div>'
        : '') +
      '<div class="stats">' +
      Object.entries(r.counts)
        .map(([k, v]) => '<p>' + k.toUpperCase() + '<b>' + v + '</b></p>')
        .join('') +
      '<p>MAX COMBO<b>' +
      r.max +
      ' / ' +
      r.notes.length +
      '</b></p></div>' +
      actions;
  }
  if (page === 'error')
    content.innerHTML =
      '<p class="terms">音源データとブラウザの音声設定を確認し、再度スタートしてください。</p>' +
      back;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  const target = content.querySelector('[data-resume],[data-retry]') || $('#close');
  target.focus({ preventScroll: true });
}
function dismiss() {
  if (page === 'credits') return show('help');
  if (mode === 'pause' && page !== 'pause') return show('pause');
  if (page === 'pause') return start(true);
  if (page === 'result') return choose();
  dialog.close();
}
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  dismiss();
});
dialog.addEventListener('click', (e) => {
  const item = e.target.closest('button');
  if (!item) {
    const rect = dialog.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      dismiss();
    return;
  }
  const d = item.dataset;
  if (item.id === 'close' || 'close' in d) dismiss();
  if ('open' in d) show(d.open);
  if ('song' in d) choose(Number(d.song));
  if ('menu' in d) choose();
  if ('retry' in d) start();
  if ('resume' in d) start(true);
});
$('#prev').onclick = () => choose(song - 1);
$('#next').onclick = () => choose(song + 1);
$('#cover').onclick = () => show('tracks');
$('#help').onclick = () => show('help');
$('#settings').onclick = () => show('settings');
$('#start').onclick = toggle;
$$('.level').forEach((el, i) => (el.onclick = () => choose(song, i)));
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const lane = keys.indexOf(e.code);
  if (dialog.open && !(e.code === 'Space' && ['pause', 'result'].includes(page))) return;
  if (lane >= 0 || e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  if (lane >= 0) press(e.code, lane);
  if (e.code === 'Space') toggle();
  if (e.code === 'Escape' && active()) {
    e.preventDefault();
    pauseGame();
  }
  if (mode === 'ready' && e.target.id !== 'knob') {
    if (e.code === 'ArrowLeft') choose(song - 1);
    if (e.code === 'ArrowRight') choose(song + 1);
    if (e.key === '?') show('help');
  }
});
window.addEventListener('keyup', (e) => release(e.code));
window.addEventListener('blur', () => {
  if (active()) pauseGame();
  releaseAll();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});
for (const target of [...pads, canvas]) {
  target.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    target.setPointerCapture(e.pointerId);
    const lane =
      target === canvas ? clamp(Math.floor((e.offsetX / W) * 4), 0, 3) : +target.dataset.lane;
    press(e.pointerId, lane);
  });
  for (const event of ['pointerup', 'lostpointercapture', 'pointercancel'])
    target.addEventListener(event, (e) => release(e.pointerId));
  target.oncontextmenu = (e) => e.preventDefault();
}
const knob = $('#knob');
let dragging = null;
knob.onpointerdown = (e) => {
  knob.setPointerCapture(e.pointerId);
  dragging = { x: e.clientX, y: e.clientY, v: settings.vol };
  setVolume(settings.vol, true);
};
knob.onpointermove = (e) => {
  if (!dragging) return;
  setVolume(dragging.v + (dragging.y - e.clientY + (e.clientX - dragging.x)) * 0.68, true);
};
knob.onlostpointercapture = () => (dragging = null);
knob.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    setVolume(settings.vol - Math.sign(e.deltaY) * 3, true);
  },
  { passive: false },
);
knob.onkeydown = (e) => {
  const delta = { ArrowUp: 5, ArrowRight: 5, ArrowLeft: -5, ArrowDown: -5, Home: -100, End: 100 }[
    e.code
  ];
  if (delta) {
    e.preventDefault();
    setVolume(settings.vol + delta, true);
  }
};
$('#ticks').innerHTML = Array.from(
  { length: 31 },
  (_, i) =>
    '<path transform="rotate(' +
    (i * 9 - 135) +
    ' 60 60)" d="M60 1v' +
    (i % 5 === 0 ? 10 : 6) +
    '" stroke="currentColor" stroke-width="' +
    (i % 5 === 0 ? 2.5 : 1.4) +
    '"/>',
).join('');
$('.speaker').innerHTML = '<i></i>'.repeat(90);
setVolume(settings.vol);
choose();
requestAnimationFrame(frame);
