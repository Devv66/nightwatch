import { readFileSync } from 'node:fs';

const DEFAULTS = {
  target: './sample-target',
  hours: 6,
  intervalMinutes: 30,
  minutes: null,
  useOmegaMemory: true,
};

function envBoolean(value, fallback) {
  if (value === undefined || value === null) return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return fallback;
}

function envNumber(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// Bounds keep a typo or hostile environment from turning the night loop
// into a busy loop (zero/negative interval) or an effectively endless run.
function clamp(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function loadConfig(argv = {}) {
  const target = argv.target || process.env.NIGHTWATCH_TARGET || DEFAULTS.target;
  const hours = clamp(envNumber(argv.hours, envNumber(process.env.NIGHTWATCH_HOURS, DEFAULTS.hours)), 0.01, 48, DEFAULTS.hours);
  const intervalMinutes = clamp(
    envNumber(argv.intervalMinutes, envNumber(process.env.NIGHTWATCH_INTERVAL_MINUTES, DEFAULTS.intervalMinutes)),
    1,
    24 * 60,
    DEFAULTS.intervalMinutes,
  );
  let minutes = argv.minutes;
  if (minutes === undefined || minutes === null) {
    minutes = envNumber(process.env.NIGHTWATCH_MINUTES, DEFAULTS.minutes);
  }
  if (minutes !== null && minutes !== undefined) {
    minutes = clamp(minutes, 0.01, 48 * 60, DEFAULTS.minutes);
  }
  const useOmegaMemory = envBoolean(
    argv.useOmegaMemory,
    envBoolean(process.env.NIGHTWATCH_USE_OMEGA_MEMORY, DEFAULTS.useOmegaMemory),
  );

  return {
    target,
    hours,
    intervalMinutes,
    minutes,
    useOmegaMemory,
  };
}

export function loadEnvFile(path) {
  try {
    const text = readFileSync(path, 'utf8');
    const env = Object.create(null);
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const equalsIndex = line.indexOf('=');
      if (equalsIndex === -1) continue;
      const key = line.slice(0, equalsIndex).trim();
      // Only well-formed names; this also keeps __proto__ and friends out.
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = line.slice(equalsIndex + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      env[key] = value;
    }
    return env;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}
