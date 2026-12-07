import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const keys = (lang) => Object.keys(JSON.parse(readFileSync(new URL(`../messages/${lang}.json`, import.meta.url)))).sort();

test('Bangla and English have the same keys', () => {
  assert.deepEqual(keys('bn'), keys('en'));
});
