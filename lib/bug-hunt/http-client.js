// A tiny HTTP client with a one-cookie jar, for checks that talk to a running Ledgerline:
// arena oracles, regression specs written by the fixer, and their tests.
class BankClient {
  /** @param {string} bankUrl  e.g. http://127.0.0.1:4100/bank/ (the /bank/ prefix is kept) */
  constructor(bankUrl) {
    this.origin = new URL(bankUrl).origin;
    this.cookie = '';
  }

  /** path: "/bank/api/login". Returns { status, text, data } (data = parsed JSON or {}). */
  async call(method, path, body, headers = {}) {
    const res = await fetch(`${this.origin}${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) {
      const pair = set.split(';')[0];
      this.cookie = pair.endsWith('=') ? '' : pair; // cleared on sign-out
    }
    const text = res.status === 204 ? '' : await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      /* not JSON */
    }
    return { status: res.status, text, data };
  }

  login(username, password) {
    return this.call('POST', '/bank/api/login', { username, password });
  }

  transfer(fromAccountId, toAccountId, amount, extra = {}) {
    return this.call('POST', '/bank/api/transfers', { fromAccountId, toAccountId, amount, ...extra });
  }
}

async function signedIn(bankUrl, username = 'demo_user', password = 'demo_pass') {
  const c = new BankClient(bankUrl);
  const { status } = await c.login(username, password);
  if (status !== 200) throw new Error(`could not sign in as ${username} (HTTP ${status})`);
  return c;
}

module.exports = { BankClient, signedIn };
