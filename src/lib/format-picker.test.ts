import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPickerSummaryLabel, getFirstName } from './format-picker';

test('formatPickerSummaryLabel formats empty, single, multi-same-platform, and multi-platform selections', () => {
  assert.equal(formatPickerSummaryLabel([]), 'Select formats');
  assert.equal(formatPickerSummaryLabel(['ig-story']), 'Instagram · Story 9:16');
  assert.equal(formatPickerSummaryLabel(['ig-story', 'ig-square']), 'Instagram · 2 formats');
  assert.equal(formatPickerSummaryLabel(['ig-story', 'wa-status']), '2 platforms · 2 formats');
});

test('getFirstName extracts clean first name from displayName or email', () => {
  assert.equal(getFirstName('Aryan Sharma', 'aryan@example.com'), 'Aryan');
  assert.equal(getFirstName('', 'aryansk1408@gmail.com'), 'Aryansk1408');
  assert.equal(getFirstName(null, null), 'Account');
});
