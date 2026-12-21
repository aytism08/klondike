(() => {
  'use strict';
  const E = globalThis.Klondike, SDK = globalThis.GameSDK;
  const $ = id => document.getElementById(id);
  const board = $('board'), topRow = $('top-row'), tableau = $('tableau'), dialog = $('dialog'), effects = $('effects');
  const stockButton = topRow.querySelector('.stock button'), waste = topRow.querySelector('.waste');
  const homes = [...topRow.querySelectorAll('.home')];
  const suits = ['♠', '♥', '♣', '♦'];
  const suitNames = ['пики', 'червы', 'трефы', 'бубны'];
  const rankNames = ['Туз', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Валет', 'Дама', 'Король'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const iconShapes = {
    sound: '<path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4zM16 10l4 4m0-4-4 4"/>',
    recycle: '<path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
    empty: '<circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path d="m12 8 3 4-3 4-3-4z"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>'
  };
  const icon = name => '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + iconShapes[name] + '</svg>';
  const key = 'klondike.v1';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pauseReasons = new Set();
  const themeItems = [
    ['green', 'Классический изумрудный', 0, '#194d38'], ['blue', 'Королевский синий', 80, '#244f78'],
    ['velvet', 'Тёмный бархат', 100, '#52324e'], ['wood', 'Тёплое дерево', 120, '#885134']
  ];
  const backItems = [
    ['classic', 'Бордовая решётка', 0, '#862c43'], ['royal', 'Синий орнамент', 55, '#183d78'],
    ['noir', 'Золотые кольца', 70, '#202525'], ['sun', 'Терракотовое солнце', 85, '#ad5439']
  ];
  const baseProfile = {
    coins: 30, wins: 0, streak: 0, finished: 0, lastAd: 0, sound: true,
    felt: 'green', back: 'classic', owned: ['green', 'classic'], updated: 0
  };
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Storage can be blocked. */ }
  let profile = { ...baseProfile, ...saved?.profile };
  let round = saved?.round?.state?.table?.length === 7 ? saved.round : null;
  let toastTimeout, highlightTimeout, drag, suppressClick = 0, locked = false, auto = false, joker = false;
  let lastTick = performance.now(), audio;
  let nextMode = 1, nextKind = 'solvable';

  function persist(progress = false) {
    if (progress) {
      profile.updated = Math.max(Date.now(), profile.updated + 1);
      SDK.save(profile);
    }
    try { localStorage.setItem(key, JSON.stringify({ profile, round })); } catch { /* Current session continues. */ }
  }

  function createRound(mode, kind) {
    const list = globalThis.SolvableDeals[mode];
    const available = list.filter(seed => seed !== round?.seed);
    const seed = kind === 'solvable'
      ? available[Math.floor(Math.random() * available.length)]
      : (crypto.getRandomValues(new Uint32Array(1))[0] || 1);
    cancelDrag();
    clearHint();
    joker = false;
    round = {
      mode, kind, seed, state: E.deal(seed, mode), history: [], score: 0, moves: 0,
      elapsed: 0, started: false, won: false, reward: 0, doubled: false
    };
    nextMode = mode;
    nextKind = kind;
    lastTick = performance.now();
    persist();
    render();
    syncPause();
  }

  function notify(message) {
    const toast = $('toast');
    toast.textContent = message;
    // Keep notifications visible in the dialog's top layer when it is open.
    if (dialog.open) dialog.append(toast);
    else document.body.append(toast);
    toast.hidden = false;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  function sound(name) {
    if (!audio || !profile.sound || pauseReasons.has('ad') ||
        pauseReasons.has('platform') || document.hidden || audio.state !== 'running') return;
    const time = audio.currentTime;
    const melodies = { deal: [115, 151, 128], move: [250], home: [523, 784], win: [392, 523, 659, 784, 1047], flip: [185, 270] };
    const notes = melodies[name] || melodies.move;
    notes.forEach((hz, i) => {
      const start = time + i * (name === 'win' ? .12 : .035);
      const duration = name === 'win' ? .36 : name === 'home' ? .19 : .06;
      const gain = audio.createGain();
      if (name === 'deal') {
        const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let j = 0; j < samples.length; j++) samples[j] = Math.random() * 2 - 1;
        const noise = audio.createBufferSource();
        noise.buffer = buffer;
        const filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = hz * 9;
        noise.connect(filter).connect(gain);
        noise.start(start);
      } else {
        const tone = audio.createOscillator();
        tone.type = name === 'move' ? 'triangle' : 'sine';
        tone.frequency.setValueAtTime(hz, start);
        tone.connect(gain);
        tone.start(start);
        tone.stop(start + duration + .01);
      }
      gain.gain.setValueAtTime(.001, start);
      gain.gain.exponentialRampToValueAtTime(name === 'deal' ? .035 : .075, start + .01);
      gain.gain.exponentialRampToValueAtTime(.001, start + duration);
      gain.connect(audio.destination);
    });
  }

  function updateAudio() {
    if (!audio) return;
    const silent = !profile.sound || document.hidden || pauseReasons.has('platform') || pauseReasons.has('ad');
    if (silent) audio.suspend().catch(() => {});
    else audio.resume().catch(() => {});
  }
  function unlockAudio() {
    if (!profile.sound || audio) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      try { audio = new Context(); updateAudio(); } catch { /* Audio is optional. */ }
    }
  }
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('keydown', unlockAudio);

  function ticking() {
    return round?.started && !round.won && !pauseReasons.size;
  }
  function tick() {
    const now = performance.now();
    if (ticking()) round.elapsed += now - lastTick;
    lastTick = now;
    if (round) {
      const seconds = Math.floor(round.elapsed / 1000);
      $('timer').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }
  }
  function syncPause(reason, value) {
    tick();
    if (reason) {
      if (value) pauseReasons.add(reason);
      else pauseReasons.delete(reason);
    }
    document.body.classList.toggle('external-pause', pauseReasons.has('platform') || pauseReasons.has('ad'));
    SDK.gameplay(Boolean(ticking()));
    updateAudio();
  }
  document.addEventListener('visibilitychange', () => { syncPause('hidden', document.hidden); persist(); });
  window.addEventListener('pagehide', () => { tick(); persist(); });
  setInterval(tick, 250);
  setInterval(() => { if (ticking()) persist(); }, 5000);

  function makeCard(value, area, col, row) {
    const face = E.rank(value) - 1;
    const suit = E.suit(value);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card' + (value < 0 ? ' back' : suit % 2 ? ' red' : '');
    Object.assign(card.dataset, { card: Math.abs(value), area, col, row });
    card.setAttribute('aria-label', value < 0 ? 'Закрытая карта' : rankNames[face] + ', ' + suitNames[suit]);
    if (value < 0) card.innerHTML = '<span class="pip" aria-hidden="true">♠</span>';
    else {
      const index = ranks[face] + suits[suit];
      card.innerHTML = '<span class="index">' + index + '</span><span class="pip">' + suits[suit] +
        '</span><span class="index end">' + index + '</span>';
    }
    return card;
  }

  function renderStats() {
    $('coins').textContent = profile.coins;
    $('score').textContent = round.score;
    $('moves').textContent = round.moves;
    $('streak').textContent = profile.streak;
    const chest = profile.wins % 5;
    $('chest-label').textContent = 'До сундука: ' + chest + '/5 побед';
    $('chest-progress').value = chest;
    $('chest-progress').setAttribute('aria-label', $('chest-label').textContent);
    const soundButton = $('sound');
    if (soundButton.getAttribute('aria-pressed') !== String(profile.sound)) {
      soundButton.innerHTML = icon(profile.sound ? 'sound' : 'mute');
      soundButton.setAttribute('aria-pressed', profile.sound);
    }
    $('undo').disabled = locked || round.won || !round.history.length;
    $('hint').disabled = locked || round.won;
    $('joker').disabled = locked || round.won || E.allOpen(round.state);
    $('joker').setAttribute('aria-pressed', joker);
    $('new').disabled = locked;
    $('auto').hidden = round.won || !E.allOpen(round.state);
    $('auto').disabled = locked;
    $('auto').textContent = auto ? 'Автосбор...' : 'Автосбор';
    document.querySelectorAll('#header-modes button').forEach(button => {
      button.setAttribute('aria-pressed', Number(button.dataset.mode) === round.mode);
      button.disabled = locked;
    });
    $('undo').querySelector('small').textContent = profile.coins >= 5 ? '5 монет' : 'За видео';
    $('hint').querySelector('small').textContent = profile.coins >= 3 ? '3 монеты' : 'За видео';
    document.body.dataset.felt = profile.felt;
    document.body.dataset.back = profile.back;
    board.classList.toggle('joker', joker);
    tick();
  }

  function sizeTable() {
    const height = topRow.clientHeight;
    const room = Math.max(0, tableau.clientHeight - height);
    Array.from(tableau.children).forEach((el, col) => {
      const cards = round.state.table[col];
      const gaps = cards.slice(0, -1).map(card => card > 0 ? Math.max(15, height * .27) : Math.max(8, height * .145));
      const scale = Math.min(1, room / (gaps.reduce((sum, gap) => sum + gap, 0) || 1));
      let top = 0;
      el.querySelectorAll('.card').forEach((card, i) => {
        card.style.top = Math.round(top) + 'px';
        top += (gaps[i] || 0) * scale;
      });
    });
  }

  function render() {
    const state = round.state;
    const hasStock = state.stock.length > 0;
    const canRecycle = !hasStock && state.waste.length > 0;
    stockButton.classList.toggle('card', hasStock);
    stockButton.classList.toggle('back', hasStock);
    stockButton.classList.toggle('recycle', canRecycle);
    stockButton.disabled = !hasStock && !canRecycle;
    stockButton.setAttribute('aria-label', hasStock ? 'Взять из колоды: ' + state.stock.length + ' осталось'
      : canRecycle ? 'Вернуть сброс в колоду' : 'Колода пуста');
    const stockSymbol = stockButton.firstElementChild;
    stockSymbol.classList.toggle('pip', hasStock);
    if (hasStock) stockSymbol.textContent = '♠';
    else stockSymbol.innerHTML = icon(canRecycle ? 'recycle' : 'empty');

    topRow.querySelectorAll('.waste .card, .home .card').forEach(card => card.remove());
    const visible = state.waste.slice(-state.mode);
    visible.forEach((value, i) => {
      const card = makeCard(value, 'waste', 0, 0);
      const front = i === visible.length - 1;
      if (!front) { card.classList.add('peek'); card.tabIndex = -1; card.setAttribute('aria-hidden', 'true'); }
      card.style.transform = 'translateX(' + i * 18 + '%)';
      waste.append(card);
    });
    for (const home of homes) {
      const suit = Number(home.dataset.col);
      const height = state.home[suit];
      if (height) home.append(makeCard(13 * suit + height, 'home', suit, 0));
    }
    tableau.replaceChildren();
    state.table.forEach((cards, col) => {
      const el = document.createElement('div');
      el.className = 'pile table';
      Object.assign(el.dataset, { pile: 'table', col });
      const slot = document.createElement('span');
      slot.className = 'slot';
      slot.innerHTML = icon('empty');
      slot.setAttribute('aria-hidden', 'true');
      el.append(slot);
      tableau.append(el);
      cards.forEach((value, row) => {
        const card = makeCard(value, 'table', col, row);
        if (value < 0 && !joker) card.tabIndex = -1;
        el.append(card);
      });
    });
    renderStats();
    sizeTable();
  }

  const cardOnBoard = id => board.querySelector('.card[data-card="' + id + '"]');
  const pileOnBoard = ({ area, col }) => board.querySelector('[data-pile="' + area + '"][data-col="' + col + '"]');
  const fromCard = el => ({ area: el.dataset.area, col: Number(el.dataset.col), row: Number(el.dataset.row) });

  function ghost(el, rect) {
    const clone = el.cloneNode(true);
    clone.tabIndex = -1;
    clone.style.transform = '';
    Object.assign(clone.style, {
      left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px'
    });
    effects.append(clone);
    return clone;
  }
  function fly(target, from) {
    if (!target || !from || reduceMotion.matches || !target.animate) return;
    const to = target.getBoundingClientRect();
    const clone = ghost(target, from);
    target.style.visibility = 'hidden';
    const travel = clone.animate([
      { transform: 'translate(0,0) scale(1.035)' },
      { transform: 'translate(' + (to.left - from.left) + 'px,' + (to.top - from.top) + 'px)' }
    ], { duration: auto ? 120 : 230, easing: 'cubic-bezier(.2,.8,.25,1)' });
    const done = () => { clone.remove(); target.style.visibility = ''; };
    travel.finished.then(done, done);
  }
  function flip(target) {
    if (!target || reduceMotion.matches || !target.animate) return;
    const cover = ghost(makeCard(-Number(target.dataset.card), 'table', 0, 0), target.getBoundingClientRect());
    cover.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 105 })
      .finished.then(() => cover.remove(), () => cover.remove());
    target.animate([{ transform: 'scaleX(0)', opacity: 0 }, { transform: 'scaleX(1)', opacity: 1 }],
      { delay: 100, duration: 140, fill: 'backwards' });
  }
  function clearHint() {
    clearTimeout(highlightTimeout);
    board.querySelectorAll('.hint-glow').forEach(el => el.classList.remove('hint-glow'));
  }

  function perform(action, origins) {
    if (round.won) return false;
    const before = round.state;
    const next = E.apply(before, action);
    if (!next) return false;
    clearHint();
    let flipped;
    const points = { home: 10, table: 5 };
    if (action.type === 'move') {
      const moving = E.cardsAt(before, action.from);
      origins ||= moving.map(id => [id, cardOnBoard(id)?.getBoundingClientRect()]);
      if (action.from.area === 'table') {
        const reveal = before.table[action.from.col][action.from.row - 1];
        if (reveal < 0) flipped = -reveal;
      }
    } else if (action.type === 'draw' && before.stock.length) {
      const start = stockButton.getBoundingClientRect();
      origins = before.stock.slice(0, before.mode).map(id => [id, start]);
    } else if (action.type === 'joker') {
      flipped = -before.table[action.col][action.row];
      joker = false;
    }
    round.history.push({ state: before, score: round.score, moves: round.moves });
    if (action.type === 'move') {
      let delta = action.to.area === 'home' || action.from.area === 'waste' ? points[action.to.area] : 0;
      if (action.from.area === 'home') delta = -10;
      round.score = Math.max(0, round.score + delta + (flipped ? 5 : 0));
    } else if (action.type === 'draw' && !before.stock.length) round.score = Math.max(0, round.score - 20);
    round.state = next;
    round.moves++;
    round.started = true;
    persist();
    render();
    syncPause();
    origins?.forEach(([id, rect]) => fly(cardOnBoard(id), rect));
    if (flipped) flip(cardOnBoard(flipped));
    sound(action.type === 'draw' ? 'deal' : action.to?.area === 'home' ? 'home' : flipped ? 'flip' : 'move');
    if (E.won(next)) victory();
    return true;
  }

  function available() {
    return !locked && !dialog.open && !round.won && !document.hidden && !pauseReasons.has('platform');
  }
  function cancelDrag() {
    if (!drag) return;
    drag.clones.forEach(clone => clone.remove());
    drag.elements.forEach(el => { el.style.opacity = ''; });
    drag.target?.classList.remove('drop-target');
    drag = null;
  }
  board.addEventListener('pointerdown', event => {
    if (!available() || joker || !event.isPrimary || event.button !== 0) return;
    const el = event.target.closest('.card');
    if (!el || el.dataset.area === 'stock' || el.classList.contains('peek')) return;
    const from = fromCard(el);
    const cards = E.cardsAt(round.state, from);
    if (!cards.length) return;
    drag = { pointer: event.pointerId, from, cards, x: event.clientX, y: event.clientY, clones: [], elements: cards.map(cardOnBoard) };
  });
  window.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!available()) { cancelDrag(); return; }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.clones.length) {
      if (Math.hypot(dx, dy) < 7) return;
      drag.clones = drag.elements.map(el => {
        const clone = ghost(el, el.getBoundingClientRect());
        el.style.opacity = '.18';
        return clone;
      });
    }
    drag.clones.forEach(clone => { clone.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; });
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-pile]');
    const target = over && E.legal(round.state, { type: 'move', from: drag.from,
      to: { area: over.dataset.pile, col: Number(over.dataset.col) } }) ? over : null;
    drag.target?.classList.remove('drop-target');
    drag.target = target;
    target?.classList.add('drop-target');
  });
  window.addEventListener('pointerup', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const { from, target, clones, cards } = drag;
    const origins = clones.map((el, i) => [cards[i], el.getBoundingClientRect()]);
    cancelDrag();
    if (!clones.length) return;
    suppressClick = performance.now() + 300;
    if (target && available()) perform({ type: 'move', from,
      to: { area: target.dataset.pile, col: Number(target.dataset.col) } }, origins);
    else if (available()) origins.forEach(([id, rect]) => fly(cardOnBoard(id), rect));
  });
  window.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('blur', cancelDrag);
  board.addEventListener('click', event => {
    if (!available() || (event.detail && performance.now() < suppressClick)) return;
    const el = event.target.closest('[data-area]');
    if (!el) return;
    if (el.dataset.area === 'stock' && !joker) { perform({ type: 'draw' }); return; }
    const from = fromCard(el);
    if (joker) {
      const action = { type: 'joker', col: from.col, row: from.row };
      if (from.area === 'table' && E.legal(round.state, action)) {
        withAd(() => perform(action));
      }
      return;
    }
    const target = E.targets(round.state, from)[0];
    if (target?.to.area === 'home' && event.pointerType === 'mouse' && event.detail) return;
    if (target) perform(target);
    else if (!el.classList.contains('back')) notify('Нет доступного места для этой карты.');
  });
  board.addEventListener('dblclick', event => {
    if (!available() || joker || performance.now() < suppressClick) return;
    const el = event.target.closest('.card[data-area=table], .card[data-area=waste]');
    if (!el || el.classList.contains('peek')) return;
    const target = E.targets(round.state, fromCard(el))[0];
    if (target?.to.area === 'home') perform(target);
  });
  async function withAd(reward) {
    if (locked) return false;
    if (!SDK.adsAvailable()) { notify('Видео недоступно на этой площадке.'); return false; }
    locked = true;
    renderStats();
    try {
      const earned = await SDK.ad(true);
      if (earned) reward();
      else notify('Видео не завершено или недоступно.');
      return earned;
    } finally {
      locked = false;
      renderStats();
      dialog.querySelectorAll('[data-reward]').forEach(button => { button.disabled = false; });
    }
  }

  function buyBoost(cost, reward) {
    if (!available()) return;
    if (profile.coins < cost) { withAd(reward); return; }
    profile.coins -= cost;
    reward();
    persist(true);
    renderStats();
  }

  function spendUndo() {
    if (!available() || !round.history.length) return;
    buyBoost(5, () => {
      Object.assign(round, round.history.pop());
      joker = false;
      clearHint();
      sound('move');
      persist();
      render();
    });
  }

  function showHint() {
    if (!available()) return;
    const action = E.solve(round.state, 2200, true)?.[0] || E.hint(round.state);
    if (!action) { notify('Доступных ходов нет. Попробуйте отмену или джокера.'); return; }
    buyBoost(3, () => {
      clearHint();
      if (action.type === 'draw') {
        stockButton.classList.add('hint-glow');
        waste.firstElementChild.classList.add('hint-glow');
        notify(round.state.stock.length ? 'Возьмите карты из колоды.' : 'Верните сброс в колоду.');
      } else {
        const [id] = E.cardsAt(round.state, action.from);
        cardOnBoard(id)?.classList.add('hint-glow');
        const destination = pileOnBoard(action.to);
        destination?.lastElementChild?.classList.add('hint-glow');
      }
      highlightTimeout = setTimeout(clearHint, 3200);
    });
  }

  function selectJoker() {
    if (!available() || E.allOpen(round.state)) return;
    if (!joker && !SDK.adsAvailable()) { notify('Для джокера нужно доступное видео.'); return; }
    joker = !joker;
    render();
    if (joker) notify('Выберите закрытую карту в любом столбце.');
  }

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function autoFinish() {
    if (!available() || !E.allOpen(round.state)) return;
    cancelDrag();
    locked = auto = true;
    renderStats();
    await delay(32);
    try {
      const plan = E.solve(round.state, 13000) || E.solve(round.state, 35000, true);
      if (!plan) { notify('Автосбор не нашёл путь. Попробуйте отменить последние ходы.'); return; }
      for (const action of plan) {
        while (document.hidden || pauseReasons.has('platform')) await delay(250);
        perform(action);
        if (!reduceMotion.matches) await delay(105);
      }
    } finally {
      locked = auto = false;
      renderStats();
    }
  }

  function salute() {
    if (reduceMotion.matches || !Element.prototype.animate) return;
    const homeRects = homes.map(el => el.getBoundingClientRect());
    const height = window.innerHeight, width = window.innerWidth;
    for (let i = 0; i < 52; i++) {
      const source = homeRects[i % 4];
      setTimeout(() => {
        if (!round.won) return;
        const card = ghost(makeCard(i + 1, 'celebration', 0, 0), source);
        const keyframes = [];
        let x = 0, y = 0, velocityX = (Math.random() - .58) * 14, velocityY = -5 - Math.random() * 9;
        const spin = (Math.random() - .5) * 14;
        for (let frame = 0; frame <= 48; frame++) {
          keyframes.push({ transform: 'translate(' + x + 'px,' + y + 'px) rotate(' + spin * frame + 'deg)',
            opacity: frame < 37 ? 1 : (48 - frame) / 11 });
          x += velocityX;
          y += velocityY;
          velocityY += 1.18;
          if (source.top + y + source.height > height) {
            y = height - source.top - source.height;
            velocityY *= -.75;
          }
          if (source.left + x < 0 || source.left + x + source.width > width) velocityX *= -.95;
        }
        const animation = card.animate(keyframes, { duration: 2050, fill: 'forwards' });
        animation.finished.then(() => card.remove(), () => card.remove());
      }, i * 35);
    }
  }

  function victory() {
    round.won = true;
    profile.wins++;
    profile.finished++;
    profile.streak++;
    round.chest = profile.wins % 5 === 0 ? 100 : 0;
    round.autoBonus = auto ? 15 : 0;
    round.reward = 35 + round.autoBonus + round.chest;
    profile.coins += round.reward;
    persist(true);
    renderStats();
    syncPause();
    sound('win');
    salute();
    const wonRound = round;
    setTimeout(() => {
      if (round === wonRound && !dialog.open) showWin();
    }, reduceMotion.matches ? 70 : 1700);
  }

  function modal(title, body) {
    cancelDrag();
    $('toast').hidden = true;
    document.body.append($('toast'));
    dialog.innerHTML = '<button type="button" class="close" aria-label="Закрыть" data-command="close">' + icon('close') + '</button>' +
      '<h2 id="dialog-title">' + title + '</h2>' + body;
    if (!dialog.open) dialog.showModal();
    syncPause('dialog', true);
  }
  dialog.addEventListener('close', () => {
    $('toast').hidden = true;
    document.body.append($('toast'));
    syncPause('dialog', false);
  });

  function showWin() {
    const breakdown = [
      round.autoBonus ? 'Автосбор +' + round.autoBonus : '',
      round.chest ? 'Сундук за пять побед +' + round.chest : ''
    ].filter(Boolean).join(', ');
    modal('Пасьянс собран!', '<div class="win-coins">+' + round.reward + ' ' + icon('coin') + '</div>' +
      '<p>' + round.score + ' очков, ' + round.moves + ' ходов, ' + $('timer').textContent + '</p>' +
      (breakdown ? '<p>' + breakdown + '</p>' : '') +
      '<div class="dialog-actions">' +
      (round.doubled ? '<p>Двойная награда получена.</p>' : '<button type="button" class="primary" data-reward data-command="double">Удвоить награду (+' +
        round.reward + ' монет) за рекламу</button>') +
      '<button type="button" class="secondary" data-command="new">Новая игра</button></div>');
  }

  function showNew(mode = round.mode, kind = round.kind) {
    nextMode = mode;
    nextKind = kind;
    modal('Новая игра', '<h3>Карт за ход</h3><div class="options">' +
      '<button class="secondary" data-mode-choice="1">По 1 карте</button>' +
      '<button class="secondary" data-mode-choice="3">По 3 карты</button></div>' +
      '<h3>Тип расклада</h3><div class="options">' +
      '<button class="secondary" data-kind="solvable">Решаемый</button>' +
      '<button class="secondary" data-kind="random">Случайный</button></div>' +
      (round.started && !round.won ? '<p>Текущая партия завершится, и серия побед сбросится.</p>' : '') +
      '<div class="dialog-actions"><button class="primary" data-command="start">Новая игра</button></div>');
    updateChoices();
  }

  function updateChoices() {
    dialog.querySelectorAll('[data-mode-choice]').forEach(el => el.setAttribute('aria-pressed', Number(el.dataset.modeChoice) === nextMode));
    dialog.querySelectorAll('[data-kind]').forEach(el => el.setAttribute('aria-pressed', el.dataset.kind === nextKind));
  }

  async function startNew() {
    if (locked) return;
    const mode = nextMode;
    const kind = nextKind;
    locked = true;
    renderStats();
    dialog.querySelector('[data-command=start]').disabled = true;
    if (profile.finished - profile.lastAd >= 2 && SDK.adsAvailable()) {
      // Reserve the break before asking the platform, including if no fill is available.
      profile.lastAd = profile.finished;
      persist(true);
      await SDK.ad(false);
    }
    if (round.started && !round.won) {
      profile.streak = 0;
      persist(true);
    }
    if (dialog.open) dialog.close();
    syncPause('dialog', false);
    locked = false;
    createRound(mode, kind);
    sound('deal');
    if (!reduceMotion.matches) {
      const start = stockButton.getBoundingClientRect();
      tableau.querySelectorAll('.card').forEach(card => fly(card, start));
    }
  }

  function showMenu() {
    modal('Меню', '<p>Выберите режим раздачи или оформление стола.</p><div class="dialog-actions">' +
      '<button class="secondary" data-command="mode1">По 1 карте</button>' +
      '<button class="secondary" data-command="mode3">По 3 карты</button>' +
      '<button class="secondary" data-command="shop">Столы и рубашки (' + profile.coins + ' ' + icon('coin') + ')</button>' +
      '<button class="secondary" data-command="rules">Как играть</button>' +
      '<button class="secondary" data-command="share">Поделиться</button>' +
      (SDK.canFavorite() ? '<button class="secondary" data-command="favorite">В избранное</button>' : '') +
      (round.won ? '<button class="primary" data-command="win">Награда за победу</button>' : '') + '</div>');
  }

  function showRules() {
    modal('Как играть', '<p>Соберите четыре масти в верхних ячейках от туза до короля. На столе складывайте карты по убыванию, чередуя красные и чёрные масти. В пустой столбец можно положить короля или стопку, начинающуюся с короля.</p>' +
      '<p>Перетащите карту или коснитесь её, чтобы отправить в дом либо в другой столбец. Колода открывает одну или три карты за ход. Из сброса доступна верхняя карта, а пустую колоду можно пополнить сбросом.</p>' +
      '<p>Решаемый расклад имеет хотя бы один путь к победе. Когда открыты все карты стола, можно запустить автосбор. Каждые пять побед дают сундук с 100 монетами.</p>' +
      '<button class="secondary" data-command="menu">В меню</button>');
  }

  function shopOptions(items, type) {
    return '<div class="options">' + items.map(([id, title, price, color]) =>
      '<button class="option" data-item="' + id + '" data-item-type="' + type + '" aria-pressed="' + (profile[type] === id) + '">' +
      '<span class="swatch" style="--swatch:' + color + '" aria-hidden="true">' + (type === 'back' ? '♠' : '') + '</span>' +
      '<span>' + title + '<small>' + (profile[type] === id ? 'Выбрано' : profile.owned.includes(id) ? 'Куплено' : price + ' ' + icon('coin')) +
      '</small></span></button>').join('') + '</div>';
  }

  function showShop() {
    modal('Столы и рубашки', '<div class="dialog-actions"><strong class="wallet">' + profile.coins +
      ' ' + icon('coin') + '</strong><button class="primary" data-reward data-command="coins" aria-label="Получить 50 монет за видео">+50 монет ' +
      icon('video') + '</button></div><h3>Сукно</h3>' +
      shopOptions(themeItems, 'felt') + '<h3>Рубашки</h3>' + shopOptions(backItems, 'back'));
  }

  function selectItem(id, type) {
    const item = (type === 'felt' ? themeItems : backItems).find(([name]) => name === id);
    if (!item) return;
    if (!profile.owned.includes(id)) {
      if (profile.coins < item[2]) { notify('Не хватает монет.'); return; }
      profile.coins -= item[2];
      profile.owned.push(id);
    }
    profile[type] = id;
    persist(true);
    renderStats();
    showShop();
    dialog.querySelector('[data-item="' + id + '"]')?.focus();
  }

  async function share() {
    if (await SDK.share()) return;
    modal('Поделиться', '<p>Ссылка на игру</p><input id="share-link" aria-label="Ссылка на игру" readonly>' +
      '<div class="dialog-actions"><button class="primary" data-command="copy">Скопировать</button></div>');
    $('share-link').value = SDK.shareUrl();
    $('share-link').select();
  }

  const commands = {
    close: () => dialog.close(), menu: showMenu, shop: showShop, rules: showRules, new: () => showNew(),
    mode1: () => showNew(1), mode3: () => showNew(3), start: startNew, share, win: showWin,
    favorite: async () => notify(await SDK.favorite() ? 'Игра добавлена в избранное.' : 'Избранное сейчас недоступно.'),
    copy: async () => {
      try { await navigator.clipboard.writeText($('share-link').value); notify('Ссылка скопирована.'); }
      catch { $('share-link').select(); notify('Выделенную ссылку можно скопировать.'); }
    },
    coins: button => {
      button.disabled = true;
      withAd(() => { profile.coins += 50; persist(true); showShop(); });
    },
    double: button => {
      if (!round.won || round.doubled) return;
      button.disabled = true;
      withAd(() => { round.doubled = true; profile.coins += round.reward; persist(true); showWin(); });
    }
  };

  dialog.addEventListener('cancel', event => { if (locked) event.preventDefault(); });
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || locked) return;
    const { command, modeChoice, kind, item, itemType } = button.dataset;
    if (command) {
      commands[command]?.(button);
      if (button.hasAttribute('data-reward') && !locked) button.disabled = false;
    }
    if (modeChoice) { nextMode = Number(modeChoice); updateChoices(); }
    if (kind) { nextKind = kind; updateChoices(); }
    if (item) selectItem(item, itemType);
  });

  $('header-modes').addEventListener('click', event => {
    const mode = Number(event.target.closest('[data-mode]')?.dataset.mode);
    if (mode && mode !== round.mode && !locked) showNew(mode);
  });
  $('sound').addEventListener('click', () => {
    profile.sound = !profile.sound;
    unlockAudio();
    updateAudio();
    persist(true);
    renderStats();
    if (profile.sound) sound('home');
  });
  $('menu').addEventListener('click', () => { if (!locked) showMenu(); });
  $('shop').addEventListener('click', () => { if (!locked) showShop(); });
  $('new').addEventListener('click', () => showNew());
  $('auto').addEventListener('click', autoFinish);
  $('undo').addEventListener('click', spendUndo);
  $('hint').addEventListener('click', showHint);
  $('joker').addEventListener('click', selectJoker);
  new ResizeObserver(sizeTable).observe(tableau);
  if (!round) createRound(1, 'solvable');
  else render();
  syncPause('hidden', document.hidden);
  SDK.init(syncPause).then(remote => {
    if (remote && Number(remote.updated) > profile.updated) {
      profile = { ...baseProfile, ...remote };
      persist();
      renderStats();
      updateAudio();
    } else if (profile.updated) SDK.save(profile);
  });
  if (round.won) showWin();
})();
