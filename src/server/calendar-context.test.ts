import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCalendarContextBlock,
  extractMentionedDates,
  formatDateLine,
  reconcileDateLine,
  resolveDatesInBrief,
} from './calendar-context.ts';

test('extractMentionedDates resolves ISO, Month Day, and Day Month formats to exact weekdays', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const results = extractMentionedDates(
    [
      'Dinner on 2026-11-28 at 7pm',
      'Opening night on Dec 5th and salon on 12 December 2026',
    ],
    now,
  );

  assert.equal(results.length, 3);
  assert.ok(results.some((r) => r.includes('Saturday, November 28, 2026')));
  assert.ok(results.some((r) => r.includes('Saturday, December 5, 2026')));
  assert.ok(results.some((r) => r.includes('Saturday, December 12, 2026')));
});

test('extractMentionedDates rolls past month/day without year forward to next year', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const results = extractMentionedDates(['Spring brunch on March 14'], now);

  assert.equal(results.length, 1);
  assert.ok(results[0].includes('Sunday, March 14, 2027'));
});

test('extractMentionedDates ignores impossible calendar dates like Feb 30', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const results = extractMentionedDates(['Party on February 30, 2026 or 2026-02-30'], now);
  assert.equal(results.length, 0);
});

test('buildCalendarContextBlock includes authoritative today date, 28-day table, and resolved brief dates', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const block = buildCalendarContextBlock(['Birthday on Nov 28, 2026'], now);

  assert.ok(block.includes('Today: Thursday, November 26, 2026'));
  assert.ok(block.includes('Next 28 days:'));
  assert.ok(block.includes('Thu Nov 26'));
  assert.ok(block.includes('Saturday, November 28, 2026'));
});

test('resolveDatesInBrief resolves relative phrases like this Saturday and next Thursday', () => {
  // Friday, November 27, 2026
  const today = new Date('2026-11-27T12:00:00Z');
  assert.deepEqual(resolveDatesInBrief('Rooftop dinner this Saturday evening', today), ['2026-11-28']);
  assert.deepEqual(resolveDatesInBrief('Gallery opening next Thursday at 7pm', today), ['2026-12-03']);
  assert.deepEqual(resolveDatesInBrief('Casual picnic tomorrow afternoon', today), ['2026-11-28']);
});

test('formatDateLine formats ISO YYYY-MM-DD in UTC as Weekday, Month day', () => {
  assert.equal(formatDateLine('2026-11-28'), 'Saturday, November 28');
  assert.equal(formatDateLine('2027-03-14'), 'Sunday, March 14');
});

test('reconcileDateLine enforces brief date or fixes wrong LLM weekday', () => {
  const today = new Date('2026-11-27T12:00:00Z');

  // Single brief date overrides wrong LLM dateLine completely
  assert.equal(
    reconcileDateLine('Friday, November 28', ['Dinner on Nov 28, 2026 at 7pm'], today),
    'Saturday, November 28',
  );

  // Brief with no date but LLM outputs wrong weekday for a date -> overwrites weekday
  assert.equal(
    reconcileDateLine('Monday, December 5, 2026', ['An evening gathering in Brooklyn'], today),
    'Saturday, December 5, 2026',
  );

  // Brief and LLM both have no concrete date -> preserves LLM dateLine
  assert.equal(
    reconcileDateLine('Late Autumn · 8 PM', ['Intimate listening session'], today),
    'Late Autumn · 8 PM',
  );
});
