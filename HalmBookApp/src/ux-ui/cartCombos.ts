import type { BookAccessDetail } from './rentalService';

export function groupCartItems<T extends { cartItemId: number; offerId?: string }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.offerId ? 'offer:' + item.offerId : 'item:' + item.cartItemId;
    const members = groups.get(key);
    if (members) members.push(item);
    else groups.set(key, [item]);
  }
  return Array.from(groups, ([key, members]) => ({ key, members }));
}

export function comboCheckoutChanges(
  items: { title: string; rentalDays: number }[],
  access: Pick<BookAccessDetail, 'checkedFromServer' | 'status' | 'hasAccess' | 'isForever'>[],
) {
  return items.flatMap((item, index) => {
    const grant = access[index];
    if (!grant?.checkedFromServer || !['NONE', 'ACTIVE', 'EXPIRED'].includes(grant.status)) {
      throw new Error('Chưa xác minh được quyền đọc của các sách trong combo. Vui lòng thử lại.');
    }
    if (!grant.hasAccess) return [];
    if (grant.isForever) throw new Error('Bạn đã sở hữu vĩnh viễn “' + item.title + '”. Hãy bỏ chọn combo chứa sách này.');
    const change = item.rentalDays === 36500 ? 'chuyển sang sở hữu vĩnh viễn' : 'gia hạn thêm ' + item.rentalDays + ' ngày';
    return [item.title + ' — ' + change];
  });
}
