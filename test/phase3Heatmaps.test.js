import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let CalendarHeat;
let ActivityHeatmap;

before(async () => {
  vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  [CalendarHeat, ActivityHeatmap] = await Promise.all([
    vite.ssrLoadModule('/src/components/CalendarHeat.jsx').then((module) => module.default),
    vite.ssrLoadModule('/src/components/ActivityHeatmap.jsx').then((module) => module.default),
  ]);
});

after(async () => {
  await vite?.close();
});

test('calendar exposes its analysis dates and count through a native date control', () => {
  const firstDay = Date.UTC(2024, 3, 3);
  const lastDay = Date.UTC(2026, 5, 20);
  const calendar = { firstDay, lastDay, counts: new Map([[firstDay, 1], [lastDay, 3]]), maxCount: 3 };
  const markup = renderToStaticMarkup(createElement(CalendarHeat, { views: { all: { calendar } } }));
  const date = markup.match(/<input\b[^>]*type="date"[^>]*>/)?.[0];

  assert.match(markup, /<label[^>]*for="calendar-date"[^>]*>Calendar date<\/label>/);
  assert.match(date, /id="calendar-date"/);
  assert.match(date, /min="2024-04-03"/);
  assert.match(date, /max="2026-06-20"/);
  assert.match(date, /value="2024-04-03"/);
  assert.match(markup, /<p[^>]*role="status"[^>]*>.*April 3, 2024.*1 message<\/p>/);
});

test('activity exposes all hours and the peak count through native controls', () => {
  const computedGrid = Array.from({ length: 7 }, () => Array(24).fill(0));
  computedGrid[4][19] = 5;
  const markup = renderToStaticMarkup(createElement(ActivityHeatmap, { computedGrid }));
  const hourPicker = markup.match(/<select[^>]*id="activity-time"[^>]*>(.*?)<\/select>/)?.[1];

  assert.match(markup, /<label[^>]*for="activity-day"[^>]*>Activity day<\/label>/);
  assert.match(markup, /<label[^>]*for="activity-time"[^>]*>Activity hour<\/label>/);
  assert.equal(hourPicker?.match(/<option/g)?.length, 24);
  assert.match(hourPicker, /<option value="19" selected="">7 PM<\/option>/);
  assert.match(markup, /<p[^>]*role="status"[^>]*>.*Thursday at 7 PM.*5 messages<\/p>/);
});
