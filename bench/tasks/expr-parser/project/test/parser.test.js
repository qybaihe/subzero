import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseExpression } from '../src/parser.js';

test('respects multiplication and addition precedence', () => {
  assert.equal(parseExpression('1 + 2 * 3'), 7);
  assert.equal(parseExpression('(1 + 2) * 3'), 9);
  assert.equal(parseExpression('2 + 3 * (4 - 1)'), 11);
});

test('handles single subtraction and division', () => {
  assert.equal(parseExpression('10 - 3'), 7);
  assert.equal(parseExpression('100 / 10'), 10);
});

test('handles whitespace and decimal literals', () => {
  assert.equal(parseExpression('  12 + 4 / 2  '), 14);
  assert.equal(parseExpression('1.5 * 2 + 0.25'), 3.25);
  assert.equal(parseExpression('.5 + .25'), 0.75);
});

test('negates numeric literals', () => {
  assert.equal(parseExpression('-4 + 10'), 6);
  assert.equal(parseExpression('2 * -3 + 5'), -1);
});

test('subtracts chains from left to right', () => {
  assert.equal(parseExpression('10 - 3 - 2'), 5);
});

test('negates a parenthesized sum', () => {
  assert.equal(parseExpression('-(2 + 3)'), -5);
});

test('rejects malformed expressions', () => {
  assert.throws(() => parseExpression(''), SyntaxError);
  assert.throws(() => parseExpression('2 + * 3'), SyntaxError);
  assert.throws(() => parseExpression('(1 + 2'), SyntaxError);
  assert.throws(() => parseExpression('3 4'), SyntaxError);
});

test('rejects division by zero', () => {
  assert.throws(() => parseExpression('5 / 0'), RangeError);
  assert.throws(() => parseExpression('8 / (3 - 3)'), RangeError);
});
