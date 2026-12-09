import {
  InstalledSimulationRecord,
  SimulationAcademicLinks,
  SimulationAssetEntry
} from '../types/simulation';

const SIM_DB_NAME = 'umedt_simulations_db_v1';
const SIM_DB_VERSION = 1;
const STORE_SIMULATIONS = 'simulations';
const STORE_ASSETS = 'assets';
const SIM_INDEX_STORAGE_KEY = 'umedt_simulations_index_v1';

export const SIMULATIONS_UPDATED_EVENT = 'umedt:simulations-updated';

// In-memory fallback for non-browser / Node test environments where IndexedDB is unavailable.
const memorySimulations = new Map<string, InstalledSimulationRecord>();
const memoryAssets = new Map<string, SimulationAssetEntry>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function dispatchSimulationsUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SIMULATIONS_UPDATED_EVENT));
  }
}

function openSimulationsDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(SIM_DB_NAME, SIM_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_SIMULATIONS)) {
          db.createObjectStore(STORE_SIMULATIONS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          const assetStore = db.createObjectStore(STORE_ASSETS, { keyPath: 'key' });
          assetStore.createIndex('by_simId', 'simId', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function readLocalIndexMirror(): InstalledSimulationRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SIM_INDEX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InstalledSimulationRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalIndexMirror(records: InstalledSimulationRecord[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SIM_INDEX_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore quota errors; IndexedDB remains authoritative.
  }
}

function sortSimulations(records: InstalledSimulationRecord[]): InstalledSimulationRecord[] {
  return [...records].sort((a, b) =>
    String(b.updatedAt || b.installedAt || '').localeCompare(
      String(a.updatedAt || a.installedAt || '')
    )
  );
}

/**
 * Synchronous lightweight read of the cached simulation metadata index
 * for instant Mind Maps page rendering before IndexedDB hydration completes.
 */
export function loadCachedSimulationIndexSync(): InstalledSimulationRecord[] {
  if (!hasIndexedDb() && memorySimulations.size > 0) {
    return sortSimulations(Array.from(memorySimulations.values()));
  }
  return sortSimulations(readLocalIndexMirror());
}

export async function listInstalledSimulations(): Promise<InstalledSimulationRecord[]> {
  const db = await openSimulationsDb();
  if (!db) {
    const fallback = sortSimulations(
      memorySimulations.size > 0
        ? Array.from(memorySimulations.values())
        : readLocalIndexMirror()
    );
    return fallback;
  }

  return new Promise<InstalledSimulationRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_SIMULATIONS, 'readonly');
      const req = tx.objectStore(STORE_SIMULATIONS).getAll();
      req.onsuccess = () => {
        const list = sortSimulations(
          Array.isArray(req.result) ? (req.result as InstalledSimulationRecord[]) : []
        );
        writeLocalIndexMirror(list);
        resolve(list);
      };
      req.onerror = () => resolve(loadCachedSimulationIndexSync());
    } catch {
      resolve(loadCachedSimulationIndexSync());
    }
  });
}

