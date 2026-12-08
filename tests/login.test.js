require('dotenv').config();
const { until } = require('selenium-webdriver');
const { buildDriver } = require('../lib/driver');
const { SELECTORS } = require('../lib/selectors');

const BANK_URL = process.env.BANK_URL;
const USERNAME = process.env.BANK_USERNAME;
const PASSWORD = process.env.BANK_PASSWORD;
// Explicit waits only (driver.wait): mixing in an implicit wait makes timeouts add up.
const WAIT_MS = 10000;

module.exports = {
  name: 'login',
  engine: 'selenium',
  area: 'Login',
  description: 'Logs in with valid credentials and confirms the welcome screen appears.',
  async run(log, signal) {
    if (!BANK_URL || !USERNAME || !PASSWORD) {
      throw new Error('Missing BANK_URL / BANK_USERNAME / BANK_PASSWORD in .env');
    }

    log('Launching browser...');
    const driver = await buildDriver({ signal });
    try {
      log(`Navigating to ${BANK_URL}...`);
      await driver.get(BANK_URL);

      log('Locating username field...');
      const usernameEl = await driver.wait(
        until.elementLocated(SELECTORS.usernameField),
        WAIT_MS
      );
      log('Entering username...');
      await usernameEl.sendKeys(USERNAME);

      log('Entering password...');
      const passwordEl = await driver.findElement(SELECTORS.passwordField);
      await passwordEl.sendKeys(PASSWORD);

      log('Clicking login...');
      const submitEl = await driver.findElement(SELECTORS.submitButton);
      await submitEl.click();

      log('Waiting for welcome screen...');
      // The heading is in the page from the start, hidden: wait until it's shown.
      const welcomeEl = await driver.wait(until.elementLocated(SELECTORS.postLoginElement), 15000);
      await driver.wait(until.elementIsVisible(welcomeEl), 15000);
      log('Welcome screen found — login succeeded.');

      log('Logging out...');
      const logoutEl = await driver.wait(until.elementLocated(SELECTORS.logoutButton), WAIT_MS);
      await driver.wait(until.elementIsVisible(logoutEl), WAIT_MS);
      await logoutEl.click();

      return 'Login succeeded — welcome screen detected, logged out.';
    } finally {
      log('Closing browser...');
      await driver.quit();
    }
  },
};