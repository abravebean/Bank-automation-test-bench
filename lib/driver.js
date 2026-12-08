const { Builder } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const { closeOnAbort } = require('./close-on-abort');

const HEADLESS = process.env.HEADLESS !== 'false'; // default true

/**
 * signal: optional AbortSignal from the dashboard's time limit (lib/run-with-timeout.js).
 * When it fires, the browser is closed so the test stops.
 */
async function buildDriver({ signal } = {}) {
  const options = new chrome.Options();

  options.setUserPreferences({
    credentials_enable_service: false,
    'profile.password_manager_enabled': false,
    'profile.password_manager_leak_detection': false,
  });
  options.addArguments(
    '--disable-features=PasswordManagerOnboarding,AutofillServerCommunication,PasswordLeakDetection'
  );

  if (HEADLESS) {
    options.addArguments(
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-software-rasterizer',
      '--window-size=1024,768',
      '--disable-extensions',
      '--mute-audio'
    );
  } else {
    options.addArguments('--window-size=1280,900');
  }

  if (process.env.CHROME_BIN) {
    options.setChromeBinaryPath(process.env.CHROME_BIN);
  }

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
  // quit() may now be called twice (time limit, then the test's own finally): only the first counts.
  const quit = driver.quit.bind(driver);
  let quitting;
  driver.quit = () => (quitting ??= quit());
  closeOnAbort(signal, () => driver.quit());
  return driver;
}

module.exports = { buildDriver, HEADLESS };