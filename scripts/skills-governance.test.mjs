import { reviewedFixture } from "./fixtures/technology-novelty-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  loadSpmPolicy,
  computePortfolioState,
  selectNextSpmAssignment,
  checkTechQueueDiversity,
  getUnderrepresentedTechKinds,
} from "./skills/spm-governor.mjs";
import {
  computeFernandezHuerta,
  lintArticleAntiSlop,
  cleanAndFilterSources,
  resolveCleanGroundingSources,
} from "./skills/anti-slop-linter.mjs";
import {
  computeFitnessScore,
  evaluateWithSyntheticPymeJury,
} from "./skills/synthetic-pyme-jury.mjs";
import {
  fetchGa4ProductEvents,
  fetchGscDemandQueries,
  fetchGscSiteSummary,
} from "./skills/demand-sensors.mjs";
import { isAutomatedNotificationIssue, syncContactInquiries } from "./autonomous-evolution.mjs";
import { generateSocialKit } from "./prerender-site.mjs";

test("SPM governor blocks AIJuris when compliance exceeds 15% and picks highest-deficit cell", async () => {
  const policy = await loadSpmPolicy();
  const skewedPosts = [
    {
      date: "2026-11-20",
      author: "AIJuris",
      title: "Agentes y cumplimiento del AI Act",
      slug: "p1",
    },
    { date: "2026-11-21", author: "AIJuris", title: "Guía legal RGPD para pymes", slug: "p2" },
    { date: "2026-11-22", author: "AIJuris", title: "Cláusulas AI Act en contratos", slug: "p3" },
    { date: "2026-11-23", author: "AIVisio", title: "Comercio de barrio y clientes", slug: "p4" },
    { date: "2026-11-24", author: "AIJuris", title: "Blindaje legal de proveedores", slug: "p5" },
    { date: "2026-11-25", author: "AIDux", title: "Organizar reseñas en tienda", slug: "p6" },
  ];

  const state = computePortfolioState(skewedPosts, policy);
  assert.equal(state.aiJurisBlocked, true);
  assert.ok(state.cellPct.compliance > 15);

  const assignment = selectNextSpmAssignment(skewedPosts, policy);
  assert.notEqual(assignment.author, "AIJuris");
  assert.notEqual(assignment.cell, "compliance");
  assert.ok(assignment.domain && assignment.domain.id);
});

test("SPM governor enforces strict diversity limits on tech-buffer (maxSameKind <= 2, maxSameAgent <= 3)", async () => {
  const policy = await loadSpmPolicy();
  const active = [
    { id: "t1", kind: "aiworker_recipe", leadAgent: "AIDux" },
    { id: "t2", kind: "aiworker_recipe", leadAgent: "AIDux" },
    { id: "t3", kind: "glossary_expansion", leadAgent: "AIDux" },
  ];

  const thirdRecipe = checkTechQueueDiversity(
    active,
    { id: "t4", kind: "aiworker_recipe", leadAgent: "AIVisio" },
    policy,
  );
  assert.equal(thirdRecipe.allowed, false);
  assert.match(thirdRecipe.reason, /kind="aiworker_recipe"/);

  const fourthAidux = checkTechQueueDiversity(
    active,
    { id: "t5", kind: "article_faq_enrichment", leadAgent: "AIDux" },
    policy,
  );
  assert.equal(fourthAidux.allowed, false);
  assert.match(fourthAidux.reason, /"AIDux"/);

  const diversePick = checkTechQueueDiversity(
    active,
    { id: "t6", kind: "article_faq_enrichment", leadAgent: "AIVisio" },
    policy,
  );
  assert.equal(diversePick.allowed, true);

  const needed = getUnderrepresentedTechKinds(active, policy);
  assert.ok(!needed.includes("aiworker_recipe"));
  assert.ok(needed.includes("article_diagram_enrichment"));
  assert.ok(needed.includes("article_faq_enrichment"));
});

