import { onRealtime, realtimeConnected } from '@/services/realtime';
import { loadStylesheet as loadExternalStylesheet, loadExternalScript } from '@/utils/externalAssets';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import './js/db.js';
import './js/admin-nav.js';




const ADMIN_STYLESHEETS = [
  'https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700;900&family=Inter:wght@400;500;600;700;800;900&display=swap',
  'https://unpkg.com/@phosphor-icons/web@2.1.1/src/regular/style.css',
  'https://unpkg.com/@phosphor-icons/web@2.1.1/src/bold/style.css',
  'https://unpkg.com/@phosphor-icons/web@2.1.1/src/fill/style.css',
  'https://unpkg.com/@phosphor-icons/web@2.1.1/src/duotone/style.css',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css'
];

const ADMIN_TAILWIND_CONFIG = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: '#2563eb',
        'brand-blue': '#2563eb',
        slate: {
          850: '#152033',
          950: '#0b1329',
        }
      },
      fontFamily: {
        sans: ['Roboto', 'Inter', 'sans-serif'],
        roboto: ['Roboto', 'sans-serif'],
        inter: ['Inter', 'sans-serif'],
      }
    }
  }
};





const livePages = {
  'TongQuan.html': ['ANALYTICS CATALOG', 'loadDashboardData'],
  'BaoCao&ThongKe.html': ['ANALYTICS CATALOG', 'loadReportData'],
  'QuanLyTaiChinh.html': ['FINANCE', 'loadFinanceData'],
  'GiaoDichThueSach.html': ['RENTALS CATALOG', 'loadRentals'],
  'ThongBaoHoTro.html': ['SUPPORT', 'loadTickets'],
};

export function useLegacyAdminPage(pageName, pageCode, needsChart = false) {
  const navigate = useNavigate();

  useEffect(() => {
    let disposed = false;
    let unsubscribe, fallback;
    const refreshLocal = event => {
      if (event.type === 'storage' && !event.key?.startsWith('halm_db_')) return;
      const page = livePages[pageName];
      if (!disposed && page) void window[page[1]]?.(true);
    };
    window.__HALM_ADMIN_NAVIGATE__ = navigate;
    window.__HALM_ADMIN_REACT__ = true;

    async function initializePage() {
      // 1. Đảm bảo nạp đầy đủ Phosphor Icons, FontAwesome và Google Fonts cho Admin
      ADMIN_STYLESHEETS.forEach(loadExternalStylesheet);

      // 2. Nạp Tailwind CDN kèm cấu hình Admin
      if (!window.tailwind) {
        window.tailwind = {
          config: ADMIN_TAILWIND_CONFIG
        };
      } else if (!window.tailwind.config || !window.tailwind.config.theme?.extend?.colors?.['brand-blue']) {
        window.tailwind.config = ADMIN_TAILWIND_CONFIG;
      }

      try {
        await loadExternalScript('https://cdn.tailwindcss.com', 'admin-tailwind-cdn');
      } catch (err) {
        console.warn('Lỗi khi nạp Tailwind CDN:', err);
      }

      // 3. Nạp Chart.js nếu trang yêu cầu biểu đồ
      if (needsChart && !window.Chart) {
        await loadExternalScript('https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js', 'admin-chartjs');
      }

      if (disposed) return;

      window.__HALM_ADMIN_PAGE__ = pageName;
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');

      try {
        if (typeof window.renderAdminLayout === 'function') {
          window.renderAdminLayout();
        }
        if (pageCode && pageCode.trim()) {
          window.eval(pageCode);
        }
        document.dispatchEvent(new Event('DOMContentLoaded'));
        const page = livePages[pageName];
        if (page) {
          const [topics, method] = page;
          const refresh = () => !disposed && window[method]?.(true);
          unsubscribe = onRealtime(topics, refresh);
          window.addEventListener('halm_db_updated', refreshLocal);
          window.addEventListener('storage', refreshLocal);
          if (method === 'loadTickets') {
            fallback = setInterval(() => { if (!realtimeConnected()) refresh(); }, 3500);
          }
        }

        // Yêu cầu Tailwind CDN quét lại DOM để áp dụng styles cho các element vừa tạo
        if (window.tailwind && typeof window.tailwind.refresh === 'function') {
          window.tailwind.refresh();
        }
      } catch (error) {
        console.error(`Không thể khởi tạo trang quản trị ${pageName}.`, error);
      }

      // Smooth reveal chống FOUC
      requestAnimationFrame(() => {
        document.querySelectorAll('.admin-page-root').forEach(el => el.classList.add('admin-ready'));
      });
      setTimeout(() => {
        document.querySelectorAll('.admin-page-root').forEach(el => el.classList.add('admin-ready'));
      }, 80);
    }

    initializePage();

    return () => {
      disposed = true;
      unsubscribe?.();
      window.removeEventListener('halm_db_updated', refreshLocal);
      window.removeEventListener('storage', refreshLocal);
      clearInterval(fallback);
      if (window.Chart && window.Chart.instances) {
        Object.values(window.Chart.instances).forEach((instance) => {
          try {
            instance?.destroy();
          } catch (_) {}
        });
      }
    };
  }, [pageName, pageCode, needsChart, navigate]);
}
