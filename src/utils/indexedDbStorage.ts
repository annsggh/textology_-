import type { HistoryEntry, SavedDocument } from "../types/textology";

const DB_NAME = "textology_db_v1";
const DB_VERSION = 1;
const STORE_DOCUMENTS = "documents";
const STORE_HISTORY = "history";
const STORE_META = "meta";

function openTextologyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
          db.createObjectStore(STORE_DOCUMENTS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_HISTORY)) {
          db.createObjectStore(STORE_HISTORY, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[] | null> {
  const db = await openTextologyDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function replaceAllInStore<T>(storeName: string, items: T[]): Promise<boolean> {
  const db = await openTextologyDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function idbGetMeta<T>(key: string): Promise<T | null> {
  const db = await openTextologyDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, "readonly");
      const store = tx.objectStore(STORE_META);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function idbSetMeta<T>(key: string, value: T | null): Promise<boolean> {
  const db = await openTextologyDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, "readwrite");
      const store = tx.objectStore(STORE_META);
      if (value === null) {
        store.delete(key);
      } else {
        store.put(value, key);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function idbLoadDocuments(): Promise<SavedDocument[] | null> {
  const rows = await getAllFromStore<SavedDocument>(STORE_DOCUMENTS);
  if (!rows) return null;
  return rows.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export async function idbSaveDocuments(docs: SavedDocument[]): Promise<boolean> {
  return replaceAllInStore(STORE_DOCUMENTS, docs);
}

export async function idbLoadHistory(): Promise<HistoryEntry[] | null> {
  const rows = await getAllFromStore<HistoryEntry>(STORE_HISTORY);
  if (!rows) return null;
  return rows.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

export async function idbSaveHistory(entries: HistoryEntry[]): Promise<boolean> {
  return replaceAllInStore(STORE_HISTORY, entries.slice(0, 60));
}

export async function idbClearAll(): Promise<void> {
  const db = await openTextologyDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_DOCUMENTS, STORE_HISTORY, STORE_META], "readwrite");
      tx.objectStore(STORE_DOCUMENTS).clear();
      tx.objectStore(STORE_HISTORY).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
