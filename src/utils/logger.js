// Level-filtered console logger. Never pass secrets into it (env values, API
// keys, tokens, JWTs, full request bodies) — messages are plain strings we write.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function threshold() {
  const configured = (process.env.LOG_LEVEL || '').toLowerCase();
  return configured in LEVELS ? LEVELS[configured] : LEVELS.info;
}

function write(level, args) {
  if (LEVELS[level] < threshold()) return;
  const prefix = `[${new Date().toISOString()}] ${level.toUpperCase()}`;
  if (level === 'error') console.error(prefix, ...args);
  else if (level === 'warn') console.warn(prefix, ...args);
  else console.log(prefix, ...args);
}

export const logger = {
  debug: (...args) => write('debug', args),
  info: (...args) => write('info', args),
  warn: (...args) => write('warn', args),
  error: (...args) => write('error', args),
};
