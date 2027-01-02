export const DB_NAME = 'hufs-clock-bg-photos';
export const DB_VERSION = 1;
export const STORE_DISPLAY = 'display';
export const STORE_SOURCE = 'source';
export const STORE_META = 'meta';
export const MAX_PHOTOS = 5;

export class BgPhotoStoreError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'BgPhotoStoreError';
    this.code = code;
  }
}

function isQuotaError(err) {
  return (
    err?.name === 'QuotaExceededError' ||
    err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err?.code === 22
  );
}

function normalizeDbError(err, fallbackCode) {
  if (err instanceof BgPhotoStoreError) return err;
  if (isQuotaError(err)) {
    return new BgPhotoStoreError('quota', '저장 공간이 부족합니다.', { cause: err });
  }
  return new BgPhotoStoreError(fallbackCode, '사진 저장소 작업에 실패했습니다.', { cause: err });
}

function createPhotoId() {
  return crypto.randomUUID();
}

export function createBgPhotoStore(getIndexedDB = () => globalThis.indexedDB) {
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;

    const idb = typeof getIndexedDB === 'function' ? getIndexedDB() : getIndexedDB;
    if (!idb || typeof idb.open !== 'function') {
      return Promise.reject(new BgPhotoStoreError('unavailable', 'IndexedDB를 사용할 수 없습니다.'));
    }

    dbPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = idb.open(DB_NAME, DB_VERSION);
      } catch (err) {
        dbPromise = null;
        reject(new BgPhotoStoreError('unavailable', '사진 저장소를 열 수 없습니다.', { cause: err }));
        return;
      }

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_DISPLAY)) {
          db.createObjectStore(STORE_DISPLAY);
        }
        if (!db.objectStoreNames.contains(STORE_SOURCE)) {
          db.createObjectStore(STORE_SOURCE);
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        dbPromise = null;
        reject(new BgPhotoStoreError('unavailable', '사진 저장소를 열 수 없습니다.', { cause: req.error }));
      };

      req.onblocked = () => {
        dbPromise = null;
        reject(new BgPhotoStoreError('unavailable', '사진 저장소가 잠겨 있습니다.'));
      };
    });

    return dbPromise;
  }

  async function listPhotos() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([STORE_META], 'readonly');
      } catch (err) {
        reject(normalizeDbError(err, 'read'));
        return;
      }

      const req = tx.objectStore(STORE_META).getAll();
      let items = [];

      req.onsuccess = () => {
        items = Array.isArray(req.result) ? req.result : [];
      };
      req.onerror = () => {
        reject(normalizeDbError(req.error, 'read'));
      };
      tx.oncomplete = () => {
        const sorted = [...items].sort((a, b) => (a.createdAt - b.createdAt) || String(a.id).localeCompare(String(b.id)));
        resolve(sorted);
      };
      tx.onabort = () => reject(normalizeDbError(tx.error, 'read'));
      tx.onerror = () => reject(normalizeDbError(tx.error, 'read'));
    });
  }

  async function getBlob(storeName, id) {
    if (typeof id !== 'string' || id.length === 0) return null;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([storeName], 'readonly');
      } catch (err) {
        reject(normalizeDbError(err, 'read'));
        return;
      }

      const req = tx.objectStore(storeName).get(id);
      let value = null;

      req.onsuccess = () => {
        value = req.result ?? null;
      };
      req.onerror = () => {
        reject(normalizeDbError(req.error, 'read'));
      };
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(normalizeDbError(tx.error, 'read'));
      tx.onerror = () => reject(normalizeDbError(tx.error, 'read'));
    });
  }

  function getDisplay(id) {
    return getBlob(STORE_DISPLAY, id);
  }

  function getSource(id) {
    return getBlob(STORE_SOURCE, id);
  }

  async function addPhoto({ display, source, crop }) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([STORE_META, STORE_DISPLAY, STORE_SOURCE], 'readwrite');
      } catch (err) {
        reject(normalizeDbError(err, 'write'));
        return;
      }

      let settled = false;
      let abortReason = null;
      let createdMeta = null;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(normalizeDbError(err, 'write'));
      };

      const metaStore = tx.objectStore(STORE_META);
      const displayStore = tx.objectStore(STORE_DISPLAY);
      const sourceStore = tx.objectStore(STORE_SOURCE);

      const countReq = metaStore.count();
      countReq.onsuccess = () => {
        if (countReq.result >= MAX_PHOTOS) {
          abortReason = new BgPhotoStoreError('limit', '사진은 최대 5장까지 저장할 수 있습니다.');
          try {
            tx.abort();
          } catch {
            fail(abortReason);
          }
          return;
        }

        const id = createPhotoId();
        createdMeta = { id, crop, createdAt: Date.now() };

        try {
          const metaReq = metaStore.add(createdMeta);
          const displayReq = displayStore.put(display, id);
          const sourceReq = sourceStore.put(source, id);

          const onReqError = (e) => {
            const err = e?.target?.error;
            if (!abortReason && err) {
              abortReason = normalizeDbError(err, 'write');
            }
          };
          metaReq.onerror = onReqError;
          displayReq.onerror = onReqError;
          sourceReq.onerror = onReqError;
        } catch (err) {
          abortReason = normalizeDbError(err, 'write');
          try {
            tx.abort();
          } catch {
            fail(abortReason);
          }
        }
      };

      countReq.onerror = () => {
        if (!abortReason) abortReason = normalizeDbError(countReq.error, 'write');
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(createdMeta);
      };
      tx.onabort = () => fail(abortReason ?? tx.error);
      tx.onerror = () => fail(abortReason ?? tx.error);
    });
  }

  async function updateCrop(id, { display, crop }) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([STORE_META, STORE_DISPLAY], 'readwrite');
      } catch (err) {
        reject(normalizeDbError(err, 'write'));
        return;
      }

      let settled = false;
      let abortReason = null;
      let updatedMeta = null;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(normalizeDbError(err, 'write'));
      };

      const metaStore = tx.objectStore(STORE_META);
      const displayStore = tx.objectStore(STORE_DISPLAY);

      const getReq = metaStore.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (!existing) {
          abortReason = new BgPhotoStoreError('not_found', '사진을 찾을 수 없습니다.');
          try {
            tx.abort();
          } catch {
            fail(abortReason);
          }
          return;
        }

        updatedMeta = { ...existing, crop };
        try {
          const metaReq = metaStore.put(updatedMeta);
          const displayReq = displayStore.put(display, id);
          const onReqError = (e) => {
            const err = e?.target?.error;
            if (!abortReason && err) {
              abortReason = normalizeDbError(err, 'write');
            }
          };
          metaReq.onerror = onReqError;
          displayReq.onerror = onReqError;
        } catch (err) {
          abortReason = normalizeDbError(err, 'write');
          try {
            tx.abort();
          } catch {
            fail(abortReason);
          }
        }
      };

      getReq.onerror = () => {
        if (!abortReason) abortReason = normalizeDbError(getReq.error, 'write');
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(updatedMeta);
      };
      tx.onabort = () => fail(abortReason ?? tx.error);
      tx.onerror = () => fail(abortReason ?? tx.error);
    });
  }

  async function deletePhoto(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction([STORE_META, STORE_DISPLAY, STORE_SOURCE], 'readwrite');
      } catch (err) {
        reject(normalizeDbError(err, 'write'));
        return;
      }

      let settled = false;
      let abortReason = null;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(normalizeDbError(err, 'write'));
      };

      try {
        const r1 = tx.objectStore(STORE_META).delete(id);
        const r2 = tx.objectStore(STORE_DISPLAY).delete(id);
        const r3 = tx.objectStore(STORE_SOURCE).delete(id);
        const onReqError = (e) => {
          const err = e?.target?.error;
          if (!abortReason && err) {
            abortReason = normalizeDbError(err, 'write');
          }
        };
        r1.onerror = onReqError;
        r2.onerror = onReqError;
        r3.onerror = onReqError;
      } catch (err) {
        abortReason = normalizeDbError(err, 'write');
        try {
          tx.abort();
        } catch {
          fail(abortReason);
        }
      }

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      tx.onabort = () => fail(abortReason ?? tx.error);
      tx.onerror = () => fail(abortReason ?? tx.error);
    });
  }

  return {
    listPhotos,
    getDisplay,
    getSource,
    addPhoto,
    updateCrop,
    deletePhoto,
  };
}

const defaultStore = createBgPhotoStore();

export const listPhotos = (...args) => defaultStore.listPhotos(...args);
export const getDisplay = (...args) => defaultStore.getDisplay(...args);
export const getSource = (...args) => defaultStore.getSource(...args);
export const addPhoto = (...args) => defaultStore.addPhoto(...args);
export const updateCrop = (...args) => defaultStore.updateCrop(...args);
export const deletePhoto = (...args) => defaultStore.deletePhoto(...args);
