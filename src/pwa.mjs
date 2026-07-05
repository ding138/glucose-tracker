export const OFFLINE_STATUS = Object.freeze({
  ready: '离线功能已就绪',
  update: '离线资源已有新版本，请在方便时刷新页面更新。',
  failed: '离线功能暂未启用，可稍后重试',
});

export async function registerOffline({ serviceWorker, onStatus = () => {} }) {
  if (!serviceWorker?.register) return null;
  try {
    const registration = await serviceWorker.register('./sw.js');
    const observed = new WeakSet();

    const observeWorker = (worker) => {
      if (!worker || observed.has(worker)) return;
      observed.add(worker);
      const reportState = () => {
        if (worker.state === 'redundant') onStatus(OFFLINE_STATUS.failed);
        if (worker.state === 'activated') onStatus(OFFLINE_STATUS.ready);
        if (worker.state === 'installed' && registration.waiting) {
          onStatus(OFFLINE_STATUS.update);
        }
      };
      worker.addEventListener('statechange', reportState);
      worker.addEventListener('error', () => onStatus(OFFLINE_STATUS.failed));
      reportState();
    };

    if (registration.active) onStatus(OFFLINE_STATUS.ready);
    if (registration.waiting) onStatus(OFFLINE_STATUS.update);
    observeWorker(registration.installing);
    registration.addEventListener('updatefound', () => {
      if (registration.waiting) onStatus(OFFLINE_STATUS.update);
      observeWorker(registration.installing);
    });
    return registration;
  } catch {
    onStatus(OFFLINE_STATUS.failed);
    return null;
  }
}
