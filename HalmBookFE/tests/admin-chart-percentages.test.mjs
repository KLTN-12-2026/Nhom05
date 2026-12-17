import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Exercise the actual Chart.js label callbacks without requiring a browser canvas.
function renderDoughnut(page, canvasId, init, values) {
  let chart;
  function Chart(_, config) { chart = config; }
  Chart.defaults = { font: {} };
  Chart.overrides = { doughnut: { plugins: { legend: { labels: {
    generateLabels: chart => chart.data.labels.map((text, index) => ({ text, index })),
  } } } } };
  const document = {
    addEventListener() {},
    documentElement: { classList: { contains: () => false } },
    getElementById: id => id === canvasId ? { getContext: () => ({}) } : null,
  };
  const script = readFileSync(new URL('../src/components/admin/js/' + page + '.js', import.meta.url), 'utf8');
  vm.runInNewContext(script + '\n' + init, {
    window: {}, document, Chart, values: Object.freeze([...values]), labels: ['A', 'B', 'C'],
  });
  return chart;
}

for (const [page, canvas, init] of [
  ['financePage', 'finChart2', "currentPeriodConfigs = {'7d': {chart2: {labels, data: values}}}; initFinanceCharts('7d');"],
  ['dashboardPage', 'categoryDoughnutChart', "renderCharts({categoryChart: {labels, catPercentages: values}}, '1 Quý');"],
]) {
  test(page + ' displays two decimal places in legends and tooltips without rounding chart data', () => {
    for (const [values, expected] of [
      [[100 / 7, 600 / 7, 0], ['14.29%', '85.71%', '0.00%']],
      [[0, 0, 100], ['0.00%', '0.00%', '100.00%']],
    ]) {
      const chart = renderDoughnut(page, canvas, init, values);
      const { legend, tooltip } = chart.options.plugins;
      const items = legend.labels.generateLabels(chart);
      expected.forEach((percent, i) => {
        const label = chart.data.labels[i];
        assert.ok(items[i].text.includes(percent), items[i].text);
        assert.ok(tooltip.callbacks.label({ label, parsed: values[i] }).includes(percent));
      });
      assert.deepEqual(chart.data.datasets[0].data, values);
    }
  });
}
