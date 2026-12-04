/** Portable browser launcher for source-built browser regressions.
 * Normal developer setup: npm ci && npx playwright install chromium.
 * CCN_CHROMIUM_PATH overrides the browser, CCN_CHROMIUM remains a legacy alias.
 * A local optional @sparticuz/chromium module (or /tmp/chromium) is only a
 * fallback for containers; neither is required by the shipped project.
 */
import { chromium } from 'playwright';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

async function executable(path) {
  if (!path) return false;
  try { await access(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK); return true; }
  catch { return false; }
}

/** Never weaken same-origin/CORS checks just to make a fixture pass. */
export function safeBrowserArgs(args = []) {
  const forbidden = new Set(['--disable-web-security', '--allow-running-insecure-content', '--disable-site-isolation-trials']);
  return [...new Set(args.flatMap(arg => {
    if (forbidden.has(arg.split('=')[0])) return [];
    if (arg.startsWith('--disable-features=')) {
      const features = arg.slice('--disable-features='.length).split(',').filter(x => !['IsolateOrigins', 'site-per-process'].includes(x));
      return features.length ? ['--disable-features=' + features.join(',')] : [];
    }
    return [arg];
  }))];
}

async function pickBrowser(override) {
  const custom = override || process.env.CCN_CHROMIUM_PATH || process.env.CCN_CHROMIUM;
  if (custom) {
    if (!await executable(custom)) throw new Error('CCN_CHROMIUM_PATH does not point to an executable browser: ' + custom);
    return { executablePath: custom, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
  }
  const installed = chromium.executablePath();
  if (await executable(installed)) return { executablePath: installed, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
  // Optional container adapter. Do not depend on any scratch workspace path.
  const adapters = [process.env.CCN_SPARTICUZ_MODULE, '@sparticuz/chromium'].filter(Boolean);
  for (const adapter of adapters) {
    try {
      const imported = require(adapter), local = imported.default || imported;
      const file = await local.executablePath();
      if (await executable(file)) return { executablePath: file, args: safeBrowserArgs(local.args || []) };
    } catch { /* The normal Playwright install is still the documented setup. */ }
  }
  if (await executable('/tmp/chromium')) return { executablePath: '/tmp/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage'] };
  throw new Error('No Chromium browser is installed. Run "npx playwright install chromium" or set CCN_CHROMIUM_PATH to a browser executable.');
}

/** Also usable with chromium.launchPersistentContext(profile, options). */
export async function browserLaunchOptions(options = {}) {
  const picked = await pickBrowser(options.executablePath);
  return { headless: true, ...options, executablePath: picked.executablePath, args: safeBrowserArgs([...picked.args, ...(options.args || [])]) };
}

export async function launchChromium(options = {}) {
  return chromium.launch(await browserLaunchOptions(options));
}
