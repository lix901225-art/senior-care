const colours = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  grey: '\x1b[90m',
};

export function createLogger(module: string) {
  const prefix = `[${module}]`;
  const ts = () => new Date().toISOString().slice(11, 19);

  return {
    info(msg: string, data?: unknown) {
      console.log(`${colours.grey}${ts()}${colours.reset} ${colours.cyan}${prefix}${colours.reset} ${msg}`, data ?? '');
    },
    success(msg: string, data?: unknown) {
      console.log(`${colours.grey}${ts()}${colours.reset} ${colours.green}${prefix}${colours.reset} ${msg}`, data ?? '');
    },
    warn(msg: string, data?: unknown) {
      console.warn(`${colours.grey}${ts()}${colours.reset} ${colours.yellow}${prefix}${colours.reset} ${msg}`, data ?? '');
    },
    error(msg: string, data?: unknown) {
      console.error(`${colours.grey}${ts()}${colours.reset} ${colours.red}${prefix}${colours.reset} ${msg}`, data ?? '');
    },
  };
}