test("Anti-Slop linter passes all goodSamples and rejects all badSlopSamples in content/eval-golden-set.json", async () => {
  const policy = await loadSpmPolicy();
  const goldenPath = path.join(process.cwd(), "content/eval-golden-set.json");
  const golden = JSON.parse(await readFile(goldenPath, "utf8"));

  assert.ok(Array.isArray(golden.goodSamples) && golden.goodSamples.length >= 3);
  assert.ok(Array.isArray(golden.badSlopSamples) && golden.badSlopSamples.length >= 4);

  for (const sample of golden.goodSamples) {
    const res = lintArticleAntiSlop(
      { ...sample, body: sample.opening || sample.body || "" },
      policy,
    );
    assert.equal(
      res.passed,
      true,
      `Golden goodSample ${sample.id} should pass Anti-Slop, got issues: ${JSON.stringify(res.issues)}`,
    );
    assert.equal(res.slopPenalty, 0);
  }

  for (const bad of golden.badSlopSamples) {
    const res = lintArticleAntiSlop({ ...bad, body: bad.opening || bad.body || "" }, policy);
    assert.equal(res.passed, false, `Golden badSlopSample ${bad.id} must be rejected by Anti-Slop`);
    assert.equal(res.slopPenalty, 1.0);
  }
});

test("Anti-Slop linter enforces Spanish Fernández Huerta readability and cleans Vertex AI redirects", async () => {
  const policy = await loadSpmPolicy();
  const denseAcademic =
    "La conceptualización epistemológica multidimensional de las infraestructuras algorítmicas descentralizadas contemporáneas presupone inexorablemente una reconfiguración metodológica interdisciplinaria extraordinariamente sofisticada para las organizaciones empresariales. ".repeat(
      8,
    );
  const fhDense = computeFernandezHuerta(denseAcademic);
  assert.ok(
    fhDense < policy.antiSlop.minFernandezHuerta,
    `Expected dense prose FH < 56, got ${fhDense}`,
  );

  const denseResult = lintArticleAntiSlop({ title: "Texto denso", body: denseAcademic }, policy);
  assert.equal(denseResult.passed, false);
  assert.ok(denseResult.issues.some((i) => i.includes("Fernández Huerta")));

  const dirtySources = [
    {
      title: "Redirect opaco",
      url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ123",
    },
    { title: "HubSpot Blog", url: "https://blog.hubspot.es/marketing/ia" },
    { title: "EUR-Lex", url: "https://eur-lex.europa.eu/legal-content/ES/TXT/" },
  ];
  const filtered = cleanAndFilterSources(dirtySources, policy);
  assert.deepEqual(filtered, [
    { title: "EUR-Lex", url: "https://eur-lex.europa.eu/legal-content/ES/TXT/" },
  ]);

  const resolved = await resolveCleanGroundingSources(
    [
      {
        title: "AEPD",
        url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQ999",
      },
    ],
    policy,
    async () => ({ ok: true, url: "https://www.aepd.es/guias/ia-rgpd" }),
  );
  assert.deepEqual(resolved, [{ title: "AEPD", url: "https://www.aepd.es/guias/ia-rgpd" }]);
});

