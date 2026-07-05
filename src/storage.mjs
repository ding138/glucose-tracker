const DATABASE_NAME = 'glucose-tracker';
const DATABASE_VERSION = 1;
const STORE_NAMES = ['glucose', 'meals', 'settings'];

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionComplete(transaction, waitForAbort = false) {
  return new Promise((resolve, reject) => {
    let transactionError;
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => {
      transactionError = transaction.error ?? new Error('IndexedDB transaction failed');
      if (!waitForAbort) reject(transactionError);
    };
    transaction.onabort = () => reject(
      transaction.error ?? transactionError ?? new Error('IndexedDB transaction aborted'),
    );
  });
}

function ensureIndex(store, name, keyPath) {
  if (!store.indexNames.contains(name)) {
    store.createIndex(name, keyPath, { unique: true });
  }
}

function upgradeDatabase(request) {
  const database = request.result;

  let glucoseStore;
  if (database.objectStoreNames.contains('glucose')) {
    glucoseStore = request.transaction.objectStore('glucose');
  } else {
    glucoseStore = database.createObjectStore('glucose', { keyPath: 'id' });
  }
  ensureIndex(glucoseStore, 'dateSlot', ['date', 'slot']);

  let mealsStore;
  if (database.objectStoreNames.contains('meals')) {
    mealsStore = request.transaction.objectStore('meals');
  } else {
    mealsStore = database.createObjectStore('meals', { keyPath: 'id' });
  }
  ensureIndex(mealsStore, 'dateMeal', ['date', 'meal']);

  if (!database.objectStoreNames.contains('settings')) {
    database.createObjectStore('settings', { keyPath: 'key' });
  }
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    let settled = false;

    request.onupgradeneeded = () => upgradeDatabase(request);
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error('IndexedDB open failed'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('数据库升级被其他页面阻止'));
    };
  });
}

export async function listStore(database, storeName) {
  const transaction = database.transaction(storeName, 'readonly');
  const completed = transactionComplete(transaction);
  const requested = requestResult(transaction.objectStore(storeName).getAll());
  const [records] = await Promise.all([requested, completed]);
  return records;
}

export async function listAllStores(database) {
  const transaction = database.transaction(STORE_NAMES, 'readonly');
  const completed = transactionComplete(transaction);
  const requested = STORE_NAMES.map((storeName) => (
    requestResult(transaction.objectStore(storeName).getAll())
  ));
  const [records] = await Promise.all([Promise.all(requested), completed]);
  return Object.fromEntries(STORE_NAMES.map((storeName, index) => [storeName, records[index]]));
}

export async function putRecord(database, storeName, item, indexName, logicalKey) {
  const transaction = database.transaction(storeName, 'readwrite');
  const completed = transactionComplete(transaction);
  const store = transaction.objectStore(storeName);
  const stored = await Promise.race([
    requestResult(store.index(indexName).get(logicalKey)),
    completed.then(() => {
      throw new Error('IndexedDB transaction completed before lookup');
    }),
  ]);
  const next = stored
    ? { ...stored, ...item, id: stored.id, createdAt: stored.createdAt }
    : item;

  await Promise.all([requestResult(store.put(next)), completed]);
  return next;
}

export async function deleteRecord(database, storeName, id) {
  const transaction = database.transaction(storeName, 'readwrite');
  const completed = transactionComplete(transaction);
  const deleted = requestResult(transaction.objectStore(storeName).delete(id));
  await Promise.all([deleted, completed]);
}

export async function putSetting(database, key, value) {
  const item = { key, value };
  const transaction = database.transaction('settings', 'readwrite');
  const completed = transactionComplete(transaction);
  const written = requestResult(transaction.objectStore('settings').put(item));
  await Promise.all([written, completed]);
  return item;
}

export async function replaceAll(database, recordsByStore) {
  if (
    !recordsByStore
    || typeof recordsByStore !== 'object'
    || !STORE_NAMES.every((storeName) => Array.isArray(recordsByStore[storeName]))
  ) {
    throw new TypeError('replaceAll requires an array for every store');
  }

  const transaction = database.transaction(STORE_NAMES, 'readwrite');
  const completed = transactionComplete(transaction, true);
  const requests = [];

  try {
    for (const storeName of STORE_NAMES) {
      const store = transaction.objectStore(storeName);
      requests.push(store.clear());
      for (const item of recordsByStore[storeName]) {
        requests.push(store.put(item));
      }
    }
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      throw error;
    }
    try {
      await completed;
    } catch {
      // Reject with the synchronous operation error after rollback finishes.
    }
    throw error;
  }

  const operationOutcome = Promise.all(requests.map(requestResult)).then(
    () => ({ error: null }),
    (error) => ({ error }),
  );
  let transactionError = null;
  try {
    await completed;
  } catch (error) {
    transactionError = error;
  }
  const { error: operationError } = await operationOutcome;
  if (operationError) throw operationError;
  if (transactionError) throw transactionError;
}

export function mergeByLogicalKey(current, incoming, keyOf) {
  const records = new Map();

  for (const item of [...current, ...incoming]) {
    const key = keyOf(item);
    const previous = records.get(key);
    if (!previous || !previous.updatedAt || !item.updatedAt || item.updatedAt >= previous.updatedAt) {
      records.set(key, item);
    }
  }

  return [...records.values()];
}
