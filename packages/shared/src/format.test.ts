import assert from 'node:assert/strict';
import { zonedToIso, localDate, formatMinutes, formatClock, haversine} from './format';
assert.equal(zonedToIso('2026-12-04', '08:00', 'America/New_York'), '2026-12-04T13:00:00.000Z'); // EST
assert.equal(zonedToIso('2026-07-04', '08:00', 'America/New_York'), '2026-07-04T12:00:00.000Z'); // EDT
assert.equal(localDate(new Date('2026-12-05T03:00:00Z'), 'America/New_York'), '2026-12-04');
assert.equal(formatMinutes(425.4), '7h 05m');
assert.equal(formatClock(3723000), '01:02:03');
assert.ok(Math.abs(haversine(42.4084,-71.0120,42.4184,-71.0120) - 1112) < 2);
console.log('format tests passed');
