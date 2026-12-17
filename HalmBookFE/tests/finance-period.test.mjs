import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../src/components/admin/js/financePage.js', import.meta.url), 'utf8');

function report(period, revenue = 200000) {
  return {
    approvedRevenue: revenue, approvedCount: 1, pendingRevenue: 0, pendingCount: 0,
    totalPotatoes: 220, totalTxsCount: 1,
    periodConfigs: { [period]: {
      sub1: period, sub2: period, sub3: period,
      chart1: { labels: [period], data: [revenue / 1e6] },
      chart2: { labels: ['MoMo', 'ZaloPay', 'VietQR'], data: [0, 0, 100] },
      chart3: { labels: [period], data: [1] },
    } },
  };
}

function mount() {
  const charts = new Map();
  class Chart {
    static defaults = { font: {} };
    constructor(canvas, config) {
      this.canvas = canvas;
      charts.set(canvas, config);
    }
    destroy() { charts.delete(this.canvas); }
  }
  const elements = {};
  const document = {
    documentElement: { classList: { contains: () => false } },
    addEventListener() {},
    querySelectorAll: () => [],
    getElementById(id) { return elements[id] ??= { getContext: () => id }; },
  };
  const api = {
    getSummary: period => report(period),
    getTransactions: () => [{ code: 'TX-01', id: 1, status: 'approved', potatoes: 220, userName: 'A' }],
  };
  const window = { AdminFinanceAPI: api };
  vm.runInNewContext(script, { window, document, Chart });
  return { window, api, charts, elements };
}

test('a failed summary clears previous charts and cards while the actual transaction list remains available', async () => {
  const { window, api, charts, elements } = mount();
  assert.equal(await window.loadFinanceData(), true);
  assert.equal(charts.size, 3);
  assert.equal(elements.statTotalPotatoes.innerText, '220 🥔');
  api.getSummary = () => { throw new Error('offline'); };
  await window.setTimeFilter('30d');
  assert.equal(charts.size, 0);
  assert.equal(elements.statApprovedRevenue.innerText, '—');
  assert.match(elements.subFinChart2.innerText, /Không tải được/);
  assert.match(elements.transactionsTableBody.innerHTML, /TX-01/);
  assert.match(elements.transactionsTableBody.innerHTML, /220 🥔/);
  api.getSummary = period => report(period);
  await window.loadFinanceData();
  assert.equal(charts.size, 3);
  assert.equal(elements.subFinChart2.innerText, '30d');
});

test('a missing period or missing payment series never substitutes a different period or sample percentages', async () => {
  const { window, api, charts, elements } = mount();
  api.getSummary = () => report('7d');
  await window.setTimeFilter('all');
  assert.equal(charts.size, 0);
  assert.match(elements.subFinChart2.innerText, /Không tải được/);
  const incomplete = report('all');
  delete incomplete.periodConfigs.all.chart2;
  api.getSummary = () => incomplete;
  await window.loadFinanceData();
  assert.equal(charts.size, 2);
  assert.equal(charts.has('finChart2'), false);
  assert.match(elements.subFinChart2.innerText, /Không tải được/);
});

test('an empty period stays zero with pending rows from earlier periods and a table failure is isolated', async () => {
  const { window, api, charts, elements } = mount();
  api.getSummary = period => ({ ...report(period, 0), totalTxsCount: 0, approvedCount: 0, totalPotatoes: 0 });
  api.getTransactions = () => [{code: 'OLD', status: 'pending', id: 9}];
  await window.loadFinanceData();
  assert.equal(elements.statTotalTxsCount.innerText, '0 lượt giao dịch');
  assert.match(elements.transactionsTableBody.innerHTML, /OLD/);
  api.getTransactions = () => Promise.reject(new Error('offline'));
  await window.loadFinanceData();
  assert.equal(charts.size, 3);
  assert.match(elements.transactionsTableBody.innerHTML, /Không tải được/);
  assert.doesNotMatch(elements.transactionsTableBody.innerHTML, /OLD/);
});

test('out-of-order responses and a late response after leaving the page cannot replace the current data', async () => {
  const { window, api, charts, elements } = mount();
  let resolveFirst;
  const delayed = new Promise(resolve => { resolveFirst = resolve; });
  api.getSummary = period => period === '1d' ? delayed : report(period, 20000);
  api.getTransactions = ({period}) => [{id: 1, code: period, status: 'approved'}];
  const first = window.setTimeFilter('1d');
  await window.setTimeFilter('30d');
  resolveFirst(report('1d'));
  await first;
  assert.equal(elements.subFinChart1.innerText, '30d');
  assert.equal(charts.get('finChart1').data.datasets[0].data[0], 0.02);
  assert.match(elements.transactionsTableBody.innerHTML, /30d/);
  const late = window.loadFinanceData();
  window.disposeFinancePage();
  await late;
  assert.equal(charts.size, 0);
});

test('a missing API does not read sample transactions from local storage', async () => {
  const { window, charts, elements } = mount();
  delete window.AdminFinanceAPI;
  window.DB = { getTransactions: () => [{ code: 'SAMPLE' }] };
  await window.loadFinanceData();
  assert.equal(charts.size, 0);
  assert.match(elements.transactionsTableBody.innerHTML, /Không tải được/);
  assert.doesNotMatch(elements.transactionsTableBody.innerHTML, /SAMPLE/);
});
