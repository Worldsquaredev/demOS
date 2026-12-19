// M4b-1 voting-primitive benchmark (ADR 037). Run from repo root:
//   node scripts/bench-voting.mjs
// Compiles demos/lib/core/voting with the repo's tsc into
// demos/node_modules/.demos-bench-voting (gitignored), then times a median of
// 20 runs per primitive.
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT = join(ROOT, 'demos', 'node_modules', '.demos-bench-voting');
const VOTING = join(ROOT, 'demos', 'lib', 'core', 'voting');

execFileSync(process.execPath, [
  join(ROOT, 'demos', 'app', 'node_modules', 'typescript', 'bin', 'tsc'),
  join(VOTING, 'blind.ts'), join(VOTING, 'shamir.ts'),
  join(VOTING, 'panel.ts'),
  '--outDir', OUT, '--module', 'commonjs', '--target', 'es2022',
  '--moduleResolution', 'node', '--skipLibCheck', '--declaration', 'false',
], { stdio: 'inherit' });

const require = createRequire(join(ROOT, 'demos', 'noop.cjs'));
const { panelKeygen, verifyPop, tokenMessage, blind, signBlinded, unblind, verifyToken, TOKEN_DST } =
  require(join(OUT, 'blind.js'));
const { randomSecret, split, combine } = require(join(OUT, 'shamir.js'));

const RUNS = 20;
const median = (fn) => {
  const ts = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    fn();
    ts.push(performance.now() - t0);
  }
  ts.sort((a, b) => a - b);
  return ts[Math.floor(ts.length / 2)];
};

const msg = tokenMessage('poll-bench', 'ab'.repeat(32));
const members = [panelKeygen(), panelKeygen(), panelKeygen()];
const { blinded, r } = blind(msg);
const blindSigs = members.map((m) => signBlinded(m.sk, blinded));
const sigs = blindSigs.map((s) => unblind(s, r));
const pks = members.map((m) => m.pk);
const secret = randomSecret();
const shares = split(secret, 3, 5);
const subset = [shares[0], shares[2], shares[4]];

const rows = [
  ['panelKeygen', median(() => panelKeygen())],
  ['blind', median(() => blind(msg))],
  ['signBlinded', median(() => signBlinded(members[0].sk, blinded))],
  ['unblind', median(() => unblind(blindSigs[0], r))],
  ['verifyToken(3)', median(() => verifyToken(msg, sigs, pks))],
  ['verifyPop', median(() => verifyPop(pks[0], members[0].pop))],
  ['split(3,5)', median(() => split(secret, 3, 5))],
  ['combine(3)', median(() => combine(subset))],
];

console.log(`node ${process.version} | ${'primitive'.padEnd(16)} median ms`);
for (const [name, ms] of rows) console.log(`${name.padEnd(16)} ${ms.toFixed(2)}`);

// --- min-sig comparison (spec A.3): signatures in G1, public keys in G2.
// The module stays min-pk unless blind AND verifyToken are both ≥1.5×
// faster here — these numbers are the decision input.
const { bls12_381: bls2 } = await import('@noble/curves/bls12-381');
const G1 = bls2.G1.ProjectivePoint, G2 = bls2.G2.ProjectivePoint;
const Fr = bls2.fields.Fr;
const randScalar = () => {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  let x = BigInt(0); for (const v of b) x = (x << BigInt(8)) | BigInt(v);
  return (x % (Fr.ORDER - BigInt(1))) + BigInt(1);
};
const h2g1 = (m) => G1.fromAffine(bls2.G1.hashToCurve(m, { DST: TOKEN_DST }).toAffine());
const msBlind = (m) => { const r2 = randScalar(); return { blinded: h2g1(m).multiply(r2), r: r2 }; };
const msSign = (sk, pt) => pt.multiply(bls2.fields.Fr.fromBytes(sk));
const msUnblind = (sigPt, r) => sigPt.multiply(bls2.fields.Fr.inv(r));
const msVerify = (m, sigPts, pkPts) =>
  bls2.verifyShortSignature(
    bls2.aggregateShortSignatures(sigPts.map((p) => p.toRawBytes(true))),
    m, pkPts.reduce((a, p) => a.add(p)).toRawBytes(true),
    { DST: TOKEN_DST });

const msKeys = [1, 2, 3].map(() => {
  const sk = randScalar();
  return { sk: bls2.fields.Fr.toBytes(sk), pk: G2.BASE.multiply(sk) };
});
const msB = msBlind(msg);
const msBS = msKeys.map((k) => msSign(k.sk, msB.blinded));
const msSigs = msBS.map((s) => msUnblind(s, msB.r));
const msPks = msKeys.map((k) => k.pk);
const ok = msVerify(msg, msSigs, msPks);
const msRows = [
  ['ms blind', median(() => msBlind(msg))],
  ['ms signBlinded', median(() => msSign(msKeys[0].sk, msB.blinded))],
  ['ms unblind', median(() => msUnblind(msBS[0], msB.r))],
  ['ms verifyToken(3)', median(() => msVerify(msg, msSigs, msPks))],
];
console.log(`min-sig (sanity verify=${ok}) | ${'primitive'.padEnd(16)} median ms`);
for (const [name, ms] of msRows) console.log(`${name.padEnd(16)} ${ms.toFixed(2)}`);

rmSync(OUT, { recursive: true, force: true });
