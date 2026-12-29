const path = process.env.NEXT_PUBLIC_REWARDED_UNIT;
export const hasRewarded = Boolean(path);

export function watchRewarded(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (!path) return reject();
    let done = false;
    let granted = false;
    let cleanup = () => {};
    const finish = (success?: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      if (success === undefined) reject();
      else resolve(success);
    };
    const timer = window.setTimeout(() => finish(), 15000);
    function show() {
      if (done) return;
      googletag.cmd.push(() => {
        if (done) return;
        const slot = googletag.defineOutOfPageSlot(path!, googletag.enums.OutOfPageFormat.REWARDED);
        if (!slot) return finish();
        const ads = googletag.pubads();
        slot.addService(ads);
        const ready = (e: googletag.events.RewardedSlotReadyEvent) => {
          if (e.slot !== slot) return;
          if (!e.makeRewardedVisible()) return finish();
          clearTimeout(timer);
        };
        const grant = (e: googletag.events.RewardedSlotGrantedEvent) => { if (e.slot === slot) granted = true; };
        const close = (e: googletag.events.RewardedSlotClosedEvent) => { if (e.slot === slot) finish(granted); };
        const render = (e: googletag.events.SlotRenderEndedEvent) => { if (e.slot === slot && e.isEmpty) finish(); };
        ads.addEventListener('rewardedSlotReady', ready);
        ads.addEventListener('rewardedSlotGranted', grant);
        ads.addEventListener('rewardedSlotClosed', close);
        ads.addEventListener('slotRenderEnded', render);
        cleanup = () => {
          ads.removeEventListener('rewardedSlotReady', ready);
          ads.removeEventListener('rewardedSlotGranted', grant);
          ads.removeEventListener('rewardedSlotClosed', close);
          ads.removeEventListener('slotRenderEnded', render);
          googletag.destroySlots([slot]);
        };
        googletag.enableServices();
        googletag.display(slot);
      });
    }
    if (typeof googletag !== 'undefined') return show();
    const script = document.createElement('script');
    script.src = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';
    script.crossOrigin = 'anonymous';
    script.onload = show;
    script.onerror = () => finish();
    document.head.appendChild(script);
  });
}
