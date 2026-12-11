import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('deferred payment, gift and renewal handlers cannot mutate a wallet even when called directly', async () => {
  for (const [file, handler] of [
    ['components/user/ThanhToan.jsx', 'handleProcessPayment'],
    ['components/user/ChiTietSach.jsx', 'handleConfirmGiftBook'],
    ['components/user/TuSachCn.jsx', 'confirmRenew'],
  ]) {
    const source = read(file);
    const expression = source.match(new RegExp('const ' + handler + ' = async \\(\\) => \\{([\\s\\S]*?)\\n\\};'));
    assert.ok(expression, 'Read the real closed handler: ' + handler);
    const messages = [];
    const context = { COMING_SOON: 'Coming soon', showToast: (...args) => messages.push(args),
      axiosInstance: { post: () => assert.fail('Deferred operation must not send an API mutation') },
      giftBookToRecipient: () => assert.fail('Gift must not charge'), checkoutWithPotato: () => assert.fail('Renewal must not charge') };
    await vm.runInNewContext('(async () => {' + expression[1] + '})()', context);
    assert.ok(messages.flat().some(text => String(text).includes('Coming soon')));
  }
});

test('legacy admin account callbacks no longer claim to save or reset a password', () => {
  const messages = [];
  const source = read('components/admin/js/admin-nav.js').replace(/^import .*;\r?\n/gm, '');
  const context = { window: { DB: { notify: (...args) => messages.push(args) } }, document: { addEventListener() {} } };
  vm.runInNewContext(source + '\nsaveAdminProfile(); submitChangePassword(); submitRecoverPassword();', context);
  assert.equal(messages.length, 3); assert.ok(messages.every(args => args[0].includes('Coming soon') && args[1] === 'info'));
});

test('analytics export dialogs offer only verified columns and preserve confirmed revenue', async () => {
  for (const name of ['reportPage', 'dashboardPage']) {
    let dialog;
    const context = { window: { halmExportDialog: config => { dialog = config; } },
      document: { addEventListener() {}, documentElement: { classList: { contains: () => true } } }, console, Date };
    const seed = name === 'reportPage'
      ? "analyticsData = {summaryCards: {}, charts: {revenueChart: {labels:['01/12/2026'], revenueData:[0.15]}, packageChart:{starterData:[1],vipData:[1],richData:[0]}}}; exportReport('excel');"
      : "dashboardData = {charts: {revenueChart: {labels:['01/12/2026'],revenue:[0.15]},packageChart:{labels:[],packageCounts:[]},categoryChart:{labels:[]}}}; exportOverview('excel');";
    vm.runInNewContext(read('components/admin/js/' + name + '.js') + '\n' + seed, context);
    assert.ok(dialog);
    assert.ok(dialog.columns.some(column => column.key === 'revenueMil'));
    assert.ok(dialog.columns.every(column => !/cost|profit|retention|readingtime|packageCount|topCategory/i.test(column.key)));
    assert.equal(dialog.data.filtered[0].revenueMil, 0.15);
    // A stale modal cannot force an unavailable column back into an export.
    await dialog.onExport('filtered', ['costMil'], 'excel');
  }
});

test('the reader never replaces a missing or broken book with unrelated sample content', () => {
  const source = read('components/user/DocSach.jsx');
  assert.doesNotMatch(source, /fetch\(['"`]\/sample\.(?:pdf|epub)/);
  assert.doesNotMatch(source, /await fetch\(samplePath\)/);
  assert.match(source, /loadAndRenderBook\(\)\.catch/);
  assert.match(source, /File sách chưa sẵn sàng/);
});

test('real offer and voucher actions stay enabled while top-ups lead to the manual wallet', () => {
  const source = read('components/user/UuDai.jsx');
  assert.match(source, /if \(modalConfig.offerId\) await addOfferToCart/);
  assert.match(source, /else if \(modalConfig.couponCode\) await applyCartCoupon/);
  assert.match(source, /onClick=\{\(\) => navigate\(MANUAL_TOPUP_PATH\)\}/);
  assert.equal(read('constants/featureAvailability.js').includes("'/canhan?tab=wallet'"), true);
});

test('user layout uses modular header search, legal footer modal, and buffered auth modal', () => {
  const layout = read('components/user/layout/UserLayout.jsx');
  const header = read('components/user/layout/UserHeader.jsx');
  const footer = read('components/user/layout/UserFooter.jsx');
  const authModal = read('components/common/AuthModal.jsx');
  assert.match(layout, /import UserHeader from '\.\/UserHeader'/);
  assert.match(layout, /import UserFooter from '\.\/UserFooter'/);
  assert.match(header, /navigate\(`\/danhmuc\?q=\$\{encodeURIComponent\(q\)\}`\)/);
  assert.match(footer, /openLegalModal\('privacy'\)/);
  assert.match(authModal, /__HALM_PENDING_AUTH_MODAL__/);
});

test('cart coupon badge updates discount from server quote and admin policy editor includes plans', () => {
  const cart = read('components/user/GioHang.jsx');
  const policyAdmin = read('components/admin/QLHangVaGia.jsx');
  assert.match(cart, /coupon-discount-text/);
  assert.match(cart, /result\.couponDiscountAmount/);
  assert.match(policyAdmin, /key:\s*'plans'/);
  assert.match(policyAdmin, /JSON\.stringify\(policy\.plans\)\s*!==\s*JSON\.stringify\(originalPolicy\.plans\)/);
  assert.match(policyAdmin, /status === 409/);
});
