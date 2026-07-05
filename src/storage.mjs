const DATABASE_NAME = 'glucose-tracker';
const DATABASE_VERSION = 1;
const STORE_NAMES = ['glucose', 'meals', 'settings'];

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(
      transaction.error ?? new Error('IndexedDB transaction failed'),
    );
    transaction.onabort = () => reject(
      transaction.error ?? new Error('IndexedDB transaction aborted'),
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
    let rejected = false;

    request.onupgradeneeded = () => upgradeDatabase(request);
    request.onsuccess = () => {
      if (rejected) {
        request.result.close();
        return;
      }
      resolve(request.result);
    };
    request.onerror = () => {
      rejected = true;
      reject(request.error ?? new Error('IndexedDB open failed'));
    };
    request.onblocked = () => {
      rejected = true;
      reject(request.error ?? new Error('IndexedDB open blocked'));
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

export async function replaceAll(database, recordsByStore) {
  const transaction = database.transaction(STORE_NAMES, 'readwrite');
  const completed = transactionComplete(transaction);
  const requests = [];

  for (const storeName of STORE_NAMES) {
    const store = transaction.objectStore(storeName);
    requests.push(requestResult(store.clear()));
    for (const item of recordsByStore[storeName] ?? []) {
      requests.push(requestResult(store.put(item)));
    }
  }

  await Promise.all([...requests, completed]);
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
