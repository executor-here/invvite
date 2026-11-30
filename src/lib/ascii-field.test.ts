import test from 'node:test';
import assert from 'node:assert/strict';
import { getFormatFrameLines, isDevFlagEnabled } from './ascii-field';

test('getFormatFrameLines returns distinct box-drawing frames for aspect ratios', () => {
  const story = getFormatFrameLines('9:16');
  const portrait = getFormatFrameLines('3:4');
  const square = getFormatFrameLines('1:1');
  const wide = getFormatFrameLines('16:9');

  assert.equal(story.split('\n').length, 5);
  assert.equal(portrait.split('\n').length, 4);
  assert.equal(square.split('\n').length, 3);
  assert.equal(wide.split('\n').length, 3);
  assert.ok(wide.split('\n')[0].length > square.split('\n')[0].length);
});

test('isDevFlagEnabled defaults to false and enables only on ?dev=1', () => {
  assert.equal(isDevFlagEnabled(''), false);
  assert.equal(isDevFlagEnabled('?foo=bar'), false);
  assert.equal(isDevFlagEnabled('?dev=0'), false);
  assert.equal(isDevFlagEnabled('?dev=1'), true);
  assert.equal(isDevFlagEnabled('?foo=bar&dev=1'), true);
});