export async function getInstalledSimulation(
  simId: string
): Promise<InstalledSimulationRecord | null> {
  const cleanId = String(simId || '').trim();
  if (!cleanId) return null;

  const db = await openSimulationsDb();
  if (!db) {
    return (
      memorySimulations.get(cleanId) ||
      readLocalIndexMirror().find((item) => item.id === cleanId) ||
      null
    );
  }

  return new Promise<InstalledSimulationRecord | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_SIMULATIONS, 'readonly');
      const req = tx.objectStore(STORE_SIMULATIONS).get(cleanId);
      req.onsuccess = () => resolve((req.result as InstalledSimulationRecord) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getSimulationAssets(simId: string): Promise<SimulationAssetEntry[]> {
  const cleanId = String(simId || '').trim();
  if (!cleanId) return [];

  const db = await openSimulationsDb();
  if (!db) {
    return Array.from(memoryAssets.values()).filter((entry) => entry.simId === cleanId);
  }

  return new Promise<SimulationAssetEntry[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_ASSETS, 'readonly');
      const index = tx.objectStore(STORE_ASSETS).index('by_simId');
      const req = index.getAll(IDBKeyRange.only(cleanId));
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SimulationAssetEntry[]) : [];
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export function inferAssetMimeType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.csv')) return 'text/csv; charset=utf-8';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  if (lower.endsWith('.gltf')) return 'model/gltf+json';
  if (lower.endsWith('.bin')) return 'application/octet-stream';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

export async function saveInstalledSimulationPackage(
  record: InstalledSimulationRecord,
  files: Record<string, Uint8Array>
): Promise<InstalledSimulationRecord> {
  const entries: SimulationAssetEntry[] = Object.entries(files).map(([path, data]) => ({
    key: `${record.id}::${path}`,
    simId: record.id,
    path,
    mimeType: inferAssetMimeType(path),
    data: new Uint8Array(data),
    sizeBytes: data.byteLength
  }));

  const db = await openSimulationsDb();
  if (!db) {
    // Replace existing assets for this simulation ID
    for (const [k, v] of memoryAssets.entries()) {
      if (v.simId === record.id) memoryAssets.delete(k);
    }
    memorySimulations.set(record.id, record);
    for (const entry of entries) {
      memoryAssets.set(entry.key, entry);
    }
    const all = sortSimulations(Array.from(memorySimulations.values()));
    writeLocalIndexMirror(all);
    dispatchSimulationsUpdated();
    return record;
  }

  // Delete stale assets for the same simId and store fresh package atomically in one transaction.
  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_SIMULATIONS, STORE_ASSETS], 'readwrite');
      const simStore = tx.objectStore(STORE_SIMULATIONS);
      const assetStore = tx.objectStore(STORE_ASSETS);
      const bySimIdx = assetStore.index('by_simId');

      const cursorReq = bySimIdx.openKeyCursor(IDBKeyRange.only(record.id));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          assetStore.delete(cursor.primaryKey);
          cursor.continue();
        } else {
          simStore.put(record);
          for (const entry of entries) {
            assetStore.put(entry);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to save simulation package to IndexedDB.'));
    } catch (err) {
      reject(err);
    }
  });

  const latest = await listInstalledSimulations();
  writeLocalIndexMirror(latest);
  dispatchSimulationsUpdated();
  return record;
}

export async function updateSimulationAcademicLinks(
  simId: string,
  academicLinks: SimulationAcademicLinks
): Promise<InstalledSimulationRecord | null> {
  const existing = await getInstalledSimulation(simId);
  if (!existing) return null;

  const updated: InstalledSimulationRecord = {
    ...existing,
    academicLinks: {
      academicLevel: academicLinks.academicLevel || '',
      academicTerm: academicLinks.academicTerm || '',
      blockId: academicLinks.blockId || '',
      subjectId: academicLinks.subjectId || '',
      topicId: academicLinks.topicId || ''
    },
    updatedAt: new Date().toISOString()
  };

  const db = await openSimulationsDb();
  if (!db) {
    memorySimulations.set(updated.id, updated);
    writeLocalIndexMirror(sortSimulations(Array.from(memorySimulations.values())));
    dispatchSimulationsUpdated();
    return updated;
  }

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_SIMULATIONS, 'readwrite');
      tx.objectStore(STORE_SIMULATIONS).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to update simulation academic links.'));
    } catch (err) {
      reject(err);
    }
  });

  const latest = await listInstalledSimulations();
  writeLocalIndexMirror(latest);
  dispatchSimulationsUpdated();
  return updated;
}

export async function deleteInstalledSimulation(simId: string): Promise<void> {
  const cleanId = String(simId || '').trim();
  if (!cleanId) return;

  const db = await openSimulationsDb();
  if (!db) {
    memorySimulations.delete(cleanId);
    for (const [k, v] of memoryAssets.entries()) {
      if (v.simId === cleanId) memoryAssets.delete(k);
    }
    writeLocalIndexMirror(sortSimulations(Array.from(memorySimulations.values())));
    dispatchSimulationsUpdated();
    return;
  }

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_SIMULATIONS, STORE_ASSETS], 'readwrite');
      const simStore = tx.objectStore(STORE_SIMULATIONS);
      const assetStore = tx.objectStore(STORE_ASSETS);
      const bySimIdx = assetStore.index('by_simId');

      const cursorReq = bySimIdx.openKeyCursor(IDBKeyRange.only(cleanId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          assetStore.delete(cursor.primaryKey);
          cursor.continue();
        } else {
          simStore.delete(cleanId);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete simulation package.'));
    } catch (err) {
      reject(err);
    }
  });

  const latest = await listInstalledSimulations();
  writeLocalIndexMirror(latest);
  dispatchSimulationsUpdated();
}

export function clearMemorySimulationCacheForTests(): void {
  memorySimulations.clear();
  memoryAssets.clear();
}
