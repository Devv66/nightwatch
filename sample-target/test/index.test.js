import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, capitalize } from '../index.js';

test('add returns the sum of two numbers', () => {
  assert.strictEqual(add(2, 3), 5);
  assert.strictEqual(add(-1, 1), 0);
});

test('capitalize uppercases the first character', () => {
  assert.strictEqual(capitalize('night'), 'Night');
  assert.strictEqual(capitalize('watch'), 'Watch');
});
