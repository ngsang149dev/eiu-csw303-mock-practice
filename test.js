const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildSessionItems, isItemCorrect, gradeSession, formatDuration } = require("./app.js");

const questions = JSON.parse(fs.readFileSync(path.join(__dirname, "questions.json"), "utf8"));

// 1. Dataset completeness matches user's exact Mock 1-7 counts
assert.strictEqual(questions.length, 314, "Total questions must be 314");
const expected = { 1: 49, 2: 53, 3: 22, 4: 70, 5: 36, 6: 64, 7: 20 };
for (const [m, count] of Object.entries(expected)) {
  const got = questions.filter((q) => q.mock === Number(m)).length;
  assert.strictEqual(got, count, `Mock ${m} count mismatch`);
}

// 2. Dedup flag drops exactly 10 duplicate questions in Mock 1 (314 -> 304)
const deduped = buildSessionItems(questions, {
  mocks: [1, 2, 3, 4, 5, 6, 7],
  dedup: true,
  shuffleOptions: true,
  style: "mcq",
  count: "all",
});
assert.strictEqual(deduped.length, 304, "Deduped count must be 304");

// 3. MCQ shuffle preserves exact correct option mapping
const mcqAll = buildSessionItems(questions, {
  mocks: [1, 2, 3, 4, 5, 6, 7],
  dedup: false,
  shuffleOptions: true,
  style: "mcq",
  count: "all",
});
assert.strictEqual(mcqAll.length, 314);
for (const item of mcqAll) {
  assert.strictEqual(
    item.displayOptions[item.correctDisplayIdx].text,
    item.q.options[item.q.correctIndex].text,
    `Shuffled option mismatch on ${item.q.id}`
  );
  item.answer = item.correctDisplayIdx;
  assert.strictEqual(isItemCorrect(item), true);
}
const perfect = gradeSession(mcqAll);
assert.strictEqual(perfect.correct, 314);
assert.strictEqual(perfect.score10, 10);
assert.strictEqual(perfect.breakdown.length, 7);

// 4. True/False mode logic: proposed option matches expectedBool accurately
const tfItems = buildSessionItems(questions, {
  mocks: [2, 7],
  dedup: false,
  shuffleOptions: true,
  style: "tf",
  count: 40,
});
assert.strictEqual(tfItems.length, 40);
for (const it of tfItems) {
  assert.strictEqual(it.tf.expectedBool, it.tf.proposedOrigIdx === it.q.correctIndex);
  it.answer = it.tf.expectedBool;
  assert.strictEqual(isItemCorrect(it), true);
  it.answer = !it.tf.expectedBool;
  assert.strictEqual(isItemCorrect(it), false);
}

// 5. Mixed mode contains mcq, tf, and recall; Recall hint-to-MCQ grades by display index
const mixed = buildSessionItems(questions, {
  mocks: [1, 2, 3, 4, 5, 6, 7],
  dedup: false,
  shuffleOptions: true,
  style: "mixed",
  count: 60,
});
const formats = new Set(mixed.map((x) => x.format));
assert(formats.has("mcq") && formats.has("tf") && formats.has("recall"), "Mixed must include all 3 styles");

const recallItem = mixed.find((x) => x.format === "recall");
recallItem.answer = true;
assert.strictEqual(isItemCorrect(recallItem), true);
recallItem.recallHintedMcq = true;
recallItem.answer = recallItem.correctDisplayIdx;
assert.strictEqual(isItemCorrect(recallItem), true);

assert.strictEqual(formatDuration(125), "02:05");
console.log("ALL SELF-CHECKS PASSED (314 questions, MCQ/TF/Recall/Mixed, grading & dedup verified).");