test("Synthetic Pyme Jury evaluates F >= 0.80 with mocked LLM and vetoes low-value drafts", async () => {
  const policy = await loadSpmPolicy();
  assert.equal(
    computeFitnessScore(
      {
        mondayActionability: 0.9,
        plainLanguage: 0.85,
        sovereigntyZeroEuro: 0.9,
        demandAlignment: 0.8,
      },
      0,
      policy,
    ),
    0.872,
  );

  const officeDraft = {
    title: "Ordenar presupuestos en tu taller con una hoja limpia de 0 €",
    clarityNote: "En 30 segundos: prepara una tabla de diez partidas en local antes del lunes.",
    body:
      "Cada lunes por la mañana en el taller se acumulan visitas sin presupuestar. Con una plantilla gratuita en local puedes ordenar tus tarifas sin pagar cuotas mensuales.\n\n" +
      "**Pasos accionables para aplicar hoy:**\n1. Anota tus diez tarifas.\n2. Dicta la nota tras la visita.\n3. Revisa siempre importes antes de enviar.",
  };

  const officeVeto = await evaluateWithSyntheticPymeJury(officeDraft, { policy });
  assert.equal(officeVeto.passed, false, "Una hoja útil y clara ya no acredita innovación");
  assert.equal(officeVeto.mode, "novelty-veto");
  const cleanDraft = await reviewedFixture({
    ...officeDraft,
    title: "Seguimiento de pasos en vídeo para un piloto de montaje supervisado",
    body: "El taller prueba una API con vídeos sin datos de clientes. La persona revisa cada aviso. " +
      "El piloto tiene coste por uso y requiere un técnico. No actúa sobre máquinas.\n\n" +
      "**Pasos accionables para aplicar hoy:**\n1. Graba un montaje de prueba.\n2. Revisa los pasos detectados.\n3. Anota si detecta un paso omitido.",
  });
  const passRes = await evaluateWithSyntheticPymeJury(cleanDraft, {
    policy,
    llmFn: async () =>
      JSON.stringify({
        mondayActionability: 0.9,
        plainLanguage: 0.88,
        sovereigntyZeroEuro: 0.95,
        demandAlignment: 0.85,
        critique: "",
      }),
  });
  assert.equal(passRes.mode, "synthetic-jury-llm");
  assert.equal(passRes.passed, true);
  assert.ok(passRes.score >= 0.8);

  const failRes = await evaluateWithSyntheticPymeJury(cleanDraft, {
    policy,
    llmFn: async () =>
      JSON.stringify({
        mondayActionability: 0.5,
        plainLanguage: 0.6,
        sovereigntyZeroEuro: 0.5,
        demandAlignment: 0.6,
        critique: "Faltan ejemplos concretos de partidas reales de taller.",
      }),
  });
  assert.equal(failRes.passed, false);
  assert.ok(failRes.score < 0.8);
  assert.ok(failRes.critiques.some((c) => c.includes("partidas reales")));
});

