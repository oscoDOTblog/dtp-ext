const DB_NAME = "dtp-ext";
const LEGACY_DB_NAME = "dtp-os";
const DB_VERSION = 1;
const STORE_NAME = "wallpapers";

let dbPromise = null;

function openNamedDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function readAllRecords(db) {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE_NAME, "readonly")
      .objectStore(STORE_NAME)
      .getAll();
    request.onsuccess = () => resolve(request.result ?? []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Moves wallpapers saved before the dtp-os → dtp-ext rename. The old records
 * are cleared only after the copy commits, so a failure loses nothing and the
 * next open retries.
 */
async function migrateLegacyDatabase(db) {
  const databases = await indexedDB.databases();
  if (!databases.some(({ name }) => name === LEGACY_DB_NAME)) {
    return;
  }

  const legacyDb = await openNamedDatabase(LEGACY_DB_NAME);
  try {
    const records = await readAllRecords(legacyDb);
    if (records.length > 0) {
      const copyTx = db.transaction(STORE_NAME, "readwrite");
      const copied = transactionDone(copyTx);
      for (const record of records) {
        copyTx.objectStore(STORE_NAME).put(record);
      }
      await copied;

      const clearTx = legacyDb.transaction(STORE_NAME, "readwrite");
      const cleared = transactionDone(clearTx);
      clearTx.objectStore(STORE_NAME).clear();
      await cleared;
    }
  } finally {
    legacyDb.close();
  }

  // Not awaited: another open tab can hold this up, and the store is empty now.
  indexedDB.deleteDatabase(LEGACY_DB_NAME);
}

// Resolves only once migration is done: syncWallpaperOrderWithDatabase() drops
// ids it can't find, so callers must never see a half-migrated database.
function openDatabase() {
  if (!dbPromise) {
    dbPromise = openNamedDatabase(DB_NAME)
      .then(async (db) => {
        try {
          await migrateLegacyDatabase(db);
        } catch (error) {
          db.close();
          throw error;
        }
        return db;
      })
      .catch((error) => {
        dbPromise = null;
        throw error;
      });
  }
  return dbPromise;
}

function withStore(mode, operation) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);

        Promise.resolve(operation(store))
          .then(resolve)
          .catch(reject);

        tx.onerror = () => reject(tx.error);
      })
  );
}

export function getWallpaperById(id) {
  return withStore("readonly", (store) => {
    return new Promise((resolve, reject) => {
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  });
}

export function getAllWallpapers() {
  return withStore("readonly", (store) => {
    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(request.error);
    });
  });
}

export function putWallpaper(record) {
  return withStore("readwrite", (store) => {
    return new Promise((resolve, reject) => {
      const request = store.put(record);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  });
}

export function deleteWallpaper(id) {
  return withStore("readwrite", (store) => {
    return new Promise((resolve, reject) => {
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  });
}
