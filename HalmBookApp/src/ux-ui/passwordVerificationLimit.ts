import AsyncStorage from '@react-native-async-storage/async-storage';

const MAX_FAILURES = 5;
const LOCK_DURATION_MS = 60 * 60 * 1000;

type AttemptState = { failures: number; lockedUntil: number };

const keyFor = (username: string) => '@halm_password_attempts:' + encodeURIComponent(username);

export async function readPasswordVerificationLimit(username: string, now = Date.now()): Promise<AttemptState> {
  const raw = await AsyncStorage.getItem(keyFor(username));
  if (!raw) return { failures: 0, lockedUntil: 0 };

  const state = JSON.parse(raw) as AttemptState;
  if (state.lockedUntil && state.lockedUntil <= now) return { failures: 0, lockedUntil: 0 };
  return state;
}

export async function recordPasswordVerificationFailure(username: string, now = Date.now()) {
  const current = await readPasswordVerificationLimit(username, now);
  if (current.lockedUntil > now) return { remaining: 0, lockedUntil: current.lockedUntil };

  const failures = current.failures + 1;
  const remaining = Math.max(0, MAX_FAILURES - failures);
  const lockedUntil = remaining === 0 ? now + LOCK_DURATION_MS : 0;
  await AsyncStorage.setItem(keyFor(username), JSON.stringify({ failures, lockedUntil }));
  return { remaining, lockedUntil };
}

export function clearPasswordVerificationFailures(username: string) {
  return AsyncStorage.removeItem(keyFor(username));
}
