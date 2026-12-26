import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { noveltyCutoff, reviewTechnologyNovelty, validateTechnologyNovelty,
  validateEditorialApproval } from "./skills/technology-novelty.mjs";
import { evaluateWithSyntheticPymeJury } from "./skills/synthetic-pyme-jury.mjs";
import { approveEditorialCandidate, ensureEditorialBuffer, getActiveBufferedCandidates,
  integrateNewPost, runEditorialWriter, runFrontierStateOfTheArtResearch, executeTechBufferItem,
  technicalNoveltyCandidate, validateArticleQuality } from "./autonomous-evolution.mjs";
import { AS_OF, innovationFixture, groundedReviewerFixture, juryFixture, reviewedFixture,
  assessmentFixture } from "./fixtures/technology-novelty-fixtures.mjs";

const draft = () => ({ title: "Piloto de seguimiento en vídeo para un taller", slug: "piloto-video-taller",
  author: "AIDux", clarityNote: "En 30 segundos: prueba local con revisión humana y coste explícito.",
  body: "El taller usa un vídeo de prueba sin datos privados. La persona revisa cada aviso. " +
    "El piloto usa software abierto con coste de integración. No actúa sobre máquinas.", innovation: innovationFixture() });
const options = () => ({ asOf: AS_OF, reviewerFn: groundedReviewerFixture() });

test("the date gate uses a rolling two-year boundary including leap days", () => {
  assert.equal(noveltyCutoff(AS_OF), "2024-12-26");
  assert.equal(noveltyCutoff("2028-02-29"), "2026-02-28");
  assert.equal(noveltyCutoff("2026-02-30"), null);
});

test("independent review accepts a supported pilot without requiring office software or zero cost", async () => {
  const result = await reviewTechnologyNovelty(draft(), options());
  assert.equal(result.passed, true);
  assert.equal(result.article.noveltyReview.assessment.evidence.length, 2);
});

test("golden regression: useful office work, marketing and unsupported claims cannot compensate novelty", async () => {
  const golden = JSON.parse(await readFile("content/eval-golden-set.json", "utf8"));
  for (const sample of golden.noveltyRegressionCases) {
    const result = await reviewTechnologyNovelty(draft(), { asOf: AS_OF,
      reviewerFn: groundedReviewerFixture(sample.reviewOverrides) });
    assert.equal(result.passed, sample.expectedPass, sample.id);
  }
});

test("old capability, exact cutoff, future and impossible dates are rejected despite a perfect score", async () => {
  for (const date of ["2024-01-01", "2024-12-26", "2027-01-01", "2026-02-30"]) {
    const article = draft(); article.innovation.firstAvailableAt = date;
    const result = await reviewTechnologyNovelty(article, { asOf: AS_OF,
      reviewerFn: groundedReviewerFixture({ firstAvailableAt: date, noveltyScore: 1 }) });
    assert.equal(result.passed, false, date);
  }
});

test("an article cannot mint its own approval by supplying a model verdict in the generated JSON", async () => {
  const result = await reviewTechnologyNovelty({ ...draft(), noveltyReview: { passed: true,
    assessment: assessmentFixture() } }, { asOf: AS_OF });
  assert.equal(result.passed, false);
});

test("network outage, ungrounded fallback, truncated JSON and missing verdict fields all abstain", async () => {
  for (const reviewerFn of [async () => { throw new Error("offline"); }, async () => null,
    async () => ({ text: JSON.stringify(assessmentFixture()), sources: [], grounded: false }),
    async () => ({ text: '{"claimSupported":true,', sources: [], grounded: true }),
    async () => ({ text: "{}", sources: [], grounded: true })]) {
    assert.equal((await reviewTechnologyNovelty(draft(), { asOf: AS_OF, reviewerFn })).passed, false);
  }
});

