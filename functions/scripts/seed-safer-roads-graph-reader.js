// Seed the Safer Roads Graph Reader into the Physics library and open the
// P.3 vehicle-safety unit it belongs to.
//
// The tool is the on-screen companion to the "Safer Roads, More Crashes" deck.
// It exists because some students cannot read a line graph: they can find a
// vehicle's speed on a dashboard, or read a scoreboard, but a two-axis plot is
// a wall. So the tool never states a trend and never auto-detects one. It draws
// a ruler between two years the STUDENT picks and reports the change in words
// and numbers. The sentence is generated, the conclusion is not.
//
// Idempotent: matches by url, skips the unit attach if already present.
// Run: node scripts/seed-safer-roads-graph-reader.js [--dry-run]
// Env: GOOGLE_APPLICATION_CREDENTIALS=/home/kp/Desktop/Executive Assistant/tools/service-account.json

const admin = require('firebase-admin');

admin.initializeApp({
  projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'porters-portal',
  storageBucket: 'porters-portal.firebasestorage.app',
});
const db = admin.firestore();

const DRY_RUN = process.argv.includes('--dry-run');
const CLASS = 'Physics';
const UNIT = 'Vehicle Safety';
const URL = '/safer-roads-graph-reader';
const URL_ALIASES = ['/safer-roads-graph-reader', '/safer-roads-graph-reader.html'];

const ITEM = {
  url: URL,
  hostingType: 'bundled',
  contentKind: 'tool',
  subject: 'Physics',
  suggestedCategory: 'Tool',
  status: 'active',
  sourceFingerprint: URL,
  title: 'Safer Roads Graph Reader: Compare Any Two Years on a Crashes Graph',
  description:
    'A graph-reading tool for students who freeze when they see two axes. There are six data sets ' +
    'from the OpenSciEd P.3 vehicle-safety unit: total crashes, traffic fatalities, miles driven, ' +
    'registered vehicles, pedestrian and cyclist deaths, and the share of deaths involving alcohol. ' +
    'Students tap one year to drop a ruler on the plot, then tap a second year to draw a span between ' +
    'them. The tool answers with one plain sentence, for example "From 1996 to 2021, the number went ' +
    'down from about 6.80 to about 6.10. That is about 0.70 fewer." It never says why, never says ' +
    'whether the drop is good, and never labels a trend. The conclusion stays with the student. Every ' +
    'year the student selects gets a readout in both a sentence and a data table, and each axis starts ' +
    'at zero so a bar cannot be stretched to look dramatic. Three of the six data sets changed how they ' +
    'were counted partway through the years (miles driven in 2007, vehicles registered in 2011, crash ' +
    'injuries in 2016). When a student tries to compare across one of those breaks, the tool refuses ' +
    'and explains that the two years were counted differently, so the change cannot be compared. ' +
    'Bilingual English and Spanish, with numbers formatted per language. Pairs with the Safer Roads, ' +
    'More Crashes lesson deck and the P.3 group whiteboard task. Runs on a Chromebook.',
  tags: [
    'physics',
    'physics-cp',
    'openscied',
    'vehicle-safety',
    'graph-reading',
    'data-analysis',
    'interpreting-graphs',
    'trends',
    'crashes',
    'kinematics-context',
    'tool',
    'bilingual',
    'interactive',
    'chromebook-friendly',
    'unit-p3',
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
    console.log(`  [UPDATE] library_items/${itemId} <- refresh card`);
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
  console.log('  [VERIFY] subject:', check.subject, '| category:', check.suggestedCategory);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
