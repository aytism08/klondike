import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../js/engine.js';
import '../js/deals.js';

const E = globalThis.Klondike;
const draw = { type: 'draw' };
for (const mode of [1, 3]) {
  const seeds = globalThis.SolvableDeals[mode];
  assert.equal(new Set(seeds).size, 160);
  for (const seed of seeds) {
    let state = E.deal(seed, mode);
    const initial = JSON.stringify(state);
    assert.equal(new Set([...state.stock, ...state.table.flat().map(Math.abs)]).size, 52);
    assert.equal(state.stock.length, 24);
    assert.deepEqual(state.table.map(pile => pile.length), [1, 2, 3, 4, 5, 6, 7]);
    const original = state;
    const solution = E.solve(state, 2400);
    assert.ok(solution, 'Missing solution for ' + mode + '/' + seed);
    for (const action of solution) {
      assert.ok(E.legal(state, action));
      state = E.apply(state, action);
    }
    assert.ok(E.won(state));
    assert.equal(JSON.stringify(original), initial, 'Actions mutate the previous state');
  }
  let state = E.deal(20, mode);
  const stock = [...state.stock];
  state = E.apply(state, draw);
  assert.deepEqual(state.waste, stock.slice(0, mode));
  while (state.stock.length) state = E.apply(state, draw);
  assert.deepEqual(E.apply(state, draw).stock, stock);
}

const position = {
  mode: 1, home: [0, 0, 0, 0], waste: [1], stock: [],
  table: [[-5, 19, 5], [7], [-10, -11, 8], [], [], [], []]
};
const toSpades = { area: 'home', col: 0 };
const aceTable = { ...position, waste: [], table: [[1], [], [], [], [], [], []] };
for (const from of [{ area: 'stock', col: 0, row: 0 }, { area: 'table', col: 0, row: -1 }]) {
  assert.equal(E.apply(aceTable, { type: 'move', from, to: toSpades }), null);
}
assert.equal(E.apply(aceTable, { type: 'unknown', from: { area: 'table', col: 0, row: 0 }, to: toSpades }), null);
assert.equal(E.targets(position, { area: 'waste' })[0].to.area, 'home');
const moved = E.apply(position, { type: 'move', from: { area: 'table', col: 0, row: 1 }, to: { area: 'table', col: 1 } });
assert.deepEqual(moved.table[0], [5]);
assert.deepEqual(moved.table[1], [7, 19, 5]);
const revealed = E.apply(position, { type: 'joker', col: 2, row: 0 });
assert.deepEqual(revealed.table[2], [10, -11, 8]);
assert.deepEqual(E.cardsAt(revealed, { area: 'table', col: 2, row: 0 }), []);
assert.equal(E.apply(position, { type: 'joker', col: 2, row: 2 }), null);

const sdkScript = readFileSync(new URL('../js/sdk.js', import.meta.url), 'utf8');
function environment(url, globals = {}, failPrivate = false) {
  const scripts = [];
  const sandbox = {
    location: new URL(url), URL, URLSearchParams, navigator: {}, setTimeout, clearTimeout,
    document: {
      createElement: () => ({ remove() {} }),
      head: { append(script) {
        scripts.push(script.src);
        if (failPrivate && script.src === '/sdk.js') script.onerror();
        else script.onload();
      } }
    },
    ...globals
  };
  vm.runInNewContext(sdkScript, sandbox);
  return { sdk: sandbox.GameSDK, scripts };
}

for (const url of ['https://example.github.io/klondike/', 'file:///klondike/index.html']) {
  const { sdk, scripts } = environment(url);
  assert.equal(await sdk.init(() => {}), null);
  assert.equal(await sdk.ad(true), false);
  assert.deepEqual(scripts, []);
}

for (const client of ['vk', 'ok']) {
  const calls = [], pauses = [];
  let onEvent;
  const { sdk, scripts } = environment('https://example.test/?vk_app_id=42&lang=ru&vk_client=' + client, {
    vkBridge: {
      send(name, options) { calls.push([name, options]); return Promise.resolve({ result: true }); },
      subscribe(handler) { onEvent = handler; },
      supports: () => true
    }
  });
  await sdk.init((...args) => pauses.push(args));
  assert.equal(sdk.platform, client);
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /@vkontakte\/vk-bridge/);
  assert.equal(calls[0][0], 'VKWebAppInit');
  assert.equal(sdk.canFavorite(), client === 'vk');
  assert.equal(sdk.shareUrl(), client === 'ok' ? 'https://ok.ru/app/42' : 'https://vk.com/app42');
  onEvent({ detail: { type: 'VKWebAppViewHide' } });
  onEvent({ detail: { type: 'VKWebAppViewRestore' } });
  assert.equal(await sdk.ad(true), true);
  assert.equal(await sdk.ad(false), true);
  assert.deepEqual(calls.slice(1).map(([, options]) => options.ad_format), ['reward', 'interstitial']);
  assert.deepEqual(pauses, [['platform', true], ['platform', false], ['ad', true], ['ad', false], ['ad', true], ['ad', false]]);
}

const events = [];
let yaSandbox;
yaSandbox = environment('https://example.test/?app-id=123', {}, true);
assert.equal(yaSandbox.sdk.platform, 'yandex');
await yaSandbox.sdk.init(() => {});
assert.deepEqual(yaSandbox.scripts, ['/sdk.js', 'https://yandex.ru/games/sdk/v2']);
const player = { getData: async () => ({ klondike: { coins: 91 } }), setData: async data => { events.push(data.klondike.coins); } };
const ya = {
  features: { LoadingAPI: { ready: () => events.push('ready') }, GameplayAPI: { start: () => events.push('start') } },
  getPlayer: async () => player,
  adv: {
    showRewardedVideo({ callbacks }) { callbacks.onRewarded(); callbacks.onClose(); },
    showFullscreenAdv({ callbacks }) { callbacks.onClose(false); }
  }
};
const { sdk } = environment('https://games.yandex.ru/example', { YaGames: { init: async () => ya } });
assert.equal((await sdk.init(() => {})).coins, 91);
sdk.gameplay(true);
assert.equal(await sdk.ad(true), true);
assert.equal(await sdk.ad(false), false);
sdk.save({ coins: 100 });
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(events, ['ready', 'start', 100]);

console.log('320 certified deals replayed. Draw rules, moves, joker and SDK adapters passed.');
