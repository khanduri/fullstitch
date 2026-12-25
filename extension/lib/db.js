// Capture history, stored in the extension's own IndexedDB on this device.

const DB_NAME = 'fullstitch';
const DB_VERSION = 1;
const STORE = 'captures';

let dbPromise = null;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('createdAt', 'createdAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run(mode, operation) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = operation(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const addCapture = (capture) => run('readwrite', (store) => store.add(capture));

export const getCapture = (id) => run('readonly', (store) => store.get(id));

export const deleteCapture = (id) => run('readwrite', (store) => store.delete(id));

export async function listCaptures() {
  const captures = await run('readonly', (store) => store.index('createdAt').getAll());
  return captures.reverse();
}
