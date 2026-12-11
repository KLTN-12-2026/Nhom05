import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchApiWithFallback } from './apiService';
import { createCoverageStore, subtractSpans, type Span } from './readerCoverage';
import { extractUsernameFromToken } from './userStorage';

export const coverageStore = createCoverageStore(AsyncStorage);
const prefix = '@halm_reader_coverage_v1:';
type SyncIssue = 'network' | 'access' | 'version';
const running = new Map<string, Promise<SyncIssue | undefined>>();
const retryAfter = new Map<string, number>();

export async function syncCoverage(onlyBook?: string, signal?: AbortSignal) {
  const token = await AsyncStorage.getItem('userToken');
  const account = extractUsernameFromToken(token);
  if (!token || !account || signal?.aborted) return;
  if (onlyBook) await coverageStore.settle();
  const current = async () => !signal?.aborted && await AsyncStorage.getItem('userToken') === token;
  const keys = await AsyncStorage.getAllKeys();
  let issue: SyncIssue | undefined;
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    const [owner, source, book, version] = JSON.parse(key.slice(prefix.length));
    if (owner !== account || source !== 'rental') continue;
    if (onlyBook ? book !== onlyBook : (retryAfter.get(key) ?? 0) > Date.now()) continue;
    if (!await current()) return;
    let existing = running.get(key);
    if (existing && !onlyBook) { await existing; continue; }
    // Gửi đánh giá cần đợi đợt đang chạy, rồi lấy lại phần mới ghi vào hàng đợi.
    while (existing) {
      await existing;
      if (!await current()) return;
      existing = running.get(key);
    }
    const flush = async () => {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) return;
      const total = JSON.parse(raw).total;
      // Chỉ gửi ảnh chụp hàng đợi ban đầu. Phần đọc thêm sẽ đi trong lượt kế tiếp.
      const saved = await coverageStore.restore(key, total);
      const pending = subtractSpans(saved.pending, saved.held ?? []);
      for (let i = 0; i < pending.length; i += 128) {
        if (!await current()) return;
        const spans = pending.slice(i, i + 128);
        const { data } = await fetchApiWithFallback<{
          contentVersion: string; offsetVersion: number; total: number; acknowledged: Span[];
        }>('/api/app/books/' + encodeURIComponent(book) + '/coverage', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal, timeout: 5000,
          data: { contentVersion: version, offsetVersion: 1, spans },
        }).catch(async error => {
          if (error?.response?.status === 403 && await current()) {
            // Sau khi bị từ chối quyền, chỉ lượt đọc mới mới mở lại các khoảng này.
            await coverageStore.hold(key, total, pending.slice(i));
          }
          throw error;
        });
        if (!await current()) return;
        if (data.contentVersion !== version || data.offsetVersion !== 1 || data.total !== total
          || JSON.stringify(data.acknowledged) !== JSON.stringify(spans)) throw new Error('Xác nhận tiến độ không khớp.');
        await coverageStore.acknowledge(key, total, spans);
      }
    };
    const task = flush().then(() => undefined).catch((error: { response?: {status?: number} }): SyncIssue | undefined => {
      if (!signal?.aborted) {
        const status = error.response?.status;
        retryAfter.set(key, Date.now() + (status === 403 || status === 409 || status === 400 ? 300000 : 10000));
        return status === 403 ? 'access' : status === 409 || status === 400 ? 'version' : 'network';
      }
    }).finally(() => running.delete(key));
    running.set(key, task);
    const result = await task;
    if (!issue || result === 'network') issue = result;
  }
  return issue;
}
