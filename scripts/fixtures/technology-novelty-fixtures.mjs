// Synthetic test doubles only. These URLs and verdicts are NOT production evidence.
import { reviewTechnologyNovelty } from "../skills/technology-novelty.mjs";

export const AS_OF = "2026-12-26";
export function innovationFixture() {
  return {
    capabilityId: "fixture-video-task-orchestration-v2",
    claim: "Seguir una tarea en vídeo y coordinar herramientas durante su ejecución",
    firstAvailableAt: "2026-07-30",
    baseline: "Antes se revisaban capturas sueltas y se comprobaba el final a mano",
    delta: "Seguimiento temporal de progreso y detección de fallos durante la ejecución",
    workflowBefore: "La persona mira el vídeo completo y marca cada paso",
    workflowAfter: "Vídeo → seguimiento de pasos → propuesta de incidencia → revisión humana",
    maturity: "pilot",
    availability: "API con integración técnica y entorno de prueba",
    cost: "Pago por uso e integración; sin ahorro garantizado",
    limitations: "No controla maquinaria; revisión humana y datos de prueba",
    acceptanceTest: "Vídeo de un montaje incompleto: debe identificar el paso omitido; falla si lo da por terminado",
  };
}

export function assessmentFixture(overrides = {}) {
  return {
    firstAvailableAt: "2026-07-30", claimSupported: true, articleMatchesClaim: true,
    materialCapabilityDelta: true, audienceFit: true, maturityAndCostHonest: true,
    reproducibleTest: true, equivalentBeforeCutoff: false, officeOnlyOutcome: false,
    noveltyScore: 0.9,
    counterSearch: { query: "fixture antecedente antes de 2024-12-26", conclusion: "fixture sin equivalente confirmado; no demuestra inexistencia universal" },
    evidence: [
      { url: "https://example.com/fixture-release", publishedAt: "2026-07-30", kind: "primary", supports: "fixture de fecha y capacidad" },
      { url: "https://example.org/fixture-docs", publishedAt: "2026-08-01", kind: "corroborating", supports: "fixture de acceso y límites" },
    ],
    ...overrides,
  };
}

export function groundedReviewerFixture(overrides = {}) {
  const assessment = assessmentFixture(overrides);
  return async () => ({ text: JSON.stringify(assessment), grounded: true,
    sources: assessment.evidence.map(({ url }) => ({ title: "Synthetic fixture", url })) });
}

export const juryFixture = async () => JSON.stringify({ mondayActionability: 0.9,
  plainLanguage: 0.9, sovereigntyZeroEuro: 0.9, demandAlignment: 0.9, critique: "" });

export async function reviewedFixture(article, asOf = AS_OF) {
  const result = await reviewTechnologyNovelty({ ...article, innovation: innovationFixture() }, {
    asOf, reviewerFn: groundedReviewerFixture(),
  });
  if (!result.passed) throw new Error(result.issues.join(" | "));
  return result.article;
}
