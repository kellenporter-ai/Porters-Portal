// Create the "Safer Roads, More Crashes" unit in the Physics class and place the
// already-deployed Safer Roads Graph Reader into it as a DRAFT assignment.
//
// WHY THIS EXISTS
// ---------------
// The graph reader tool was first seeded into the "Vehicle Safety" unit (see
// seed-safer-roads-graph-reader.js). The lesson deck it accompanies is now its
// own unit, "Safer Roads, More Crashes". This script wires the unit and a DRAFT
// assignment there.
//
//   unit string   : appended to class_configs.resourceOrder key set + unitOrder
//   assignment    : status DRAFT -> hidden from students until the teacher publishes
//   readability   : description says what students DO, not what the tool concludes
//
// ARCHITECTURE NOTE (learned the hard way): a Portal class unit lists
// `assignments` docs filtered by `classType` and grouped by the doc's own `unit`
// string. `class_configs.resourceOrder[unit]` only SORTS that list, and holds
// ASSIGNMENT ids (never library_items ids). Writing a library_items doc adds
// nothing to the sidebar and looks like a successful seed.
//
// class_configs matching: seed-class-configs.ts creates one doc per class with
// docId == className and a `className` field, so this script matches on the
// `className` field and cross-checks the doc id. Either mismatch is reported.
//
// Idempotent: the unit is appended only if absent; the resourceOrder key is
// created only if absent; the assignment is matched by
// classType+unit+contentUrl and only its status/title/description are refreshed.
// The old "Vehicle Safety" copy is READ AND REPORTED, never modified.
//
// Run: node scripts/seed-safer-roads-unit.js [--dry-run]
// Env: GOOGLE_APPLICATION_CREDENTIALS=/home/kp/Desktop/Executive Assistant/tools/service-account.json

const admin = require('firebase-admin');

admin.initializeApp({
  projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'porters-portal',
  storageBucket: 'porters-portal.firebasestorage.app',
});
const db = admin.firestore();
const { FieldValue } = admin.firestore;

const DRY_RUN = process.argv.includes('--dry-run');
const CLASS = 'Physics';
const UNIT = 'Safer Roads, More Crashes';
const URL = '/safer-roads-graph-reader';
const URL_ALIASES = ['/safer-roads-graph-reader', '/safer-roads-graph-reader.html'];
const OLD_UNIT = 'Vehicle Safety';

// Student-facing description. Rewritten from the earlier seeder's copy: the data
// table readout was removed from the tool, so it is no longer claimed. It never
// states a trend and never says whether a change is good.
const ASSIGNMENT = {
  title: 'Safer Roads Graph Reader: Compare Any Two Years on a Crashes Graph',
  contentUrl: URL,
  category: 'Tool',
  status: 'DRAFT',
  description:
    'A graph-reading tool for students who freeze when they see two axes. There are six data sets ' +
    'from the OpenSciEd P.3 vehicle-safety unit: total crashes, traffic fatalities, miles driven, ' +
    'registered vehicles, pedestrian and cyclist deaths, and the share of deaths involving alcohol. ' +
    'Tap one year to drop a ruler on the plot, then tap a second year to draw a span between them, and ' +
    'the tool answers with one plain sentence, for example "From 1996 to 2021, the number went down ' +
    'from about 6.80 to about 6.10. That is about 0.70 fewer." It never says why, never says whether ' +
    'the drop is good, and never labels a trend, so the conclusion stays with you. Each axis starts at ' +
    'zero so a bar cannot be stretched to look dramatic, and when you try to compare across one of the ' +
    'three years where a data set changed how it was counted (miles driven in 2007, vehicles registered ' +
    'in 2011, crash injuries in 2016) the tool refuses and explains that the two years were counted ' +
    'differently. Bilingual English and Spanish. Runs on a Chromebook.',
};

async function findAssignment() {
  const snap = await db
    .collection('assignments')
    .where('classType', '==', CLASS)
    .where('unit', '==', UNIT)
    .where('contentUrl', '==', URL)
    .get();
  return snap.empty ? null : snap.docs[0];
}

