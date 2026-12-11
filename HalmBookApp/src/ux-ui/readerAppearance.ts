import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = '@halm_reader_appearance_v1';
export type ReaderMode = 'continuous' | 'paged';
const defaults = {
  fontSize: 18, fontFamilyId: 'georgia', themeKey: 'paper', inkColor: null as string | null,
  readerMode: 'continuous' as ReaderMode,
};
type Appearance = typeof defaults;
type Storage = Pick<typeof AsyncStorage, 'getItem' | 'setItem'>;

export function createReaderAppearanceStore(storage: Storage) {
  let current = defaults;
  let changes: Partial<Appearance> = {};
  let load: Promise<void> | undefined;
  let writes = Promise.resolve();
  const listeners = new Set<(appearance: Appearance) => void>();
  const publish = () => { for (const listener of listeners) listener(current); };

  function hydrate() {
    if (!load) load = storage.getItem(KEY).then(raw => {
      const saved = raw ? JSON.parse(raw) : {};
      const fontSize = saved?.fontSize;
      current = {
        fontSize: Number.isInteger(fontSize) && fontSize >= 14 && fontSize <= 26 ? fontSize : defaults.fontSize,
        fontFamilyId: typeof saved?.fontFamilyId === 'string' ? saved.fontFamilyId : defaults.fontFamilyId,
        themeKey: typeof saved?.themeKey === 'string' ? saved.themeKey : defaults.themeKey,
        inkColor: typeof saved?.inkColor === 'string' && /^#[0-9a-f]{6}$/i.test(saved.inkColor) ? saved.inkColor : null,
        readerMode: saved?.readerMode === 'paged' ? 'paged' : defaults.readerMode,
        ...changes,
      };
      publish();
    }).catch(() => {});
    return load;
  }

  return {
    get: () => current,
    hydrate,
    subscribe(listener: (appearance: Appearance) => void) {
      listeners.add(listener);
      listener(current);
      void hydrate();
      return () => { listeners.delete(listener); };
    },
    update(patch: Partial<Appearance>) {
      changes = { ...changes, ...patch };
      current = { ...current, ...patch };
      publish();
      writes = writes.then(hydrate).then(() => storage.setItem(KEY, JSON.stringify(current))).catch(() => {});
      return writes;
    },
  };
}

const appearanceStore = createReaderAppearanceStore(AsyncStorage);
export const preloadReaderAppearance = appearanceStore.hydrate;

export function useReaderAppearance() {
  const [appearance, setAppearance] = useState(appearanceStore.get);
  useEffect(() => appearanceStore.subscribe(setAppearance), []);
  return { appearance, updateAppearance: appearanceStore.update };
}
