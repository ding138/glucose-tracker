import { MAX_BACKUP_BYTES, createBackup, validateBackup } from './backup.mjs';

export class PersistenceBusyError extends Error {
  constructor() {
    super('数据操作进行中');
    this.name = 'PersistenceBusyError';
  }
}

export function createPersistenceCoordinator({ onStateChange = () => {} } = {}) {
  let active = false;
  return Object.freeze({
    isBusy() {
      return active;
    },
    async runExclusive(label, operation) {
      if (active) throw new PersistenceBusyError();
      if (typeof operation !== 'function') throw new TypeError('数据操作必须是函数');
      active = true;
      try {
        onStateChange(true, label);
        return await operation();
      } finally {
        active = false;
        onStateChange(false, label);
      }
    },
  });
}

function byteSize(value) {
  return new Blob([value]).size;
}

export async function buildBackupText(data, {
  blobToDataUrl,
  maxBytes = MAX_BACKUP_BYTES,
  exportedAt = new Date().toISOString(),
} = {}) {
  if (typeof blobToDataUrl !== 'function') throw new TypeError('需要照片转换函数');
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new TypeError('备份大小限制不正确');

  const meals = data.meals.map((meal) => ({ ...meal, photo: null }));
  const backup = createBackup({ ...data, meals }, exportedAt);
  let estimatedBytes = byteSize(JSON.stringify(backup));
  if (estimatedBytes > maxBytes) throw new Error('完整备份过大，不能超过 50MB');

  for (let index = 0; index < data.meals.length; index += 1) {
    const photo = data.meals[index].photo;
    if (photo === null || photo === undefined) continue;
    const dataUrl = await blobToDataUrl(photo);
    estimatedBytes += byteSize(JSON.stringify(dataUrl)) - byteSize('null');
    if (estimatedBytes > maxBytes) throw new Error('完整备份过大，不能超过 50MB');
    backup.meals[index].photo = dataUrl;
  }

  validateBackup(backup);
  const text = JSON.stringify(backup);
  if (byteSize(text) > maxBytes) throw new Error('完整备份过大，不能超过 50MB');
  return text;
}

export function createDownloadUrlRegistry({
  urlApi = URL,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  const pendingDownloadUrls = new Set();
  const timers = new Map();

  function revoke(url) {
    if (!pendingDownloadUrls.delete(url)) return;
    const timer = timers.get(url);
    if (timer !== undefined) {
      clearTimer(timer);
      timers.delete(url);
    }
    urlApi.revokeObjectURL(url);
  }

  return Object.freeze({
    pendingDownloadUrls,
    create(blob) {
      const url = urlApi.createObjectURL(blob);
      pendingDownloadUrls.add(url);
      return url;
    },
    releaseLater(url, delayMs = 60_000) {
      if (!pendingDownloadUrls.has(url)) return;
      const delay = Math.max(60_000, Number.isFinite(delayMs) ? delayMs : 60_000);
      const timer = setTimer(() => revoke(url), delay);
      timers.set(url, timer);
    },
    releaseAll() {
      for (const url of [...pendingDownloadUrls]) revoke(url);
    },
  });
}
