import assert from 'node:assert/strict';
import {parseCredentials, parseUsage, formatRemaining, levelFor, formatPct} from '../claude-usage@josue.dev/lib/usage.js';

// Credenciales
const c = parseCredentials(JSON.stringify({claudeAiOauth: {accessToken: 'abc', expiresAt: 1800000000000, subscriptionType: 'max'}}));
assert.equal(c.token, 'abc');
assert.equal(c.plan, 'max');
assert.equal(parseCredentials(JSON.stringify({claudeAiOauth: {accessToken: 'x', expiresAt: 1800000000}})).expiresAt, 1800000000000);
assert.throws(() => parseCredentials('{}'));

// Formato plano
const flat = parseUsage({
    five_hour: {utilization: 35.0, resets_at: '2026-02-06T22:00:00+00:00'},
    seven_day: {utilization: 14.0, resets_at: '2026-02-12T20:00:00+00:00'},
    seven_day_sonnet: {utilization: 39.0, resets_at: null},
    seven_day_opus: null,
    extra_usage: {is_enabled: true, monthly_limit: 100000, used_credits: 0.0, utilization: null},
});
assert.equal(flat.fiveHour.pct, 35);
assert.equal(flat.sevenDay.pct, 14);
assert.equal(flat.sevenDaySonnet.pct, 39);
assert.equal(flat.sevenDayOpus, null);
assert.equal(flat.extra.limit, 100000);
assert.equal(flat.fiveHour.resetsAt.toISOString(), '2026-02-06T22:00:00.000Z');

// "limits" como objeto con epoch en segundos
const obj = parseUsage({
    five_hour: null, seven_day: null,
    limits: {five_hour: {utilization_pct: 22, resets_at: 1762232399}, seven_day: {utilization_pct: 49.5, resets_at: 1762800000}},
});
assert.equal(obj.fiveHour.pct, 22);
assert.equal(obj.sevenDay.pct, 49.5);
assert.equal(obj.fiveHour.resetsAt.getTime(), 1762232399000);

// "limits" como array
const arr = parseUsage({
    five_hour: null, seven_day: null,
    limits: [{type: 'five_hour', utilization: 10, resets_at: '2026-11-07T22:00:00Z'}, {name: 'seven_day', utilization: 60}],
});
assert.equal(arr.fiveHour.pct, 10);
assert.equal(arr.sevenDay.pct, 60);

assert.throws(() => parseUsage({five_hour: null, seven_day: null}));

// Formato
const now = new Date('2026-11-07T20:00:00Z');
assert.equal(formatRemaining(new Date('2026-11-07T22:15:30Z'), now), '2h 15m');
assert.equal(formatRemaining(new Date('2026-11-10T00:00:00Z'), now), '2d 4h');
assert.equal(formatRemaining(new Date('2026-11-07T20:12:00Z'), now), '12m');
assert.equal(formatPct({pct: 34.6}), '35%');
assert.equal(formatPct(null), '--');
assert.equal(levelFor(80, 75, 90), 'warning');
assert.equal(levelFor(95, 75, 90), 'critical');
assert.equal(levelFor(10, 75, 90), 'normal');

console.log('OK: todas las pruebas pasan');