// ---------------------------------------------------------------------------
// 1. class_configs: ensure the unit string and its resourceOrder key exist.
// ---------------------------------------------------------------------------
async function ensureUnit() {
  console.log(`Step 1: class_configs matching className === "${CLASS}"`);
  const snap = await db.collection('class_configs').where('className', '==', CLASS).get();

  if (snap.empty) {
    throw new Error(`no class_configs doc has className === "${CLASS}"`);
  }
  if (snap.size > 1) {
    console.log(`  [WARN] ${snap.size} docs match className === "${CLASS}":`);
    snap.docs.forEach((d) => console.log(`         - ${d.id}`));
  }

  const doc = snap.docs[0];
  const data = doc.data() || {};
  console.log(`  matched doc id: ${doc.id} (field className === "${CLASS}")`);
  if (doc.id !== data.className) {
    console.log(`  [WARN] doc id "${doc.id}" differs from className "${data.className}"`);
  }

  const unitOrder = Array.isArray(data.unitOrder) ? data.unitOrder : [];
  const resourceOrder =
    data.resourceOrder && typeof data.resourceOrder === 'object' ? data.resourceOrder : {};
  const unitsInOrder = Array.isArray(data.unitOrder);

  const needsUnit = !unitOrder.includes(UNIT);
  const needsOrder = resourceOrder[UNIT] === undefined;
  const needsOrderObject = data.resourceOrder === undefined || data.resourceOrder === null;

  console.log(`  unitOrder has "${UNIT}": ${!needsUnit}`);
  console.log(`  resourceOrder["${UNIT}"] exists: ${!needsOrder}`);

  if (!needsUnit && !needsOrder) {
    console.log('  [SKIP] unit already wired');
    return doc.ref;
  }

  const updates = {};
  if (needsUnit) {
    if (!unitsInOrder) {
      console.log('  [NOTE] unitOrder was missing or not an array; creating it with the new unit');
    }
    updates.unitOrder = [...unitOrder, UNIT];
  }
  if (needsOrder) {
    // Whole-object write (not dot-path) so a missing resourceOrder is created.
    updates.resourceOrder = { ...resourceOrder, [UNIT]: [] };
  }

  console.log(
    `  [UPDATE] ${Object.keys(updates).join(', ')}` +
      (needsUnit ? ` (unitOrder ${unitOrder.length} -> ${unitOrder.length + 1})` : '') +
      (needsOrderObject ? ' (creating resourceOrder object)' : ''),
  );
  if (DRY_RUN) {
    console.log(`  [WOULD WRITE] class_configs/${doc.id}`);
    return doc.ref;
  }
  await doc.ref.update(updates);
  console.log(`  [OK] wrote class_configs/${doc.id}`);
  return doc.ref;
}