test("citations must match the independent grounding and include two distinct dated sources", async () => {
  const raw = await groundedReviewerFixture()();
  const variants = [
    { ...raw, sources: [] },
    { ...raw, sources: raw.sources.slice(0, 1) },
    { ...raw, text: JSON.stringify(assessmentFixture({ evidence: [null] })) },
    { ...raw, text: JSON.stringify(assessmentFixture({ evidence: [
      ...assessmentFixture().evidence.map((e) => ({ ...e, kind: "corroborating" }))] })) },
    { ...raw, text: JSON.stringify(assessmentFixture({ evidence: [
      ...assessmentFixture().evidence.map((e) => ({ ...e, publishedAt: "2027-01-01" }))] })) },
  ];
  for (const value of variants) {
    assert.equal((await reviewTechnologyNovelty(draft(), { asOf: AS_OF, reviewerFn: async () => value })).passed, false);
  }
});

test("reviews expire, reject future timestamps and are invalidated by edits", async () => {
  const article = await reviewedFixture(draft());
  assert.equal(validateTechnologyNovelty(article, "2027-01-02").passed, true);
  assert.equal(validateTechnologyNovelty(article, "2027-01-03").passed, false);
  assert.equal(validateTechnologyNovelty(article, "2026-12-25").passed, false);
  assert.equal(validateTechnologyNovelty({ ...article, body: article.body + " Texto cambiado." }, AS_OF).passed, false);
});

test("jury fallback is never an approval, including partial and malformed responses", async () => {
  const article = await reviewedFixture(draft());
  for (const llmFn of [null, async () => null, async () => "{}", async () => '{"mondayActionability":1,']) {
    assert.equal((await evaluateWithSyntheticPymeJury(article, { asOf: AS_OF, llmFn })).passed, false);
  }
  let count = 0;
  const partial = await evaluateWithSyntheticPymeJury(article, { asOf: AS_OF,
    llmFn: async () => ++count === 3 ? null : juryFixture() });
  assert.equal(partial.passed, false);
});

test("jury reads the complete article, including an issue beyond character 3800", async () => {
  const body = "El taller revisa cada paso con calma. ".repeat(150) + "FINAL_CRITICAL_MARKER";
  const article = await reviewedFixture({ ...draft(), body });
  let inspected = 0;
  const result = await evaluateWithSyntheticPymeJury(article, { asOf: AS_OF, llmFn: async (prompt) => {
    assert.ok(prompt.includes("FINAL_CRITICAL_MARKER")); inspected++; return juryFixture();
  } });
  assert.equal(result.passed, true);
  assert.equal(inspected, 3);
});

test("a complete jury creates a content-bound approval, and publication rejects changes before writing", async () => {
  const approved = await approveEditorialCandidate(draft(), AS_OF, {
    noveltyReviewerFn: groundedReviewerFixture(), juryFn: juryFixture });
  assert.ok(approved);
  assert.equal(validateEditorialApproval(approved, AS_OF).passed, true);
  const changed = { ...approved, body: "Plantilla manual con otro contenido", date: AS_OF };
  assert.equal(validateEditorialApproval(changed, AS_OF).passed, false);
  assert.equal(await integrateNewPost(changed, []), false);
});

test("legacy and expired buffer entries are inactive; a short reserve cannot trigger curated backfill", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "novelty-buffer-"));
  try {
    const bufferPath = path.join(tmp, "editorial-buffer.json");
    const legacy = { ...draft(), used: false, fitnessScore: 1 }; delete legacy.innovation;
    assert.equal(getActiveBufferedCandidates({ items: [legacy] }, [], [], AS_OF).length, 0);
    await writeFile(bufferPath, JSON.stringify({ items: [legacy] }));
    const result = await ensureEditorialBuffer({ existingPosts: [], editorialLog: [] }, {}, AS_OF, {
      bufferPath, generatorFn: async () => null, juryFn: null, skipRepair: true });
    assert.equal(result.activeCount, 0);
    assert.equal(result.buffer.quarantined.length, 1);
    assert.equal(result.buffer.quarantined[0].body, legacy.body);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});