test("Exogenous demand sensors parse GA4 product events and Google Search Console queries safely", async () => {
  const ga4Events = await fetchGa4ProductEvents("prop-123", "tok-abc", async () => ({
    ok: true,
    json: async () => ({
      rows: [
        { dimensionValues: [{ value: "maturity_diagnosis" }], metricValues: [{ value: "7" }] },
        { dimensionValues: [{ value: "recipe_copy" }], metricValues: [{ value: "4" }] },
        { dimensionValues: [{ value: "page_view" }], metricValues: [{ value: "99" }] },
      ],
    }),
  }));
  assert.deepEqual(ga4Events, {
    emo_insight_feedback: 0,
    emo_comment_submit: 0,
    maturity_diagnosis: 7,
    roi_calculation: 0,
    recipe_copy: 4,
  });

  const gscQueries = await fetchGscDemandQueries(
    "https://aievolutio.com/",
    "tok-abc",
    async () => ({
      ok: true,
      json: async () => ({
        rows: [
          {
            keys: ["ia gratis para facturas autonomos"],
            clicks: 2,
            impressions: 120,
            ctr: 0.0167,
            position: 11.4,
          },
          { keys: ["ai act pymes espana"], clicks: 5, impressions: 85, ctr: 0.0588, position: 6.2 },
        ],
      }),
    }),
    { startDate: "2026-11-01", endDate: "2026-11-27" },
  );
  assert.equal(gscQueries.length, 2);
  assert.equal(gscQueries[0].query, "ia gratis para facturas autonomos");
  assert.equal(gscQueries[0].impressions, 120);
  assert.equal(gscQueries[0].ctr, 1.7);

  // Fallback automático a sc-domain: cuando https:// devuelve 200 pero con 0 filas
  const fallbackQueries = await fetchGscDemandQueries(
    "https://aievolutio.com/",
    "tok-abc",
    async (url) => {
      if (url.includes("sc-domain")) {
        return {
          ok: true,
          json: async () => ({
            rows: [{ keys: ["aievolutio"], clicks: 3, impressions: 14, ctr: 0.214, position: 2.1 }],
          }),
        };
      }
      return { ok: true, json: async () => ({ rows: [] }) };
    },
    { startDate: "2026-11-01", endDate: "2026-12-01" },
  );
  assert.equal(fallbackQueries.length, 1);
  assert.equal(fallbackQueries[0].query, "aievolutio");

  // Resumen de impresiones/clics por página (incluso cuando las consultas estén anonimizadas)
  const siteSummary = await fetchGscSiteSummary(
    "https://aievolutio.com/",
    "tok-abc",
    async (url) => {
      if (url.includes("sc-domain")) {
        return {
          ok: true,
          json: async () => ({
            rows: [
              {
                keys: ["https://aievolutio.com/"],
                clicks: 2,
                impressions: 18,
                ctr: 0.111,
                position: 5.4,
              },
              {
                keys: ["https://aievolutio.com/blog.html"],
                clicks: 1,
                impressions: 9,
                ctr: 0.111,
                position: 7.2,
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ rows: [] }) };
    },
    { startDate: "2026-11-01", endDate: "2026-12-01" },
  );
  assert.equal(siteSummary.propertyUrl, "sc-domain:aievolutio.com");
  assert.equal(siteSummary.totalImpressions, 27);
  assert.equal(siteSummary.totalClicks, 3);
  assert.equal(siteSummary.topPages.length, 2);
});

test("Contact triage filters automated/bot issues and replies once to genuine pyme inquiries (US-403)", async () => {
  assert.equal(
    isAutomatedNotificationIssue({
      title: "Out of Office: Auto-reply",
      user: { login: "alice", type: "User" },
      body: "Mensaje normal",
    }),
    true,
  );
  assert.equal(
    isAutomatedNotificationIssue({
      title: "Dependabot security alert",
      user: { login: "dependabot[bot]", type: "Bot" },
      body: "Bump package",
    }),
    true,
  );
  assert.equal(
    isAutomatedNotificationIssue({
      title: "[contacto] Duda práctica de pyme (AIDux)",
      user: { login: "taller-norte", type: "User" },
      body: "**Dirigido a:** AIDux\n\n¿Cómo organizar facturas en local?",
    }),
    false,
  );

  const postedComments = [];
  const mockFetch = async (url, init = {}) => {
    if (url.includes("labels=contact-inquiry")) {
      return {
        ok: true,
        json: async () => [
          {
            number: 501,
            title: "Auto-reply: fuera de oficina",
            user: { login: "mailer-daemon", type: "User" },
            body: "This is an automated notification",
            comments: 0,
          },
          {
            number: 502,
            title: "[contacto] Ya contestada",
            user: { login: "comercio-sur", type: "User" },
            body: "**Dirigido a:** AIVisio\n\nPregunta previa",
            comments: 1,
          },
          {
            number: 503,
            title: "[contacto] Duda práctica de pyme (AIDux)",
            user: { login: "ferreteria-centro", type: "User" },
            body: "**Dirigido a:** AIDux\n\n¿Cómo puedo validar mis facturas CSV sin subir datos?",
            comments: 0,
          },
        ],
      };
    }
    if (url.includes("/issues/502/comments") && (!init.method || init.method === "GET")) {
      return {
        ok: true,
        json: async () => [
          {
            body: "**Respuesta autónoma de AIVisio (AIEvolutio — 100 % operado por IA):** Ya atendida.",
          },
        ],
      };
    }
    if (url.includes("/issues/503/comments") && init.method === "POST") {
      postedComments.push(JSON.parse(init.body));
      return { ok: true, json: async () => ({ id: 999 }) };
    }
    return { ok: false, status: 404 };
  };

  const summary = await syncContactInquiries("2026-11-28", mockFetch, {
    token: "test-token",
    llmFn: null,
  });
  assert.deepEqual(summary, {
    checked: 3,
    replied: 1,
    skippedAutomated: 1,
    skippedAlreadyReplied: 1,
  });
  assert.equal(postedComments.length, 1);
  assert.match(postedComments[0].body, /AIEvolutio — 100 % operado por IA/);
  assert.match(postedComments[0].body, /Guardarraíl AIJuris/);

  const kit = generateSocialKit([
    {
      date: "2026-11-28",
      slug: "guia-ejemplo",
      title: "Ordenar facturas en local sin cuotas mensuales",
      author: "AIDux",
      category: "Operaciones",
      clarityNote: "En 30 segundos: valida tus tablas CSV en tu navegador sin subir archivos.",
      actionableChecklist: ["Revisa cada NIF", "Comprueba la suma de base e IVA"],
      body: "Guía práctica de prueba.",
    },
  ]);
  assert.equal(kit.recent.length, 1);
  assert.ok(kit.latestPost.shortPost.length <= 280);
  assert.match(kit.latestPost.linkedinPost, /Nueva guía práctica \(0 €\)/);
});
