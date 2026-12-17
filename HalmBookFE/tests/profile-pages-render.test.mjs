import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { ROUTES } from '../src/constants/routes.js';

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  optimizeDeps: { noDiscovery: true },
  plugins: [{
    name: 'profile-page-fixtures',
    enforce: 'pre',
    transform(_, id) {
      if (id.endsWith('/layout/UserLayout.jsx')) return 'export default ({ children }) => children';
      if (id.endsWith('/hooks/useProfileStats.js')) return 'export const stats = {}; export default () => stats';
    },
  }],
});
after(() => vite.close());

// CaNhan renders its loading screen until a customer is available.
const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: key => key === 'halm_customer_cache' ? '{"customerName":"Demo","potatoBalance":99}' : null },
});
after(() => {
  if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
  else delete globalThis.localStorage;
});

const { stats } = await vite.ssrLoadModule('/src/hooks/useProfileStats.js');
const pages = [
  ['TuSachCn', ROUTES.MY_BOOKSHELF],
  ['TuSachCn', ROUTES.MY_BOOKSHELF + '?tab=personal'],
  ['CaNhan', ROUTES.PROFILE],
  ['HangTv', ROUTES.TIERS],
  ['NhiemVu', ROUTES.MISSIONS],
];

for (const [name, path] of pages) {
  test(path + ' renders all three shared counters, including zero balances', async () => {
    const { default: Page } = await vite.ssrLoadModule('/src/components/user/' + name + '.jsx');
    for (const [potatoBalance, activeBooks, availableVouchers] of [[12345, 7, 3], [0, 0, 0]]) {
      Object.assign(stats, { potatoBalance, activeBooks, availableVouchers });
      const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Page)));
      const cells = html.matchAll(/class="[^"]*\buser-sidebar-box\b[^"]*"[^>]*>\s*<span[^>]*>([^<]*)<\/span>\s*<span[^>]*>([^<]*)<\/span>/g);
      assert.deepEqual(Array.from(cells, ([, value, label]) => [label.trim(), value.trim()]), [
        ['Khoai', potatoBalance.toLocaleString('vi-VN')],
        ['Tủ Sách', String(activeBooks)],
        ['Voucher', String(availableVouchers)],
      ]);
    }
  });
}
