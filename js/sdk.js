(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  const platform = params.has('vk_app_id') || params.has('vk_platform')
    ? (params.get('vk_client') === 'ok' ? 'ok' : 'vk')
    : location.hostname.includes('yandex') || params.has('app-id') || params.has('lang') ? 'yandex' : 'local';
  const load = src => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(false), 4500);
    function finish(ok) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (!ok) script.remove();
      if (ok) resolve();
      else reject(new Error('SDK unavailable'));
    }
    script.src = src;
    script.onload = () => finish(true);
    script.onerror = () => finish(false);
    document.head.append(script);
  });
  let vk, ya, player, activeAd = false, running = false, markedRunning = false;
  let writes = Promise.resolve();
  let pause = () => {};

  function gameplay(value) {
    running = value;
    if (!ya || markedRunning === value) return;
    try {
      if (value) ya.features?.GameplayAPI?.start();
      else ya.features?.GameplayAPI?.stop();
      markedRunning = value;
    } catch { /* The game remains playable. */ }
  }

  async function init(onPause) {
    pause = onPause;
    try {
      if (platform === 'vk' || platform === 'ok') {
        await load('https://unpkg.com/@vkontakte/vk-bridge@2.15.10/dist/browser.min.js');
        const bridge = globalThis.vkBridge;
        if (!bridge) return null;
        await bridge.send('VKWebAppInit');
        vk = bridge;
        vk.subscribe(({ detail }) => {
          if (detail?.type === 'VKWebAppViewHide') pause('platform', true);
          if (detail?.type === 'VKWebAppViewRestore') pause('platform', false);
        });
      } else if (platform === 'yandex') {
        try { await load('/sdk.js'); } catch { /* Try the public SDK. */ }
        if (!globalThis.YaGames) await load('https://yandex.ru/games/sdk/v2');
        ya = await globalThis.YaGames.init();
        ya.features?.LoadingAPI?.ready();
        gameplay(running);
        player = await ya.getPlayer();
        const data = await player.getData(['klondike']);
        return data?.klondike || null;
      }
    } catch { /* Local persistence is always available. */ }
    return null;
  }

  function save(profile) {
    if (!player) return;
    const payload = JSON.parse(JSON.stringify(profile));
    writes = writes.catch(() => {}).then(() => player.setData({ klondike: payload })).catch(() => {});
  }

  async function ad(rewarded) {
    if (activeAd || (!vk && !ya?.adv)) return false;
    activeAd = true;
    pause('ad', true);
    try {
      if (vk) {
        const { result } = await vk.send('VKWebAppShowNativeAds', { ad_format: rewarded ? 'reward' : 'interstitial' });
        return result === true;
      }
      return await new Promise(resolve => {
        let earned = false;
        const callbacks = {
          onRewarded: () => { earned = true; },
          onClose: shown => resolve(rewarded ? earned : Boolean(shown)),
          onError: () => resolve(rewarded && earned),
          onOffline: () => resolve(false)
        };
        if (rewarded) ya.adv.showRewardedVideo({ callbacks });
        else ya.adv.showFullscreenAdv({ callbacks });
      });
    } catch {
      return false;
    } finally {
      activeAd = false;
      pause('ad', false);
    }
  }

  function shareUrl() {
    const appId = params.get('vk_app_id');
    if (/^\d+$/.test(appId || '')) {
      return platform === 'ok' ? 'https://ok.ru/app/' + appId : 'https://vk.com/app' + appId;
    }
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    return url.href;
  }

  async function share() {
    const url = shareUrl();
    if (platform === 'vk' && vk) {
      try { await vk.send('VKWebAppShare', { link: url }); return true; } catch { /* Offer the URL. */ }
    }
    if (navigator.share) {
      try { await navigator.share({ title: 'Пасьянс Косынка', url }); return true; }
      catch (error) { if (error.name === 'AbortError') return true; }
    }
    return false;
  }

  globalThis.GameSDK = {
    platform, init, gameplay, save, ad, share, shareUrl, adsAvailable: () => Boolean(vk || ya?.adv),
    canFavorite: () => platform === 'vk' && Boolean(vk?.supports?.('VKWebAppAddToFavorites')),
    favorite: async () => {
      try { return Boolean((await vk.send('VKWebAppAddToFavorites')).result); } catch { return false; }
    }
  };
})();
