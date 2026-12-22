import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

export class Checkpoint {
  constructor(statePath) {
    this.statePath = statePath;
    mkdirSync(join(statePath, '..'), { recursive: true });
  }

  read() {
    if (!existsSync(this.statePath)) return null;
    try {
      const text = readFileSync(this.statePath, 'utf8');
      return JSON.parse(text);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  write(state) {
    const payload = JSON.stringify(state, null, 2);
    writeFileSync(this.statePath, payload, { mode: 0o600 });
    try {
      chmodSync(this.statePath, 0o600);
    } catch {
      // best effort on filesystems without POSIX permissions
    }
    return state;
  }

  initialState(target) {
    return {
      version: 1,
      target,
      startedAt: new Date().toISOString(),
      lastStep: null,
      findings: [],
      completedFindingIds: [],
      fixedFindingIds: [],
      failedFindingIds: [],
      needsAttentionFindingIds: [],
      tirionAvailable: null,
      reportWritten: false,
    };
  }
}
