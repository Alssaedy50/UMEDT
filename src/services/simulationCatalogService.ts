import {
  UmedtDataSimulationCatalogEntry
} from '../types/simulation';
import { getConfiguredGitHubRawUrl } from './githubRepositoryService';

const REMOTE_SIMULATIONS_CATALOG_PATH = 'data/simulations.json';
const CACHED_CATALOG_KEY = 'umedt_remote_simulations_catalog_v1';

export function loadCachedRemoteSimulationCatalog(): UmedtDataSimulationCatalogEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CACHED_CATALOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UmedtDataSimulationCatalogEntry[]) : [];
  } catch {
    return [];
  }
}

function saveCachedRemoteSimulationCatalog(entries: UmedtDataSimulationCatalogEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CACHED_CATALOG_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota issues.
  }
}

function normalizeCatalogEntry(raw: unknown): UmedtDataSimulationCatalogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').trim();
  const title = String(obj.title || '').trim();
  const packagePath = String(obj.packagePath || '').trim().replace(/^\/+/, '');
  if (!id || !title || !packagePath || packagePath.includes('..')) {
    return null;
  }
  return {
    id,
    title,
    titleAr: typeof obj.titleAr === 'string' ? obj.titleAr.trim() : undefined,
    version: String(obj.version || '1.0.0').trim(),
    classification:
      obj.classification === 'validated_simulation'
        ? 'validated_simulation'
        : 'educational_animation',
    summaryAr: typeof obj.summaryAr === 'string' ? obj.summaryAr.trim() : title,
    packagePath,
    sizeBytes: typeof obj.sizeBytes === 'number' ? obj.sizeBytes : undefined,
    academicLinks:
      obj.academicLinks && typeof obj.academicLinks === 'object'
        ? (obj.academicLinks as UmedtDataSimulationCatalogEntry['academicLinks'])
        : undefined
  };
}

/**
 * Fetches optional simulation metadata from UMEDT-DATA (`data/simulations.json`).
 * Gracefully degrades to cached/empty list when offline or if the repository
 * has not published simulations yet.
 */
export async function fetchUmedtDataSimulationCatalog(): Promise<{
  entries: UmedtDataSimulationCatalogEntry[];
  fromCache: boolean;
}> {
  const url = getConfiguredGitHubRawUrl(REMOTE_SIMULATIONS_CATALOG_PATH);
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      return { entries: loadCachedRemoteSimulationCatalog(), fromCache: true };
    }
    const json = await res.json();
    const rawList = Array.isArray(json)
      ? json
      : Array.isArray((json as Record<string, unknown>)?.simulations)
        ? ((json as Record<string, unknown>).simulations as unknown[])
        : [];
    const normalized = rawList
      .map(normalizeCatalogEntry)
      .filter((item): item is UmedtDataSimulationCatalogEntry => Boolean(item));
    saveCachedRemoteSimulationCatalog(normalized);
    return { entries: normalized, fromCache: false };
  } catch {
    return { entries: loadCachedRemoteSimulationCatalog(), fromCache: true };
  }
}

export async function downloadUmedtDataSimulationZip(
  entry: UmedtDataSimulationCatalogEntry
): Promise<Uint8Array> {
  const safePath = entry.packagePath.replace(/^\/+/, '');
  if (!safePath || safePath.includes('..') || !safePath.toLowerCase().endsWith('.zip')) {
    throw new Error('Invalid simulation package path in UMEDT-DATA.');
  }
  const url = getConfiguredGitHubRawUrl(safePath);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Failed to download simulation package from UMEDT-DATA (HTTP ${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}
