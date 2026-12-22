import { createWriteStream, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export class Logger {
  constructor(runsDir) {
    this.runsDir = runsDir;
    this.logPath = join(runsDir, 'nightwatch.log');
    this.jsonlPath = join(runsDir, 'steps.jsonl');
    this.stream = null;
    mkdirSync(runsDir, { recursive: true });
  }

  timestamp() {
    return new Date().toISOString();
  }

  openStream() {
    if (!this.stream) {
      this.stream = createWriteStream(this.logPath, { flags: 'a' });
    }
    return this.stream;
  }

  closeStream() {
    if (this.stream) {
      this.stream.end();
      this.stream = null;
    }
  }

  writeLine(message) {
    // Strip CR/LF so untrusted text (errors, file names) cannot forge
    // extra log lines.
    const safe = String(message).replace(/[\r\n]+/g, ' ');
    const line = `[${this.timestamp()}] ${safe}\n`;
    appendFileSync(this.logPath, line);
    if (this.stream) {
      this.stream.write(line);
    }
    return line;
  }

  writeJsonl(entry) {
    const line = JSON.stringify(entry) + '\n';
    appendFileSync(this.jsonlPath, line);
    return line;
  }

  log(message) {
    return this.writeLine(message);
  }

  step(stepName, details = {}) {
    const entry = {
      timestamp: this.timestamp(),
      step: stepName,
      ...details,
    };
    this.writeJsonl(entry);
    const detailText = Object.entries(details)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join(' ');
    return this.writeLine(`STEP ${stepName} ${detailText}`);
  }
}