// ---------------------------------------------------------------------------
// 2. assignments: ensure one DRAFT assignment exists in the new unit.
// ---------------------------------------------------------------------------
async function ensureAssignment() {
  console.log(`Step 2: assignments / ${CLASS} / "${UNIT}"`);
  const existing = await findAssignment();

  if (existing) {
    const cur = existing.data() || {};
    console.log(`  found assignments/${existing.id}`);
    if (cur.status !== ASSIGNMENT.status) {
      console.log(`  status ${cur.status} -> ${ASSIGNMENT.status}`);
    }
    if (cur.title !== ASSIGNMENT.title) console.log('  title changed');
    if (cur.description !== ASSIGNMENT.description) console.log('  description changed');
    if (DRY_RUN) {
      console.log(`  [WOULD UPDATE] assignments/${existing.id}`);
      return existing.id;
    }
    await existing.ref.update({
      ...ASSIGNMENT,
      classType: CLASS,
      unit: UNIT,
      updatedAt: FieldValue.serverTimestamp(),
    });
    console.log(`  [OK] updated assignments/${existing.id}`);
    return existing.id;
  }

  console.log(`  [CREATE] assignments <- "${ASSIGNMENT.title}" (${ASSIGNMENT.status})`);
  if (DRY_RUN) return '(new id)';
  const ref = await db.collection('assignments').add({
    title: ASSIGNMENT.title,
    description: ASSIGNMENT.description,
    classType: CLASS,
    unit: UNIT,
    category: ASSIGNMENT.category,
    contentUrl: ASSIGNMENT.contentUrl,
    resources: [],
    publicComments: [],
    dueDate: null,
    targetSections: [],
    scheduledAt: null,
    blockCount: 0,
    isAssessment: false,
    assessmentConfig: null,
    rubric: null,
    status: ASSIGNMENT.status,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  console.log(`  [OK] created assignments/${ref.id}`);
  return ref.id;
}

// ---------------------------------------------------------------------------
// 3. Report (never modify) any other assignment carrying the same tool.
// ---------------------------------------------------------------------------
async function reportOtherCopies() {
  console.log('Step 3: other assignments using this contentUrl (REPORT ONLY, never modified)');
  const snap = await db
    .collection('assignments')
    .where('contentUrl', 'in', URL_ALIASES)
    .get();

  const others = snap.docs.filter((d) => {
    const x = d.data() || {};
    return !(x.classType === CLASS && x.unit === UNIT);
  });

  if (others.length === 0) {
    console.log('  none — no duplicate copy of the tool is attached elsewhere');
    return [];
  }

  const found = [];
  for (const d of others) {
    const x = d.data() || {};
    found.push({ id: d.id, classType: x.classType, unit: x.unit, status: x.status });
    console.log(
      `  [FOUND] assignments/${d.id} | classType: ${JSON.stringify(x.classType)} | ` +
        `unit: ${JSON.stringify(x.unit)} | status: ${JSON.stringify(x.status)} | ` +
        `title: ${JSON.stringify(x.title)}`,
    );
  }

  const inOldUnit = found.filter((f) => f.classType === CLASS && f.unit === OLD_UNIT);
  const active = found.filter((f) => f.status === 'ACTIVE');

  if (inOldUnit.length > 0) {
    console.log(
      `  [TEACHER DECISION NEEDED] ${inOldUnit.length} copy(ies) sit in the old ` +
        `"${OLD_UNIT}" unit. This script leaves them untouched.`,
    );
  }
  if (active.length > 0) {
    console.log(
      `  [WATCH] ${active.length} of these ${others.length} copy(ies) are ACTIVE, so students ` +
        'can see the tool in a different unit than the new draft.',
    );
    console.log(
      `  Options: (a) leave "${OLD_UNIT}" alone and ignore the extra copy, or (b) re-point it to ` +
        `"${UNIT}" / set it to DRAFT once the teacher confirms.`,
    );
  }
  return found;
}

// ---------------------------------------------------------------------------
// Verification — read back from the store; the write result is not proof.
// ---------------------------------------------------------------------------
async function verify(classRef, assignmentId) {
  console.log('Step 4: verification read from Firestore');

  const cfg = await (await classRef.get()).data() || {};
  const unitOrder = Array.isArray(cfg.unitOrder) ? cfg.unitOrder : [];
  const resourceOrder =
    cfg.resourceOrder && typeof cfg.resourceOrder === 'object' ? cfg.resourceOrder : {};
  console.log(`  unitOrder includes "${UNIT}": ${unitOrder.includes(UNIT)}`);
  console.log(`  resourceOrder has "${UNIT}": ${resourceOrder[UNIT] !== undefined}`);

  const found = await findAssignment();
  if (!found) {
    console.log('  [FAIL] no assignment found via classType+unit+contentUrl');
    return false;
  }
  const a = found.data() || {};
  console.log(`  assignment id: ${found.id}`);
  console.log(`  status: ${a.status}`);
  console.log(`  unit: ${a.unit}`);
  console.log(`  classType: ${a.classType}`);
  console.log(`  contentUrl: ${a.contentUrl}`);
  console.log(`  title: ${a.title}`);
  console.log(`  description mentions a data table: ${/data table/i.test(a.description || '')}`);
  console.log(`  description chars: ${(a.description || '').length}`);

  const ok = unitOrder.includes(UNIT) && a.status === 'DRAFT' && a.unit === UNIT;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] unit present + assignment DRAFT`);
  if (assignmentId && assignmentId !== found.id) {
    console.log(`  [WARN] wrote/updated ${assignmentId} but read back ${found.id}`);
  }
  return ok;
}

async function main() {
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'LIVE'}`);
  console.log(`Target: assignments / ${CLASS} / "${UNIT}" (${ASSIGNMENT.status})`);
  console.log();

  const classRef = await ensureUnit();
  console.log();
  const assignmentId = await ensureAssignment();
  console.log();
  await reportOtherCopies();
  console.log();

  if (DRY_RUN) {
    console.log('Dry run complete — nothing written. Re-run without --dry-run to apply.');
    return;
  }
  const ok = await verify(classRef, assignmentId);
  if (!ok) process.exit(1);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
