import test from 'node:test';
import assert from 'node:assert/strict';
import { maskNumber, normalizeNumber } from '../src/shared/util/phone.js';

test('بياخد الرقم بأشكال مختلفة', () => {
  assert.equal(normalizeNumber('201234567890'), '201234567890');
  assert.equal(normalizeNumber('+20 123 456 7890'), '201234567890');
  assert.equal(normalizeNumber('00201234567890'), '201234567890');
  assert.equal(normalizeNumber('(20) 123-456-7890'), '201234567890');
});

test('بيرفض الصفر المحلي والكلام الفاضي', () => {
  assert.equal(normalizeNumber('01012345678'), null);
  assert.equal(normalizeNumber('abc'), null);
  assert.equal(normalizeNumber(''), null);
  assert.equal(normalizeNumber('12345'), null);
  assert.equal(normalizeNumber('1234567890123456'), null);
  assert.equal(normalizeNumber(undefined), null);
});

test('الرقم بيتخفي في العرض', () => {
  assert.equal(maskNumber('201234567890'), '+201••••890');
  assert.equal(maskNumber(''), '••••');
});
