import { useRealtimeSession } from '@/hooks/useRealtime';
import { useEffect } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import AppRoutes from '@/routes/AppRoutes';
import AccountLockedCountdownModal from '@/components/common/AccountLockedCountdownModal';
import CustomConfirmModal from '@/components/common/CustomConfirmModal';
import CustomExportModal from '@/components/common/CustomExportModal';
import GlobalToastNotification from '@/components/common/GlobalToastNotification';
import PageErrorBoundary from '@/components/common/PageErrorBoundary';

function RouteThemeManager() {
  const location = useLocation();
  useRealtimeSession();

  useEffect(() => {
    const isAdmin = location.pathname.startsWith('/admin');
    if (isAdmin) {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.classList.remove('light');
      document.documentElement.classList.add('dark');
      // Remove any runtime Tailwind v3 Play CDN script/styles so they never override Vite Tailwind v4 @layer utilities.
      document.querySelectorAll('script[src*="cdn.tailwindcss.com"]').forEach((el) => el.remove());
      document.querySelectorAll('head style').forEach((styleEl) => {
        const text = styleEl.textContent || '';
        if (text.includes('--tw-border-spacing-x') && text.includes('tailwindcss v3')) {
          styleEl.remove();
        }
      });
    }
  }, [location.pathname]);

  return null;
}

function GlobalCopyrightGuard() {
  const location = useLocation();

  useEffect(() => {
    const isAdmin = location.pathname.startsWith('/admin');
    const isReader = location.pathname.startsWith('/docsach');
    // DocSach renders DynamicWatermark with full DRM Privacy Shield; skip duplicate toasts there and skip Admin portal.
    if (isAdmin || isReader) return;

    const isEditable = (target) => {
      if (!target || !(target instanceof Element)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const notifyBlocked = (msg) => {
      if (window.halmToast?.warning) {
        window.halmToast.warning('Bảo vệ bản quyền', msg);
      }
    };

    const handleKeyDown = (e) => {
      const key = (e.key || '').toLowerCase();
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
        e.preventDefault();
        try { navigator.clipboard?.writeText?.(''); } catch {}
        notifyBlocked('Chụp màn hình đã bị vô hiệu hóa trên HALM BOOK.');
        return;
      }
      if (((e.ctrlKey || e.metaKey) && e.shiftKey && ['s', '3', '4', '5'].includes(key))
        || (e.metaKey && e.shiftKey)) {
        e.preventDefault();
        notifyBlocked('Phím tắt chụp màn hình đã bị chặn.');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'p' || key === 's')) {
        e.preventDefault();
        notifyBlocked('In và lưu trang bị vô hiệu hóa để bảo vệ bản quyền.');
        return;
      }
      if (isEditable(e.target)) return;
      if (((e.ctrlKey || e.metaKey) && ['c', 'x', 'u'].includes(key))
        || (e.ctrlKey && e.key === 'Insert')) {
        e.preventDefault();
        notifyBlocked('Sao chép (Ctrl+C) bị vô hiệu hóa để bảo vệ bản quyền.');
      }
    };

    const handleKeyUp = (e) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
        try { navigator.clipboard?.writeText?.(''); } catch {}
        notifyBlocked('Chụp màn hình đã bị vô hiệu hóa trên HALM BOOK.');
      }
    };

    const handleCopyOrCut = (e) => {
      if (isEditable(e.target)) return;
      e.preventDefault();
      if (e.clipboardData) {
        try { e.clipboardData.setData('text/plain', ''); } catch {}
      }
      notifyBlocked('Sao chép nội dung bị vô hiệu hóa để bảo vệ bản quyền.');
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('keyup', handleKeyUp, { capture: true });
    document.addEventListener('copy', handleCopyOrCut, { capture: true });
    document.addEventListener('cut', handleCopyOrCut, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      document.removeEventListener('copy', handleCopyOrCut, { capture: true });
      document.removeEventListener('cut', handleCopyOrCut, { capture: true });
    };
  }, [location.pathname]);

  return null;
}

function AppContent() {
  const location = useLocation();
  return (
    <PageErrorBoundary resetKey={location.pathname + location.search}>
      <AppRoutes />
    </PageErrorBoundary>
  );
}

function App() {
  return (
    <BrowserRouter>
      <RouteThemeManager />
      <GlobalCopyrightGuard />
      <AppContent />

      <AccountLockedCountdownModal />
      <CustomConfirmModal />
      <CustomExportModal />
      <GlobalToastNotification />
    </BrowserRouter>
  );
}

export default App;
