(() => {
  'use strict';
  const rank = card => (Math.abs(card) - 1) % 13 + 1;
  const suit = card => Math.floor((Math.abs(card) - 1) / 13);
  const color = card => suit(card) % 2;
  const copy = state => ({
    mode: state.mode, stock: [...state.stock], waste: [...state.waste],
    table: state.table.map(pile => [...pile]), home: [...state.home]
  });

  function deal(seed, mode) {
    const deck = Array.from({ length: 52 }, (_, i) => i + 1);
    let random = seed >>> 0 || 1;
    for (let i = deck.length - 1; i > 0; i--) {
      random ^= random << 13;
      random ^= random >>> 17;
      random ^= random << 5;
      const j = (random >>> 0) % (i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const table = Array.from({ length: 7 }, () => []);
    for (let row = 0; row < 7; row++) {
      for (let col = row; col < 7; col++) table[col].push(deck.pop() * (row === col ? 1 : -1));
    }
    return { mode, table, stock: deck, waste: [], home: [0, 0, 0, 0] };
  }

  function cardsAt(state, from) {
    if (from.area === 'waste') return state.waste.length ? [state.waste.at(-1)] : [];
    if (from.area === 'home') {
      const height = state.home[from.col];
      return height ? [13 * from.col + height] : [];
    }
    if (from.area !== 'table' || !Number.isInteger(from.row) || from.row < 0) return [];
    const cards = state.table[from.col]?.slice(from.row) || [];
    return cards.every((card, i) => card > 0 && (!i || fits(card, cards[i - 1]))) ? cards : [];
  }

  const fits = (card, top) => rank(card) + 1 === rank(top) && color(card) !== color(top);
  const won = state => state.home.every(height => height === 13);
  const allOpen = state => state.table.every(pile => pile.every(card => card > 0));

  function legal(state, action) {
    if (!action) return false;
    if (action.type === 'draw') return Boolean(state.stock.length || state.waste.length);
    if (action.type === 'joker') return state.table[action.col]?.[action.row] < 0;
    if (action.type !== 'move' || !action.from || !action.to) return false;
    const { from, to } = action;
    if (from.area === to.area && from.col === to.col) return false;
    const cards = cardsAt(state, from);
    if (!cards.length) return false;
    const card = cards[0];
    if (to.area === 'home') return cards.length === 1 && suit(card) === to.col && rank(card) === state.home[to.col] + 1;
    if (to.area !== 'table' || !state.table[to.col]) return false;
    const top = state.table[to.col].at(-1);
    return top ? top > 0 && fits(card, top) : rank(card) === 13;
  }

  function apply(state, action) {
    if (!legal(state, action)) return null;
    const next = copy(state);
    if (action.type === 'draw') {
      if (next.stock.length) next.waste.push(...next.stock.splice(0, next.mode));
      else next.stock = next.waste.splice(0);
      return next;
    }
    if (action.type === 'joker') {
      next.table[action.col][action.row] *= -1;
      return next;
    }
    const { from, to } = action;
    const cards = cardsAt(next, from);
    if (from.area === 'waste') next.waste.pop();
    if (from.area === 'home') next.home[from.col]--;
    if (from.area === 'table') {
      const pile = next.table[from.col];
      pile.splice(from.row);
      if (pile.at(-1) < 0) pile[pile.length - 1] *= -1;
    }
    if (to.area === 'home') next.home[to.col]++;
    else next.table[to.col].push(...cards);
    return next;
  }

  function targets(state, from) {
    const [card] = cardsAt(state, from);
    if (!card) return [];
    const destinations = [];
    if (from.area !== 'home') destinations.push({ area: 'home', col: suit(card) });
    state.table.forEach((pile, col) => {
      const equivalent = !pile.length && from.area === 'table' && from.row === 0;
      if (!equivalent) destinations.push({ area: 'table', col });
    });
    return destinations.map(to => ({ type: 'move', from, to })).filter(move => legal(state, move));
  }

  function moves(state, allowHomeBack = false) {
    const result = targets(state, { area: 'waste' });
    state.table.forEach((pile, col) => {
      pile.forEach((card, row) => {
        if (card > 0) result.push(...targets(state, { area: 'table', col, row }));
      });
    });
    if (allowHomeBack) state.home.forEach((height, col) => {
      if (height) result.push(...targets(state, { area: 'home', col }));
    });
    if (legal(state, { type: 'draw' })) result.push({ type: 'draw' });
    return result;
  }

  function priority(state, action) {
    if (action.type === 'draw') return 0;
    const { from, to } = action;
    const reveals = from.area === 'table' && state.table[from.col][from.row - 1] < 0;
    if (to.area === 'home') {
      const [card] = cardsAt(state, from);
      const safe = state.home.every((height, s) => height >= rank(card) - (s % 2 === color(card) ? 3 : 2));
      return (safe ? 110 : 35) + (reveals ? 15 : 0);
    }
    if (reveals) return 95;
    if (from.area === 'waste') return 75;
    if (from.area === 'home') return -20;
    return from.row === 0 ? 50 : 15;
  }

  function hint(state) {
    return moves(state).sort((a, b) => priority(state, b) - priority(state, a))[0];
  }

  function solve(start, limit = 20000, allowHomeBack = false) {
    const visited = new Set();
    const path = [];
    function search(state) {
      if (won(state)) return true;
      if (visited.size >= limit || path.length >= 300) return false;
      const key = JSON.stringify([state.stock, state.waste, state.home, state.table.map(pile => pile.join(',')).sort()]);
      if (visited.has(key)) return false;
      visited.add(key);
      const options = moves(state, allowHomeBack).sort((a, b) => priority(state, b) - priority(state, a));
      for (const action of options) {
        path.push(action);
        if (search(apply(state, action))) return true;
        path.pop();
      }
      return false;
    }
    return search(start) ? path : null;
  }

  globalThis.Klondike = { rank, suit, deal, cardsAt, legal, apply, targets, hint, solve, allOpen, won };
})();
