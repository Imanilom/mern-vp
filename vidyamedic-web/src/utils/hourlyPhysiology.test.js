import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHourlySeries } from './hourlyPhysiology.js';

test('range aggregation includes earlier days even when today has readings', () => {
  const now = new Date(2025, 0, 3, 12);
  const samples = [
    { recorded_at: new Date(2025, 0, 2, 10).toISOString(), heart_rate_bpm: 60 },
    { recorded_at: new Date(2025, 0, 3, 10).toISOString(), heart_rate_bpm: 100 },
  ];

  const liveSeries = buildHourlySeries(samples, 'heart_rate_bpm', now);
  const rangeSeries = buildHourlySeries(samples, 'heart_rate_bpm', now, true);

  assert.equal(liveSeries.mode, 'today');
  assert.equal(liveSeries.points[10].value, 100);
  assert.equal(rangeSeries.mode, 'historical');
  assert.equal(rangeSeries.points[10].value, 80);
  assert.equal(rangeSeries.contributingDays, 2);
});