test("Frontier-Scout abstains without evidence instead of returning the static radar bank", async () => {
  const store = { frontierLog: [] };
  const result = await runFrontierStateOfTheArtResearch({}, store, AS_OF, {
    generatorFn: async () => null });
  assert.equal(result, null);
  assert.deepEqual(store.frontierLog, []);
});

test("direct writer and curated fallback cannot publish without the same approvals", async () => {
  const telemetry = { existingPosts: [], editorialLog: [], allExistingTitles: [], recommendedAuthor: "AIDux" };
  const briefing = { suggestedTitle: "Piloto de inspección visual", readerNeed: "Detectar un montaje incompleto",
    angle: "Ensayo en vídeo supervisado", actionType: "Probar un vídeo", readerProfile: "Taller" };
  assert.equal(await runEditorialWriter(telemetry, briefing, AS_OF, { generatorFn: async () => null,
    juryFn: null }), null);
});

test("the direct writer returns a complete approved article and the saved public fields retain a valid receipt", async () => {
  const paragraph = "El taller mira un vídeo de prueba y revisa cada aviso con calma. ".repeat(31);
  const article = { ...draft(), body: [paragraph, "### Entrada y prueba", paragraph,
    "### Control del paso", paragraph, "### Revisión final", "| Paso | Control |\n| --- | --- |\n| Vídeo | Persona |",
    "**Pasos accionables para aplicar hoy:**\n1. Graba una prueba.\n2. Revisa los avisos.\n3. Anota los fallos."].join("\n\n") };
  assert.equal(validateArticleQuality(article).valid, true);
  const result = await runEditorialWriter({ existingPosts: [], editorialLog: [], allExistingTitles: [],
    recommendedAuthor: "AIDux" }, { suggestedTitle: article.title, readerNeed: "Detectar el paso omitido",
    angle: "Ensayo de vídeo supervisado", actionType: "Probar un vídeo", readerProfile: "Taller" }, AS_OF, {
    generatorFn: async () => ({ text: JSON.stringify(article), sources: [] }),
    noveltyReviewerFn: groundedReviewerFixture(), juryFn: juryFixture });
  assert.ok(result);
  assert.equal(validateEditorialApproval(result, AS_OF).passed, true);
  assert.equal(result.sources.length, 2, "Las fuentes del verificador se muestran en el artículo");
  const persisted = { ...result };
  for (const key of ["readerNeed", "angle", "actionType", "readerProfile", "seedQuestion"]) delete persisted[key];
  assert.equal(validateEditorialApproval(persisted, AS_OF).passed, true);
});

test("the technical recipe route requires the same novelty proof and rejects edits before writing", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "novelty-recipe-"));
  try {
    const item = { title: "Piloto de seguimiento en vídeo", kind: "aiworker_recipe", leadAgent: "AIDux",
      innovation: innovationFixture(), payload: { id: "fixture-video", title: "Piloto de vídeo", worker: "AIDux",
        promptTemplate: "Revisa los pasos del montaje de prueba", humanCheck: "Revisar cada aviso", privacyGuard: "Vídeo sin personas" } };
    await assert.rejects(executeTechBufferItem(item, { asOf: AS_OF }), /falta evidencia vigente/);
    const reviewed = await reviewTechnologyNovelty(technicalNoveltyCandidate(item), options());
    assert.equal(reviewed.passed, true);
    item.noveltyReview = reviewed.article.noveltyReview;
    item.sources = reviewed.article.sources;
    const recipesPath = path.join(tmp, "recipes.json");
    await executeTechBufferItem(item, { asOf: AS_OF, recipesPath, postsDir: tmp,
      glossaryPath: path.join(tmp, "glossary.json") });
    assert.equal(JSON.parse(await readFile(recipesPath, "utf8")).length, 1);
    item.payload.promptTemplate = "Rellena una hoja manual";
    await assert.rejects(executeTechBufferItem(item, { asOf: AS_OF }), /falta evidencia vigente/);
  } finally { await rm(tmp, { recursive: true, force: true }); }
});
