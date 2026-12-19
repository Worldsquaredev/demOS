const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
test('Tauri config and sidecar entry are coherent', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(config.identifier, 'org.demos.desktop');
  assert.equal(config.build.beforeBuildCommand, 'npm run desktop:prepare');
  assert.equal(config.bundle.active, true);
  assert.ok(fs.existsSync(require.resolve('./server.cjs')));
  assert.ok(fs.existsSync(path.join(root, 'src-tauri/src/main.rs')));
  assert.ok(fs.existsSync(path.join(root, 'app/api/desktop/node/route.ts')));
});

test('every local module the staged runtime requires is staged too', () => {
  const src = fs.readFileSync(path.join(__dirname, 'prepare.cjs'), 'utf8');
  const staged = JSON.parse(src.match(/for \(const f of (\[[^\]]+\])\)/)[1].replace(/'/g, '"'));
  for (const f of staged) {
    const code = fs.readFileSync(path.join(__dirname, f), 'utf8');
    for (const [, dep] of code.matchAll(/require\('\.\/([^']+)'\)/g)) {
      assert.ok(staged.includes(dep), `${f} requires ./${dep}, which prepare.cjs does not stage`);
    }
  }
});

test('server.cjs defaults DEMOS_OPEN_PEER_SYNC on, honoring an explicit 0', () => {
  const vm = require('node:vm');
  const src = fs.readFileSync(path.join(__dirname, 'server.cjs'), 'utf8');
  const m = src.match(/if \(process\.env\.DEMOS_OPEN_PEER_SYNC === undefined\) process\.env\.DEMOS_OPEN_PEER_SYNC = '([^']+)';/);
  assert.ok(m, 'server.cjs no longer defaults DEMOS_OPEN_PEER_SYNC');
  const run = (preset) => {
    const env = preset === undefined ? {} : { DEMOS_OPEN_PEER_SYNC: preset };
    vm.runInNewContext(m[0], { process: { env } });
    return env.DEMOS_OPEN_PEER_SYNC;
  };
  assert.equal(run(undefined), '1');
  assert.equal(run('0'), '0');
});
