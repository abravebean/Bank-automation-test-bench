// Points a finding at the code that causes it: searches a checkout of the target repo for the finding's
// `locate.pattern` (a fixed string) with `git grep` and returns the first `file:line`.
const { execFileSync } = require('node:child_process');

function locate(repoDir, { pattern, path = '.' }) {
  try {
    const out = execFileSync('git', ['-C', repoDir, 'grep', '-n', '--untracked', '-F', '-e', pattern, '--', path], { encoding: 'utf8' });
    const [file, line] = out.split('\n')[0].split(':');
    return { file, line: Number(line) };
  } catch {
    return null; // pattern gone: the code moved or was rewritten
  }
}

module.exports = { locate };
