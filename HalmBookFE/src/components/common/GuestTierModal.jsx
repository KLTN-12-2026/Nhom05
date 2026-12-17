import { useRealtime } from '@/hooks/useRealtime';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getAllTiers } from '@/services/tierService';
import { openAuthModal } from './AuthModal';

const tierColors = {
  1: 'border-emerald-600/25 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300',
  2: 'border-sky-600/25 bg-sky-500/5 text-sky-700 dark:text-sky-300',
  3: 'border-amber-500/35 bg-amber-500/5 text-amber-800 dark:text-amber-300',
  4: 'border-violet-500/30 bg-violet-500/5 text-violet-700 dark:text-violet-300',
};

function TierCard({ tier }) {
  const { rankOrder, tierName, badgeIcon, requirementsText, discountPercent, upgradeReward } = tier;
  const requirement = requirementsText?.replace(/\b\d{4,}\b/g, value => Number(value).toLocaleString('vi-VN'));
  return (
    <li className={`rounded-2xl border p-4 ${tierColors[rankOrder] ?? tierColors[3]}`}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-current/10 text-2xl">
          {badgeIcon || <i className="ph-fill ph-medal" />}
        </span>
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em]">Cấp {rankOrder}</p>
          <h3 className="text-lg font-extrabold leading-snug text-stone-900 dark:text-[#FAF7F0]">{tierName}</h3>
        </div>
      </div>
      <p className="mt-3 text-sm font-medium text-stone-600 dark:text-stone-300">{requirement}</p>
      <dl className="mt-3 flex gap-5 border-t border-current/15 pt-3 text-xs font-semibold">
        <div>
          <dt className="text-stone-600 dark:text-stone-300">Giảm phí</dt>
          <dd className="mt-1 text-base font-extrabold">{discountPercent}%</dd>
        </div>
        <div className="border-l border-current/15 pl-5">
          <dt className="text-stone-600 dark:text-stone-300">Thưởng thăng hạng</dt>
          <dd className="mt-1 text-base font-extrabold">
            {upgradeReward > 0 ? `+${upgradeReward.toLocaleString('vi-VN')} Khoai` : '—'}
          </dd>
        </div>
      </dl>
    </li>
  );
}

function TierList() {
  const [tiers, setTiers] = useState(null);
  const pending = useRef(null);
    useRealtime('POLICY', () => { pending.current = null; setTiers(null); });
  useEffect(() => {
    if (tiers !== null) return;
    let active = true;
    // Share the in-flight request when StrictMode replays the mount effect.
    pending.current ??= getAllTiers();
    pending.current.then(data => {
      if (!active) return;
      const list = Array.isArray(data) ? [...data].sort((a, b) => a.rankOrder - b.rankOrder) : [];
      setTiers(list);
    }).catch(() => {
      if (active) setTiers([]);
    });
    return () => { active = false; };
  }, [tiers]);

  if (tiers === null) {
    return (
      <p role="status" className="flex min-h-40 items-center justify-center gap-2 text-sm">
        <i aria-hidden="true" className="ph-bold ph-spinner-gap motion-safe:animate-spin" />
        Đang tải quyền lợi thành viên…
      </p>
    );
  }

  if (!tiers.length) {
    return (
      <div className="py-10 text-center text-sm">
        <p role="alert">Chưa tải được thông tin các hạng thành viên.</p>
        <button
          type="button"
          onClick={() => { pending.current = null; setTiers(null); }}
          className="mt-3 cursor-pointer rounded-lg border border-[#D4AF37]/60 px-5 py-2 font-bold hover:bg-[#D4AF37]/10"
        >
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {tiers.map(tier => <TierCard key={tier.tierId} tier={tier} />)}
    </ul>
  );
}

export default function GuestTierModal({ onClose }) {
  const dialogRef = useRef(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      root.style.overflow = previousOverflow;
    };
  }, []);

  const showAuth = (mode) => {
    onClose();
    openAuthModal({ mode });
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby="guest-tier-title"
      aria-describedby="guest-tier-intro"
      onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto max-h-none w-[calc(100%-1.5rem)] max-w-2xl rounded-3xl bg-transparent p-0 text-stone-900 shadow-2xl backdrop:bg-black/65 backdrop:backdrop-blur-sm motion-safe:transition motion-safe:duration-200 motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0 dark:text-[#EDE9DF]"
    >
      <div className="flex max-h-[92dvh] flex-col overflow-hidden rounded-3xl border border-[#D4AF37]/30 bg-[#FFFEFA] dark:bg-[#181916]">
        <div className="relative shrink-0 px-4">
          <button
            type="button"
            aria-label="Đóng quyền lợi thành viên"
            onClick={onClose}
            className="absolute top-3 right-3 grid size-10 cursor-pointer place-items-center rounded-full text-lg transition-colors hover:bg-stone-500/15"
          >
            <i aria-hidden="true" className="ph-bold ph-x" />
          </button>
          <div className="pb-5 pt-6 text-center">
            <div aria-hidden="true" className="mb-2 flex items-center justify-center gap-3 text-[#B8860B] dark:text-[#D4AF37] [@media(max-height:440px)]:hidden">
              <span className="h-px w-12 bg-current/40" />
              <i className="ph-fill ph-trophy text-2xl" />
              <span className="h-px w-12 bg-current/40" />
            </div>
            <h2 id="guest-tier-title" className="text-xl font-extrabold sm:text-2xl">Khám phá hạng thành viên</h2>
            <p id="guest-tier-intro" className="mt-1.5 text-sm text-balance text-stone-600 dark:text-stone-300 [@media(max-height:440px)]:hidden">
              Đọc sách và tích lũy XP để mở khóa thêm quyền lợi.
            </p>
          </div>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6 sm:pb-6">
          <TierList />
        </div>
        <div className="flex shrink-0 justify-center gap-3 border-t border-stone-500/20 p-4 sm:px-6">
          <button
            type="button"
            onClick={() => showAuth('login')}
            className="min-h-11 flex-1 cursor-pointer rounded-xl border border-[#D4AF37]/60 text-sm font-bold text-amber-800 transition-colors hover:bg-[#D4AF37]/10 dark:text-[#D4AF37]"
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => showAuth('register')}
            className="min-h-11 flex-1 cursor-pointer rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#c59c2c] text-sm font-extrabold text-[#111210] transition hover:brightness-110"
          >
            Đăng ký ngay
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
