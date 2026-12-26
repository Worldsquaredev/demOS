const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { isBuiltin } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { buildSync } = require('esbuild');

const NODE_VERSION = '24.22.2';
const NODE_HASHES = {
  'linux-x64': '48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75',
  'linux-arm64': 'eb187837a2230d4047161ac0be008584e16b46f726e9c9490ee35dc6b17d9ba8',
};
const app = path.resolve(__dirname, '..');

function bundleCore(outfile) {
  const { metafile, warnings } = buildSync({
    absWorkingDir: app,
    tsconfig: path.join(app, 'tsconfig.json'),
    entryPoints: ['helper/core.cjs'],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    metafile: true,
    logLevel: 'silent',
    alias: { 'next/server': require.resolve('next/dist/server/web/spec-extension/response') },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  if (warnings.length) throw new Error(warnings.map(warning => warning.text).join('\n'));
  const imports = Object.values(metafile.outputs).flatMap(file => file.imports);
  const external = imports.filter(imp => imp.external && !isBuiltin(imp.path));
  if (external.length) throw new Error(`Unbundled helper dependencies: ${external.map(imp => imp.path).join(', ')}`);
}

function bundle({ nodeDir, out }) {
  const runtimes = Object.entries(NODE_HASHES).map(([platform, sha256]) => {
    const prefix = `node-v${NODE_VERSION}-${platform}`;
    const archive = path.resolve(nodeDir, `${prefix}.tar.xz`);
    const actual = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    if (actual !== sha256) throw new Error(`Node.js runtime checksum does not match: ${archive}`);
    return { platform, prefix, archive };
  });
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-helper-build-'));
  try {
    const root = path.join(stage, 'demos-linux-helper');
    const helper = path.join(root, 'helper');
    fs.mkdirSync(helper, { recursive: true });
    fs.mkdirSync(path.join(root, 'desktop'));
    bundleCore(path.join(helper, 'core.bundle.cjs'));
    for (const file of ['config.cjs', 'server.cjs', 'cli.cjs']) {
      fs.copyFileSync(path.join(__dirname, file), path.join(helper, file));
    }
    for (const file of ['README.md', 'run-helper.sh', 'install-helper.sh', 'demos-helper.service']) {
      fs.writeFileSync(path.join(root, file), fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n'));
    }
    fs.chmodSync(path.join(root, 'run-helper.sh'), 0o755);
    fs.chmodSync(path.join(root, 'install-helper.sh'), 0o755);
    fs.copyFileSync(path.join(app, 'desktop/lan-proxy.cjs'), path.join(root, 'desktop/lan-proxy.cjs'));
    fs.copyFileSync(path.join(app, '../../LICENSE'), path.join(root, 'LICENSE'));
    fs.copyFileSync(path.join(app, 'public/NOTICE.txt'), path.join(root, 'NOTICE.txt'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: require('../package.json').version }) + '\n');
    for (const { platform, prefix, archive } of runtimes) {
      const dir = path.join(root, 'node', platform);
      fs.mkdirSync(dir, { recursive: true });
      execFileSync('tar', ['-xf', archive, '-C', dir, '--strip-components', '1', `${prefix}/bin/node`, `${prefix}/LICENSE`]);
    }
    execFileSync('tar', ['-czf', path.resolve(out), '-C', stage, 'demos-linux-helper']);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    const { values } = parseArgs({ options: { 'node-dir': { type: 'string' }, out: { type: 'string' } } });
    if (!values['node-dir'] || !values.out) throw new Error('Usage: node helper/bundle.cjs --node-dir <Node.js archives> --out <demos-linux-helper.tar.gz>');
    bundle({ nodeDir: values['node-dir'], out: values.out });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { bundle, bundleCore };
