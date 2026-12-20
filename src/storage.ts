// Guarda as imagens prontas no IndexedDB, para a página de resultado ler.
// (O service worker não consegue criar links de download de Blob grandes.)

const DB_NAME = 'iframe-shot';
const STORE = 'captures';

export interface SavedCapture {
  id: string;
  createdAt: number;
  pageTitle: string;
  pageUrl: string;
  images: Blob[];
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCapture(c: SavedCapture): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    // Mantém só as últimas 5 capturas para não encher o disco.
    const all = store.getAll();
    all.onsuccess = () => {
      const old = (all.result as SavedCapture[]).sort((a, b) => b.createdAt - a.createdAt).slice(4);
      old.forEach((o) => store.delete(o.id));
      store.put(c);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadCapture(id: string): Promise<SavedCapture | undefined> {
  const db = await open();
  const result = await new Promise<SavedCapture | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result as SavedCapture | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}
