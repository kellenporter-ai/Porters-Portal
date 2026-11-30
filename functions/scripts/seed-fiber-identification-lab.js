// Refresh the Fiber Identification Lab library card after the 3-phase
// discovery rebuild, and attach it to the Forensic Science "Hair and Fiber" unit.
//
// The 2026-11-20 card described the OLD design (families, right answers, rule-out).
// That design was deleted on 2026-11-30 in favour of a name-withholding discovery lab.
// A card that describes a feature the file no longer has is a stub in disguise.
//
// Idempotent: matches by url, and skips the unit attach if already present.
// Run: node scripts/seed-fiber-identification-lab.js [--dry-run]
// Env: GOOGLE_APPLICATION_CREDENTIALS=/home/kp/Desktop/Executive Assistant/tools/service-account.json

const admin = require('firebase-admin');

admin.initializeApp({
  projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'porters-portal',
  storageBucket: 'porters-portal.firebasestorage.app',
});
const db = admin.firestore();

const DRY_RUN = process.argv.includes('--dry-run');
const CLASS = 'Forensic Science';
const UNIT = 'Hair and Fiber';
// The existing card stores the CLEAN url without .html, so match on either shape.
const URL = '/fiber-identification-lab.html';
const URL_ALIASES = ['/fiber-identification-lab.html', '/fiber-identification-lab'];

const ITEM = {
  url: URL,
  hostingType: 'bundled',
  contentKind: 'interactive',
  subject: 'Forensic Science',
  suggestedCategory: 'Activity',
  status: 'active',
  sourceFingerprint: URL,
  title: 'Fiber Identification Lab: Sort and Name Unknown Fibers',
  description:
    'Students work out for themselves which fibers are alike before anyone uses the textbook names. ' +
    'The lab runs in three moves. Part A shows six unknown strands under the microscope with no captions ' +
    'and no feature list, so students only describe what they see. Part B opens four instruments on each ' +
    'sample: a burn test that reports flame behavior, odor, and ash character; solubility tests in acetone, ' +
    'bleach, and dilute acid; a longitudinal microscopy view; and a polarized-light stage that shows whether ' +
    'the fiber changes brightness as the stage turns. Every observation lands in one shared evidence table. ' +
    'Part C gives students up to four empty group slots with no commentary attached, so the number of slots ' +
    'is not a hint: they decide how many groups the data supports, name each group in their own words, and ' +
    'cite the specific tests that put a sample there. Closing prompts ask which evidence every group in the ' +
    'class relied on and which single test did the most separating. Nothing is scored and there are no right ' +
    'answers, because the real fiber names are taught in the next class meeting, not revealed by the lab. ' +
    'Bilingual English and Spanish. Pairs with the Hair Analysis Lab and the Predict Your Hair rubric in the ' +
    'Hair and Fiber unit. Runs on a Chromebook.',
  tags: [
    'forensic-science',
    'fibers',
    'fiber-analysis',
    'trace-evidence',
    'burn-test',
    'polarized-light',
    'microscopy',
    'classification',
    'observation',
    'discovery',
    'bilingual',
    'interactive',
    'activity',
    'chromebook-friendly',
    'hair-and-fiber',
  ],
  untagged: false,
};

async function main() {
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'LIVE'}`);

  const existing = await db
    .collection('library_items')
    .where('url', 'in', URL_ALIASES)
    .get();
  let itemId;
  if (existing.empty) {
    console.log(`  [CREATE] library_items <- "${ITEM.title}"`);
    if (DRY_RUN) {
      itemId = '(new id)';
    } else {
      const ref = await db.collection('library_items').add({
        ...ITEM,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      itemId = ref.id;
      console.log(`  [OK] created ${itemId}`);
    }
  } else {
    itemId = existing.docs[0].id;
    console.log(`  [UPDATE] library_items/${itemId} <- refresh card to the current design`);
    if (!DRY_RUN) {
      await db.collection('library_items').doc(itemId).update({
        ...ITEM,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      console.log(`  [OK] updated ${itemId}`);
    }
  }

  const classRef = db.collection('class_configs').doc(CLASS);
  const snap = await classRef.get();
  if (!snap.exists) throw new Error(`class_configs/${CLASS} does not exist`);

  const data = snap.data() || {};
  const unitOrder = Array.isArray(data.unitOrder) ? data.unitOrder : [];
  const resourceOrder =
    data.resourceOrder && typeof data.resourceOrder === 'object' ? data.resourceOrder : {};
  const current = Array.isArray(resourceOrder[UNIT]) ? resourceOrder[UNIT] : [];

  console.log(`  ${CLASS} unitOrder has "${UNIT}": ${unitOrder.includes(UNIT)}`);
  console.log(`  ${CLASS} ${UNIT} unit currently holds ${current.length} item(s)`);

  if (DRY_RUN) {
    console.log(`  [WOULD ATTACH] ${itemId} -> class_configs/${CLASS}.resourceOrder["${UNIT}"]`);
    return;
  }
  if (!itemId) return;
  if (current.includes(itemId)) {
    console.log('  [SKIP] already attached');
    return;
  }

  const updates = {};
  if (!unitOrder.includes(UNIT)) updates.unitOrder = [...unitOrder, UNIT];
  updates[`resourceOrder.${UNIT}`] = [...current, itemId];
  await classRef.update(updates);
  console.log(
    `  [OK] attached ${itemId} to ${CLASS} / ${UNIT} (${current.length} -> ${current.length + 1})`,
  );

  // Read back from the store: the write is not proof, the doc is.
  const check = await (await db.collection('library_items').doc(itemId).get()).data();
  console.log('  [VERIFY] title:', check.title);
  console.log('  [VERIFY] description chars:', (check.description || '').length);
  console.log('  [VERIFY] tags:', (check.tags || []).length);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
