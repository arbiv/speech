// Called from the "Determine changed games" step in .github/workflows/ci.yml
// via actions/github-script. Diffs the PR (or push) range and sets one
// boolean output per game plus `any` and a Playwright --grep pattern, so CI
// only tests/screenshots the games actually touched by this change.

const { execSync } = require('child_process');

const GAME_FILES = {
  landing: ['index.html'],
  verbs: ['games/verbs-game.html', 'games/verbs-game.js', 'games/verbs-game.css'],
  plurals: ['games/plurals-emoji-game.html'],
  forest: ['games/forest-route-game.html'],
  transport: ['games/transport-sorting-game.html'],
  pizzeria: ['games/pizzeria-game.html'],
};

const GAME_TITLES = {
  landing: 'Landing page',
  verbs: 'Verbs game',
  plurals: 'Plurals emoji game',
  forest: 'Forest route game',
  transport: 'Transport sorting game',
  pizzeria: 'Pizzeria game',
};

function sh(cmd) {
  return execSync(cmd, { encoding: 'utf8' });
}

function commitExists(sha) {
  if (!sha || /^0+$/.test(sha)) return false;
  try {
    sh(`git cat-file -e ${sha}`);
    return true;
  } catch {
    return false;
  }
}

module.exports = async ({ context, core }) => {
  const isPR = context.eventName === 'pull_request';
  const baseSha = isPR ? context.payload.pull_request.base.sha : context.payload.before;
  const headSha = isPR ? context.payload.pull_request.head.sha : context.sha;

  const changedOutput = commitExists(baseSha)
    ? sh(`git diff --name-only ${baseSha} ${headSha}`)
    : sh(`git show --name-only --pretty=format: ${headSha}`);
  const changed = new Set(changedOutput.split('\n').map((l) => l.trim()).filter(Boolean));

  console.log('Changed files:');
  changed.forEach((f) => console.log(f));

  let any = false;
  const patternParts = [];
  for (const [key, files] of Object.entries(GAME_FILES)) {
    const matched = files.some((f) => changed.has(f));
    core.setOutput(key, String(matched));
    if (matched) {
      any = true;
      patternParts.push(GAME_TITLES[key]);
      if (key === 'verbs') patternParts.push('capture animation frames for all verbs');
    }
  }

  core.setOutput('any', String(any));
  core.setOutput('grep_pattern', patternParts.join('|'));
};
