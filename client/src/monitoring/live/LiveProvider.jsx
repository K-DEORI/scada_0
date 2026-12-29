import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  liveStore, ensureLiveConnection, subscribeTag, getTagSnapshot,
  subscribeCatalog, getCatalogSnapshot, subscribeMeta, getMetaSnapshot, subscribeEvents,
} from './liveStore.js';

export function LiveProvider({ children }) {
  useEffect(() => { ensureLiveConnection(); }, []);
  return children;
}

export function useLiveTag(id) {
  useEffect(() => { ensureLiveConnection(); }, []);
  return useSyncExternalStore(
    (cb) => subscribeTag(id, cb),
    () => getTagSnapshot(id),
    () => undefined
  );
}

export function useLiveCatalog() {
  return useSyncExternalStore(subscribeCatalog, getCatalogSnapshot, () => []);
}

export function useLiveMeta() {
  return useSyncExternalStore(subscribeMeta, getMetaSnapshot, getMetaSnapshot);
}

export function useLiveStatus() {
  return useSyncExternalStore(
    subscribeMeta,
    () => getMetaSnapshot().status,
    () => 'connecting'
  );
}

export function useLiveStream(onEvent) {
  const ref = useRef(onEvent);
  ref.current = onEvent;
  const status = useLiveStatus();
  useEffect(() => {
    ensureLiveConnection();
    if (!onEvent) return undefined;
    return subscribeEvents((ev) => { try { ref.current?.(ev); } catch { /* ignore listener errors */ } });
  }, []);
  return status;
}

export function useLiveTags(ids) {
  const idsKey = ids.join('|');
  const [, force] = useState(0);
  useEffect(() => {
    ensureLiveConnection();
    const unsubs = ids.map((id) => subscribeTag(id, () => force((v) => v + 1)));
    return () => { for (const u of unsubs) u(); };
  }, [idsKey]);
  return ids.map(getTagSnapshot);
}

export function useFacilityIds(siteId, facilityType) {
  const catalog = useLiveCatalog();
  return useMemo(
    () => catalog.filter((t) => t.siteId === siteId && t.facilityType === facilityType).map((t) => t.id),
    [catalog, siteId, facilityType]
  );
}

export { liveStore };
