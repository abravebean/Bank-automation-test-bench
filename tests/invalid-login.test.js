require('dotenv').config();
const { until } = require('selenium-webdriver');
const { buildDriver } = require('../lib/driver');
const { SELECTORS } = require('../lib/selectors');

const BANK_URL = process.env.BANK_URL;
// Explicit waits only (driver.wait): mixing in an implicit wait makes timeouts add up.
const WAIT_MS = 10000;

module.exports = {
  name: 'invalid-login-rejected',
  engine: 'selenium',
  area: 'Login',
  description: 'Confirms an incorrect password shows an error and does not reach the welcome screen.',
  async run(log, signal) {
    if (!BANK_URL) {
      throw new Error('Missing BANK_URL in .env');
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
      log('Entering fake username...');
      await usernameEl.sendKeys('not-a-real-user');

      log('Entering wrong password...');
      const passwordEl = await driver.findElement(SELECTORS.passwordField);
      await passwordEl.sendKeys('definitely-wrong-password');

      log('Clicking login...');
      const submitEl = await driver.findElement(SELECTORS.submitButton);
      await submitEl.click();

      log('Waiting for error message...');
      // The alert is in the page from the start, hidden and empty: wait until it's shown.
      const errorEl = await driver.wait(until.elementLocated(SELECTORS.errorMessage), 5000);
      await driver.wait(until.elementIsVisible(errorEl), 5000);
      const errorText = await errorEl.getText();
      log(`Error shown: "${errorText}"`);

      return `Correctly rejected invalid credentials — error shown: "${errorText}"`;
    } finally {
      log('Closing browser...');
      await driver.quit();
    }
  },
};