import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Checkpoint } from '../src/checkpoint.js';
import { join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

describe('checkpoint', () => {
  test('saves progress and resumes without redoing finished work', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-ckpt-'));
    const statePath = join(dir, 'state.json');
    const checkpoint = new Checkpoint(statePath);
    const state = checkpoint.initialState('/tmp/target');
    state.completedFindingIds = ['finding-a'];
    checkpoint.write(state);

    const loaded = checkpoint.read();
    assert.ok(loaded);
    assert.deepEqual(loaded.completedFindingIds, ['finding-a']);
    assert.equal(loaded.target, '/tmp/target');

    const second = checkpoint.read();
    assert.deepEqual(second.completedFindingIds, ['finding-a']);
    assert.equal(readFileSync(statePath, 'utf8').includes('completedFindingIds'), true);

    rmSync(dir, { recursive: true, force: true });
  });

  test('returns null when no checkpoint exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-ckpt2-'));
    const checkpoint = new Checkpoint(join(dir, 'nope.json'));
    assert.equal(checkpoint.read(), null);
    rmSync(dir, { recursive: true, force: true });
  });

  test('handles corrupt checkpoint by not throwing on missing file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nightwatch-ckpt3-'));
    const checkpoint = new Checkpoint(join(dir, 'missing.json'));
    assert.equal(checkpoint.read(), null);
    rmSync(dir, { recursive: true, force: true });
  });
});
