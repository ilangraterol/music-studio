const DB_NAME = 'automusic-studio-glb-db';
const STORE_NAME = 'models';
const DEFAULT_GLB_KEY = 'default-piano-glb';
const DEFAULT_TV_GLB_KEY = 'default-tv-glb';

export interface PersistedGlbRecord {
  name: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

function openGlbDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Error al abrir IndexedDB'));
  });
}

export async function savePersistedGlbModel(
  name: string,
  buffer: ArrayBuffer,
  key: string = DEFAULT_GLB_KEY
): Promise<void> {
  try {
    const db = await openGlbDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: PersistedGlbRecord = {
        name,
        buffer,
        savedAt: Date.now(),
      };
      store.put(record, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Error al guardar GLB'));
    });
    db.close();
  } catch {
    // Ignorar errores de almacenamiento local sin interrumpir la sesión
  }
}

export async function loadPersistedGlbModel(
  key: string = DEFAULT_GLB_KEY
): Promise<PersistedGlbRecord | null> {
  try {
    const db = await openGlbDatabase();
    const record = await new Promise<PersistedGlbRecord | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () =>
          resolve((req.result as PersistedGlbRecord | undefined) ?? null);
        req.onerror = () =>
          reject(req.error ?? new Error('Error al leer GLB guardado'));
      }
    );
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearPersistedGlbModel(
  key: string = DEFAULT_GLB_KEY
): Promise<void> {
  try {
    const db = await openGlbDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Error al limpiar GLB guardado'));
    });
    db.close();
  } catch {
    // Ignorar errores de almacenamiento local
  }
}

export const savePersistedTvGlbModel = (name: string, buffer: ArrayBuffer) =>
  savePersistedGlbModel(name, buffer, DEFAULT_TV_GLB_KEY);

export const loadPersistedTvGlbModel = () =>
  loadPersistedGlbModel(DEFAULT_TV_GLB_KEY);

export const clearPersistedTvGlbModel = () =>
  clearPersistedGlbModel(DEFAULT_TV_GLB_KEY);

