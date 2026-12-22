// The practice bank inside the Learn Playwright page (/showcase/learn.html): Ledgerline's real page and
// script, framed, with its API calls answered in the browser by the same rules engine. Each learner
// gets a private bank, so nobody can lock or drain anyone else's.
const fs = require('fs');
const path = require('path');

const BANK_PAGE = path.join(__dirname, '..', '..', 'public', 'bank', 'index.html');

function practiceBankHtml(html = fs.readFileSync(BANK_PAGE, 'utf8')) {
  return html
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, '')
    .replace(/(href|src)="(bank\.css|favicon\.svg)"/g, '$1="/bank/$2"')
    .replace('<script src="app.js"></script>', '<script src="/showcase/learn/frame.js"></script>\n  <script src="/bank/app.js"></script>');
}

/** Only this page may be framed, and only by this site: it holds no account and sets no cookie. */
function servePracticeBank(req, res) {
  res.set({
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': String(res.get('Content-Security-Policy')).replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
  });
  res.type('html').send(practiceBankHtml());
}

module.exports = { practiceBankHtml, servePracticeBank };
