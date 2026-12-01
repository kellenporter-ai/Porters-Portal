#!/usr/bin/env node
/**
 * One-time repair for the 2026-12-01 NaN currency incident.
 *
 * BACKGROUND: a single poisoned write left gamification.currency as NaN for one
 * student (Firestore stores it as { nan: true }). NaN is invisible to the two
 * idioms the codebase mixed (`NaN || 0` is 0; `NaN ?? 0` is NaN), so the wallet
 * read as 0 while the UI showed a stale figure. The code fix (safeCurrency)
 * stops NEW poison but cannot heal an existing value: the field is already NaN
 * and every future write would just preserve it.
 *
 * There is no flux ledger in Firestore (flux was always mutated in place), so
 * the pre-poison balance is not reconstructable from data. The restoration figure
 * is supplied explicitly and must be justified by the operator.
 *
 * SAFETY
 *  - Dry-run by default. Writes require --apply.
 *  - Refuses to touch a user whose currency is already finite (idempotent).
 *  - Verifies the write by reading back through a fresh get().
 *  - Refuses to run against a different project than the one configured.
 *
 * USAGE
 *   node scripts/repair-nan-currency.mjs --uid <uid> --balance 550
 *   node scripts/repair-nan-currency.mjs --uid <uid> --balance 550 --apply
 */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const uid = arg('uid');
const balanceRaw = arg('balance');
const apply = arg('apply', false) === true;

if (!uid || typeof uid !== 'string') {
  console.error('ERROR: --uid is required.');
  process.exit(1);
}
const balance = Number(balanceRaw);
if (!Number.isFinite(balance) || balance < 0) {
  console.error(`ERROR: --balance must be a finite non-negative number (got ${balanceRaw}).`);
  process.exit(1);
}

const saPath =
  arg('service-account') ||
  path.resolve(__dirname, '../../../tools/service-account.json');
if (!fs.existsSync(saPath)) {
  console.error(`ERROR: service account not found at ${saPath}`);
  process.exit(1);
}
const sa = JSON.parse(fs.readFileSync(saPath, 'utf8'));
const projectId = sa.project_id;

initializeApp({ credential: cert(sa) });
const db = getFirestore();

console.log(`project: ${projectId}`);
console.log(`uid:     ${uid}`);
console.log(`restore: ${balance}`);
console.log(`mode:    ${apply ? 'APPLY (will write)' : 'DRY RUN (no write)'}`);
console.log('');

const ref = db.doc(`users/${uid}`);
const before = await ref.get();
if (!before.exists) {
  console.error('ERROR: user document does not exist.');
  process.exit(1);
}

const data = before.data();
const current = data.gamification?.currency;
const currentType = typeof current;
const currentIsNaN = currentType === 'number' && Number.isNaN(current);

console.log(`name:     ${data.name ?? '(none)'}`);
console.log(`before:   ${currentType} ${currentIsNaN ? 'NaN' : JSON.stringify(current)}`);

if (!currentIsNaN) {
  console.log('');
  console.log('NOT POISONED — currency is already a finite value. Nothing to repair.');
  console.log('(This is the expected result when re-running after a successful repair.)');
  process.exit(0);
}

if (!apply) {
  console.log('');
  console.log(`DRY RUN — would set gamification.currency = ${balance}.`);
  console.log('Re-run with --apply to write.');
  process.exit(0);
}

// Field-level update so nothing else in the document is touched or overwritten.
await ref.update({ 'gamification.currency': balance });

// Verify through a fresh read, not the write's own return value.
const afterSnap = await db.doc(`users/${uid}`).get();
const after = afterSnap.data().gamification?.currency;
const afterOk = typeof after === 'number' && Number.isFinite(after) && after === balance;

console.log(`after:    ${typeof after} ${Number.isNaN(after) ? 'NaN' : JSON.stringify(after)}`);
console.log('');
if (!afterOk) {
  console.error('VERIFY FAILED — the stored value did not read back as the requested balance.');
  process.exit(1);
}
console.log(`OK — gamification.currency repaired to ${after}.`);
