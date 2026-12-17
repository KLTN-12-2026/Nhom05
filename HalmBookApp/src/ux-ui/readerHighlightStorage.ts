import AsyncStorage from '@react-native-async-storage/async-storage';
import type { HighlightItem } from './readerHighlights';

const pendingWrites = new Map<string, Promise<void>>();

export async function readHighlightData(key: string) {
  await pendingWrites.get(key);
  return AsyncStorage.getItem(key);
}

export function writeHighlightData(key: string, highlights: HighlightItem[]) {
  const data = JSON.stringify(highlights);
  const write = (pendingWrites.get(key) ?? Promise.resolve())
    .then(() => AsyncStorage.setItem(key, data));
  // A failed save must reach its caller, but must not block later reads or retries.
  const pending = write.catch(() => {})
    .finally(() => {
      if (pendingWrites.get(key) === pending) pendingWrites.delete(key);
    });
  pendingWrites.set(key, pending);
  return write;
}
