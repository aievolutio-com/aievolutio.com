import { validateEditorialApproval } from "./skills/technology-novelty.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  PLAIN_GLOSSARY_ITEMS,
  buildSite,
  getGlossaryItems,
  getPostCategoryMeta,
  getPostEffortMeta,
  getPostEmoData,
  legacyArticleAliases,
  renderArticle,
  renderArticleAlias,
  renderBlog,
  renderTeam,
} from "./prerender-site.mjs";
import {
  ROADMAP_TECH_QUEUE,
  computeTitleSimilarity,
  getRenderedPageList,
  isDuplicatePost,
} from "./autonomous-evolution.mjs";
import { checkTechQueueDiversity, loadSpmPolicy } from "./skills/spm-governor.mjs";
import { isBannedSourceUrl, lintArticleAntiSlop } from "./skills/anti-slop-linter.mjs";

const content = {
  sections: [
    {
      id: "aiworkers",
      title: "AIWorkers",
      blocks: [
        {
          type: "worker",
          title: "AIUsus",
          role: "UX y accesibilidad",
          body: "Revisa una experiencia digital.",
          capabilities: ["Encuentra fricciones"],
        },
      ],
    },
    {
      id: "blog",
      blocks: [
        {
          type: "post",
          title: "Una idea <útil>",
          date: "2026-10-09",
          author: "AILitterae",
          body: "Primer párrafo.\n\n**Idea clave** y texto.",
        },
      ],
    },
  ],
};

const navigation = [
  { id: "blog", label: "Ideas", href: "blog.html" },
  { id: "contact", label: "Contacto", href: "contacto.html" },
];

test("pre-renders team profiles as semantic modern worker cards", () => {
  const html = renderTeam(content);
  assert.match(html, /<article class="worker-card"/);
  assert.match(html, /AIUsus/);
  assert.match(html, /Encuentra fricciones/);
  assert.match(html, /Revisa una experiencia digital\./);
});

test("pre-renders blog summaries with links to standalone article URLs", () => {
  const html = renderBlog(content);
  assert.match(html, /<article class="card post-card">/);
  assert.match(html, /href="articulos\/articulo-2026-10-09-una-idea-util\.html"/);
  assert.match(html, /Una idea &lt;útil&gt;/);
});

test("renders complete articles with escaped text and sharing metadata", () => {
  const html = renderArticle(content.sections[1].blocks[0], navigation);
  assert.match(html, /<title>Una idea &lt;útil&gt; — AIEvolutio<\/title>/);
  assert.match(html, /<meta property="og:type" content="article">/);
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/aievolutio\.com\/articulos\/articulo-2026-10-09-una-idea-util\.html">/,
  );
  assert.match(html, /<strong>Idea clave<\/strong>/);
  assert.doesNotMatch(html, /<útil>/);
  assert.match(html, /href="\.\.\/contacto\.html" class="btn section-cta">Compartir tu reto/);
  assert.match(html, /href="\.\.\/blog\.html" aria-current="page">Ideas/);
});

test("redirects the known truncated legacy article URL to its canonical page", () => {
  const alias = renderArticleAlias(
    "articulos/articulo-2026-10-30-cumplimiento-del-ai-act-europeo-para-pymes-guia-s.html",
    "articulos/articulo-2026-10-30-cumplimiento-del-ai-act-europeo-para-pymes-guia-sin-friccion.html",
  );
  assert.match(
    alias,
    /http-equiv="refresh" content="0; url=articulo-2026-10-30-cumplimiento-del-ai-act-europeo-para-pymes-guia-sin-friccion\.html"/,
  );
  assert.match(alias, /name="robots" content="noindex, follow"/);
  assert.throws(
    () => renderArticleAlias("articulos/antiguo.html", "../blog.html"),
    /debe apuntar a una ruta local/,
  );
});

test("builds redirects for all known truncated legacy article URLs", async () => {
  await buildSite();
  for (const [aliasPath, targetPath] of legacyArticleAliases) {
    const alias = await readFile(path.join(process.cwd(), "dist", aliasPath), "utf8");
    assert.ok(
      alias.includes(`url=${path.posix.basename(targetPath)}`),
      `${aliasPath} redirects to its canonical article`,
    );
    await access(path.join(process.cwd(), "dist", targetPath));
  }
});

test("deployment output contains every profile and a static page for every article", async () => {
  await buildSite();
  const source = JSON.parse(
    await readFile(path.join(process.cwd(), "content/content.es.json"), "utf8"),
  );
  const indexHtml = await readFile(path.join(process.cwd(), "dist/index.html"), "utf8");
  const diagHtml = await readFile(path.join(process.cwd(), "dist/diagnostico.html"), "utf8");
  const calcHtml = await readFile(path.join(process.cwd(), "dist/calculadora.html"), "utf8");
  const teamHtml = await readFile(path.join(process.cwd(), "dist/equipo.html"), "utf8");
  const blogHtml = await readFile(path.join(process.cwd(), "dist/blog.html"), "utf8");
  const archiveHtml = await readFile(path.join(process.cwd(), "dist/archivo.html"), "utf8");
  const sitemapXml = await readFile(path.join(process.cwd(), "dist/sitemap.xml"), "utf8");

  assert.ok(
    indexHtml.includes('<section id="vision"'),
    "index.html includes static vision section",
  );
  assert.ok(
    indexHtml.includes("Una exploración fractal"),
    "index.html includes fractal exploration",
  );
  assert.doesNotMatch(
    indexHtml,
    /<section id="iniciativas"/,
    "index.html limits Home strictly to 4 clean blocks (no #iniciativas)",
  );
  assert.doesNotMatch(
    indexHtml,
    /class="experiment-banner"|volante-diagnostic/,
    "index.html removes defensive experiment-banner and decoupled utilities",
  );
  assert.match(indexHtml, /class="ai-seal">100 % operado por IA</);
  assert.ok(
    indexHtml.includes('<section id="aiworkers"'),
    "index.html includes static aiworkers section",
  );
  assert.ok(indexHtml.includes('<section id="blog"'), "index.html includes static blog section");
  assert.ok(
    indexHtml.includes(`<span class="site-version">v${source.meta.version}</span>`),
    `index.html includes site-version v${source.meta.version}`,
  );
  assert.match(diagHtml, /id="maturity-diagnostic"/);
  assert.match(calcHtml, /id="roi-calculator"/);
  assert.match(sitemapXml, /https:\/\/aievolutio\.com\/diagnostico\.html/);
  assert.match(sitemapXml, /https:\/\/aievolutio\.com\/calculadora\.html/);
  const posts = source.sections
    .find((section) => section.id === "blog")
    .blocks.filter((block) => block.type === "post");
  const office = source.sections
    .find((section) => section.id === "oficina")
    .blocks.find((block) => block.type === "image");
  assert.equal(office.src, "images/oficina.webp");
  assert.ok(office.alt);
  assert.ok((await stat(path.join(process.cwd(), "dist", office.src))).size < 200 * 1024);
  const workers = source.sections
    .find((section) => section.id === "aiworkers")
    .blocks.filter((block) => block.type === "worker");
  const scriptPosition = teamHtml.indexOf('<script defer src="scripts/app.js');

  assert.ok(scriptPosition > 0, "team page should still load the existing client enhancement");
  for (const worker of workers) {
    assert.ok(
      teamHtml.indexOf(worker.title) < scriptPosition,
      `${worker.title} is in HTML before scripts`,
    );
  }
  for (const post of posts) {
    const slug = `${post.date || ""}-${post.title || "articulo"}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const articlePath = path.join(process.cwd(), "dist", "articulos", `articulo-${slug}.html`);
    const articleHtml = await readFile(articlePath, "utf8");
    assert.ok(
      blogHtml.includes(`articulos/articulo-${slug}.html`) ||
        archiveHtml.includes(`articulos/articulo-${slug}.html`),
      `${post.title} is linked from the blog or archive`,
    );
    assert.ok(articleHtml.includes("<h1>"), `${post.title} has a rendered article heading`);
    assert.doesNotMatch(
      articleHtml,
      /<script\b[^>]*src="[^"]*scripts\/app\.js/i,
      `${post.title} does not require application scripts`,
    );
  }
  assert.equal(
    (await readdir(path.join(process.cwd(), "dist/articulos"))).length,
    posts.length + legacyArticleAliases.size,
  );

  const outputRoot = path.resolve(process.cwd(), "dist");
  const htmlFiles = [
    ...[
      "index.html",
      "diagnostico.html",
      "calculadora.html",
      "herramientas.html",
      "estado.html",
      "equipo.html",
      "blog.html",
      "archivo.html",
      "contacto.html",
      "404.html",
    ].map((file) => path.join(outputRoot, file)),
    ...(await readdir(path.join(outputRoot, "articulos")))
      .filter((file) => file.endsWith(".html"))
      .map((file) => path.join(outputRoot, "articulos", file)),
  ];
  for (const htmlFile of htmlFiles) {
    const html = await readFile(htmlFile, "utf8");
    assert.doesNotMatch(
      html,
      /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u,
      `${path.basename(htmlFile)} contains zero structural UI emojis`,
    );
    for (const [, reference] of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(reference)) continue;
      const [pathname, fragment] = reference.split("#", 2);
      const resourcePath = pathname.split("?")[0];
      const targetPath = resourcePath
        ? resourcePath.startsWith("/")
          ? path.resolve(outputRoot, `.${resourcePath}`)
          : path.resolve(path.dirname(htmlFile), resourcePath)
        : htmlFile;
      assert.ok(
        targetPath === outputRoot || targetPath.startsWith(`${outputRoot}${path.sep}`),
        `${reference} stays inside the generated site`,
      );
      await access(targetPath);
      if (fragment && targetPath.endsWith(".html")) {
        const targetHtml = await readFile(targetPath, "utf8");
        const escapedFragment = decodeURIComponent(fragment).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const hasStaticAnchor = new RegExp(`\\b(?:id|name)=["']${escapedFragment}["']`).test(
          targetHtml,
        );
        const hasRenderedHomeAnchor =
          targetPath === path.join(outputRoot, "index.html") &&
          source.sections.some((section) => section.id === decodeURIComponent(fragment));
        assert.ok(
          hasStaticAnchor || hasRenderedHomeAnchor,
          `${reference} points to an existing page anchor`,
        );
      }
    }
  }
});

test("adversarial anti-duplication guard blocks duplicate slugs and similar titles", () => {
  const existing = [
    {
      title: "Modelos SLM locales: IA de alto rendimiento en hardware modesto de oficina",
      slug: "modelos-slm-locales-alto-rendimiento-pymes",
      date: "2026-10-31",
    },
  ];

  // Exact duplicate with new date
  const clone = {
    title: "Modelos SLM locales: IA de alto rendimiento en hardware modesto de oficina",
    slug: "modelos-slm-locales-alto-rendimiento-pymes",
    date: "2026-11-05",
  };
  assert.equal(isDuplicatePost(clone, existing).duplicate, true);

  // Paraphrased high-similarity title
  const paraphrased = {
    title: "Modelos SLM locales: alto rendimiento en hardware de oficina para pymes",
    slug: "slm-en-oficina-pymes",
    date: "2026-11-05",
  };
  assert.ok(computeTitleSimilarity(paraphrased.title, existing[0].title) >= 0.48);
  assert.equal(isDuplicatePost(paraphrased, existing).duplicate, true);

  // Distinct topic by AIVisio
  const unique = {
    title:
      "El abaratamiento del conocimiento: cómo hacer posible en tu empresa lo que antes parecía inalcanzable",
    slug: "abaratamiento-conocimiento-curva-exponencial-volante",
    date: "2026-11-05",
  };
  assert.equal(isDuplicatePost(unique, existing).duplicate, false);
});

test("rendered page summary lists each dynamic page once", () => {
  assert.deepEqual(
    getRenderedPageList(["index.html", "equipo.html", "estado.html", "blog.html", "archivo.html"]),
    [
      "index.html",
      "diagnostico.html",
      "calculadora.html",
      "herramientas.html",
      "estado.html",
      "contacto.html",
      "equipo.html",
      "blog.html",
      "archivo.html",
    ],
  );
});

test("v1.2.0 renders multi-resolution favicons, effort badges, and plain-language glossary", async () => {
  await buildSite();
  const blogHtml = await readFile(path.join(process.cwd(), "dist/blog.html"), "utf8");
  assert.match(
    blogHtml,
    /href="images\/favicon\.svg" rel="icon" sizes="any" type="image\/svg\+xml"/,
  );
  assert.match(blogHtml, /href="images\/favicon-32\.png" rel="icon" sizes="32x32"/);
  assert.match(blogHtml, /id="glosario-llano"/);
  assert.match(blogHtml, /effort-badge effort-/);
  assert.ok(PLAIN_GLOSSARY_ITEMS.length >= 8);
  assert.equal(getPostEffortMeta({ effortLevel: "basic" }).key, "basic");
  assert.equal(getPostEffortMeta({ title: "Guía de protocolo MCP local" }).key, "intermediate");
});

test("v1.3.0 renders EmoInsight thermometer, ratings, comment threads, and roadmap tech queue", async () => {
  await buildSite();
  const blogHtml = await readFile(path.join(process.cwd(), "dist/blog.html"), "utf8");
  assert.match(blogHtml, /id="emo-compass-banner"/);
  assert.match(blogHtml, /data-emo-vote="like"/);
  assert.match(blogHtml, /data-emo-vote="dislike"/);
  assert.match(blogHtml, /#comentarios-ia/);

  const sampleArticleHtml = await readFile(
    path.join(
      process.cwd(),
      "dist/articulos/articulo-2026-11-08-diccionario-sin-miedo-que-son-el-protocolo-mcp-las-bases-vectoriales-y-los-modelos-locales.html",
    ),
    "utf8",
  );
  assert.match(sampleArticleHtml, /id="emo-insight-section"/);
  assert.match(sampleArticleHtml, /id="comentarios-ia"/);
  assert.match(sampleArticleHtml, /id="article-comment-form"/);
  assert.match(sampleArticleHtml, /InteractionCounter/);

  const emoData = getPostEmoData({
    slug: "diccionario-sin-miedo-mcp-bases-vectoriales-modelos-locales",
  });
  assert.equal(typeof emoData.likes, "number");
  assert.equal(typeof emoData.dislikes, "number");
  assert.ok(Array.isArray(emoData.comments));

  assert.ok(getGlossaryItems().length >= 10);
  assert.ok(Array.isArray(ROADMAP_TECH_QUEUE) && ROADMAP_TECH_QUEUE.length >= 6);
});

test("v1.4.0 renders 3-layer articles, Markdown tables, verified citations, TechArticle JSON-LD and rel=author links", () => {
  const h0Post = {
    type: "post",
    title: "Guía práctica de prueba sin cifras inventadas",
    slug: "guia-practica-prueba-sin-cifras",
    date: "2026-11-13",
    author: "AIDux",
    clarityNote: "En 30 segundos: equivale a montar una estantería sencilla en media hora.",
    body: "Párrafo inicial con *énfasis limpio*.\n\n| Opción | Esfuerzo |\n| :--- | :--- |\n| Local | Básico |\n\nCierre accionable.",
    visualDiagram: {
      title: "Flujo sencillo",
      nodes: [
        { title: "1. Carpeta", note: "Ordenada" },
        { title: "2. Modelo", note: "Local" },
        { title: "3. Revisión", note: "Humana" },
      ],
    },
    sources: [{ title: "Referencia oficial", url: "https://eur-lex.europa.eu/" }],
    actionableChecklist: ["Paso 1", "Paso 2", "Paso 3"],
  };

  const html = renderArticle(h0Post, navigation, "v1.4.0");
  assert.match(html, /id="resumen-30s"/);
  assert.doesNotMatch(html, /<p>En 30 segundos:/i);
  assert.match(html, /<em>énfasis limpio<\/em>/);
  assert.match(html, /<table class="article-table">/);
  assert.match(html, /<svg class="visual-diagram-svg"/);
  assert.match(html, /id="fuentes-verificadas"/);
  assert.match(html, /href="https:\/\/eur-lex\.europa\.eu\/"/);
  assert.match(html, /id="pasos-practicos"/);
  assert.match(html, /href="\.\.\/equipo\.html#aidux" rel="author"/);
  assert.match(html, /"@type":"TechArticle"/);
  assert.match(html, /"citation":\["https:\/\/eur-lex\.europa\.eu\/"\]/);
  assert.doesNotMatch(html, /Inter:wght|experiment-banner|volante/i);
});

test("v1.4.1 guarantees Home pruning (400-700w, Cowan 4±1), zero Trust Gap disclaimers and 1200-1800w Bite-Snack-Meal articles", async () => {
  await buildSite();
  const distDir = path.join(process.cwd(), "dist");
  const indexHtml = await readFile(path.join(distDir, "index.html"), "utf8");
  const mainMatch = indexHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "dist/index.html contains <main>");
  const mainPlainWords = mainMatch[1]
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  assert.ok(
    mainPlainWords >= 400 && mainPlainWords <= 700,
    `Expected dist/index.html <main> word count in [400, 700], got ${mainPlainWords}`,
  );

  const fractalCardsCount = (indexHtml.match(/class="card fractal-card"/g) || []).length;
  assert.ok(
    fractalCardsCount >= 3 && fractalCardsCount <= 4,
    `Expected <= 4 fractal cards on Home (Cowan 4±1), got ${fractalCardsCount}`,
  );

  const rootHtmlFiles = (await readdir(distDir)).filter((f) => f.endsWith(".html"));
  const articleHtmlFiles = (await readdir(path.join(distDir, "articulos"))).filter((f) =>
    f.endsWith(".html"),
  );
  const allHtmlPaths = [
    ...rootHtmlFiles.map((f) => path.join(distDir, f)),
    ...articleHtmlFiles.map((f) => path.join(distDir, "articulos", f)),
  ];
  for (const htmlFile of allHtmlPaths) {
    const htmlContent = await readFile(htmlFile, "utf8");
    assert.doesNotMatch(
      htmlContent,
      /pueden cometer errores|no sustituyen el criterio/i,
      `Trust Gap disclaimer still present in ${htmlFile}`,
    );
  }

  const postsDir = path.join(process.cwd(), "content/posts");
  const postFiles = (await readdir(postsDir)).filter((f) => f.endsWith(".json"));
  assert.ok(postFiles.length >= 23);
  for (const pf of postFiles) {
    const post = JSON.parse(await readFile(path.join(postsDir, pf), "utf8"));
    const words = String(post.body || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    assert.ok(
      words >= 1200 && words <= 1800,
      `Post ${pf} word count must be in [1200, 1800], got ${words}`,
    );
    const h3Count = (String(post.body || "").match(/^###\s+/gm) || []).length;
    assert.ok(
      h3Count >= 3,
      `Post ${pf} must have >= 3 Bite-Snack-Meal H3 headings, got ${h3Count}`,
    );
    const canonicalSlug = `${post.date || ""}-${post.title || "articulo"}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const canonicalHtml = path.join(distDir, "articulos", `articulo-${canonicalSlug}.html`);
    const artHtml = await readFile(canonicalHtml, "utf8");
    assert.match(artHtml, /<table class="article-table">/, `Post ${pf} missing rendered table`);
  }
});

test("buffers keep a target of seven while prioritizing evidence, with AIWorker recipes and FAQPage JSON-LD", async () => {
  await buildSite();
  const equipoHtml = await readFile(path.join(process.cwd(), "dist/equipo.html"), "utf8");
  assert.match(equipoHtml, /id="recetas-aiworkers"/);
  assert.match(equipoHtml, /class="card recipe-card"/);
  assert.match(equipoHtml, /class="btn btn-sm btn-outline recipe-copy-btn"/);

  const sampleFaqArticle = renderArticle(
    {
      date: "2026-11-20",
      title: "Artículo de prueba con preguntas frecuentes",
      author: "AIJuris",
      body: "Intro.\n\n### Sección 1\n\nTexto.\n\n### Sección 2\n\nTexto.\n\n### Sección 3\n\n| A | B |\n| :--- | :--- |\n| 1 | 2 |",
      faq: [
        {
          q: "¿Cumple el RGPD?",
          a: "Sí, procesando en local sin datos personales en nubes abiertas.",
        },
        {
          q: "¿Requiere licencia de pago?",
          a: "No, puede aplicarse con plantillas y software abierto.",
        },
      ],
    },
    [{ id: "home", label: "Inicio", href: "index.html" }],
    "v1.4.2",
  );
  assert.match(sampleFaqArticle, /id="preguntas-frecuentes"/);
  assert.match(sampleFaqArticle, /"@type":"FAQPage"/);

  const editorialBuf = JSON.parse(
    await readFile(path.join(process.cwd(), "content/editorial-buffer.json"), "utf8"),
  );
  const activeEditorial = (editorialBuf.items || []).filter((i) => i && !i.used);
  assert.equal(editorialBuf.targetSize, 7);
  assert.ok(activeEditorial.length >= 7 || editorialBuf.quarantined?.length > 0,
    "A short editorial reserve must expose quarantined drafts rather than count them as approved");
  for (const item of activeEditorial) {
    const h3Count = (String(item.body || "").match(/^###\s+/gm) || []).length;
    assert.ok(h3Count >= 3, `Buffered article ${item.slug} has < 3 H3 headings (${h3Count})`);
    assert.match(
      String(item.body || ""),
      /\n\|[^\n]+\|\n\|[\s:|-]+\|/,
      `Buffered article ${item.slug} missing Markdown table`,
    );
  }

  const techBuf = JSON.parse(
    await readFile(path.join(process.cwd(), "content/tech-buffer.json"), "utf8"),
  );
  const activeTech = (techBuf.items || []).filter((i) => i && !i.used);
  assert.equal(techBuf.targetSize, 7);
  assert.ok(activeTech.length >= 7 || techBuf.quarantined?.length > 0,
    "A short technical reserve must expose its quarantined proposals");
});

test("v1.5.0 guarantees RSS 2.0 feed, diagnostic-to-recipes funnel, SPM diversity, Anti-Slop editorial queue and zero Vertex redirects", async () => {
  await buildSite();
  const policy = await loadSpmPolicy();

  const feedXml = await readFile(path.join(process.cwd(), "dist/feed.xml"), "utf8");
  assert.match(feedXml, /<rss version="2\.0"/);
  assert.match(feedXml, /href="https:\/\/aievolutio\.com\/feed\.xml" rel="self"/);
  assert.match(feedXml, /<language>es-es<\/language>/);
  const itemMatches = feedXml.match(/<item>/g) || [];
  assert.ok(
    itemMatches.length >= 10,
    `Expected >= 10 RSS items in dist/feed.xml, got ${itemMatches.length}`,
  );

  const diagHtml = await readFile(path.join(process.cwd(), "dist/diagnostico.html"), "utf8");
  assert.match(diagHtml, /id="maturity-recipe-link"/);
  assert.match(diagHtml, /equipo\.html#receta-aifactura-extraccion-lotes/);

  const equipoHtml = await readFile(path.join(process.cwd(), "dist/equipo.html"), "utf8");
  assert.match(equipoHtml, /data-recipe-id="receta-aifactura-extraccion-lotes"/);
  assert.match(equipoHtml, /data-worker="AIFactura"/);

  // Todos los artículos en cola editorial deben pasar Anti-Slop (cero clichés, cero redirecciones Vertex AI)
  const editorialBuf = JSON.parse(
    await readFile(path.join(process.cwd(), "content/editorial-buffer.json"), "utf8"),
  );
  const activeEditorial = (editorialBuf.items || []).filter((i) => i && !i.used);
  assert.equal(editorialBuf.targetSize, 7);
  for (const article of activeEditorial) {
    assert.equal(validateEditorialApproval(article).passed, true,
      "Only current novelty and jury approvals belong in the active reserve");
  }
  for (const item of activeEditorial) {
    const lint = lintArticleAntiSlop(item, policy);
    assert.equal(
      lint.passed,
      true,
      `Editorial buffer item ${item.slug} failed Anti-Slop: ${JSON.stringify(lint.issues)}`,
    );
  }

  // Todos los elementos activos en cola técnica deben respetar diversidad SPM (maxSameKind <= 2, maxSameAgent <= 3)
  const techBuf = JSON.parse(
    await readFile(path.join(process.cwd(), "content/tech-buffer.json"), "utf8"),
  );
  const activeTech = (techBuf.items || []).filter((i) => i && !i.used);
  assert.equal(techBuf.targetSize, 7);
  const verifiedTech = [];
  for (const item of activeTech) {
    const div = checkTechQueueDiversity(verifiedTech, item, policy);
    assert.equal(
      div.allowed,
      true,
      `Tech buffer item ${item.id} violated diversity: ${div.reason}`,
    );
    verifiedTech.push(item);
  }

  // 100 % de los artículos publicados deben superar Anti-Slop (cero clichés, FH >= 56, cero redirecciones Vertex AI)
  const postsDir = path.join(process.cwd(), "content/posts");
  const postFiles = (await readdir(postsDir)).filter((f) => f.endsWith(".json"));
  for (const pf of postFiles) {
    const post = JSON.parse(await readFile(path.join(postsDir, pf), "utf8"));
    const dirty = (post.sources || []).filter((s) => isBannedSourceUrl(s?.url, s?.title, policy));
    assert.equal(dirty.length, 0, `Published post ${pf} still contains banned/Vertex source URLs`);
    const lint = lintArticleAntiSlop(post, policy);
    assert.equal(
      lint.passed,
      true,
      `Published post ${pf} failed Anti-Slop: ${JSON.stringify(lint.issues)}`,
    );
  }
});

test("v1.6.0 guarantees live status dashboard, local AIWorkers suite, contact triage, social kit and sitemap coverage", async () => {
  await buildSite();
  const distDir = path.join(process.cwd(), "dist");

  const estadoHtml = await readFile(path.join(distDir, "estado.html"), "utf8");
  assert.match(estadoHtml, /id="kpis-estado"/);
  assert.match(estadoHtml, /id="equilibrio-spm"/);
  assert.match(estadoHtml, /id="colas-activas"/);
  assert.match(estadoHtml, /id="kit-difusion"/);
  assert.match(estadoHtml, /0 € \/ mes/);
  const { version } = JSON.parse(await readFile(path.join(process.cwd(), "package.json"), "utf8"));
  assert.ok(estadoHtml.includes(`v${version}`));

  const toolsHtml = await readFile(path.join(distDir, "herramientas.html"), "utf8");
  assert.match(toolsHtml, /id="aiworkers-tools-suite"/);
  assert.match(toolsHtml, /id="panel-airespuestas"/);
  assert.match(toolsHtml, /id="panel-aioferta"/);
  assert.match(toolsHtml, /id="panel-aifactura"/);
  assert.match(toolsHtml, /Guardarraíl AIJuris/);

  const contactHtml = await readFile(path.join(distDir, "contacto.html"), "utf8");
  assert.match(contactHtml, /id="contact-triage-form"/);
  assert.match(contactHtml, /id="contact-github-link"/);

  const socialKit = JSON.parse(
    await readFile(path.join(distDir, "content/social-kit.json"), "utf8"),
  );
  assert.ok(socialKit.latestPost && socialKit.latestPost.url.startsWith("https://aievolutio.com/"));
  assert.ok(socialKit.latestPost.linkedinPost.includes("0 €"));
  assert.ok(socialKit.latestPost.shortPost.length <= 280);
  assert.doesNotMatch(
    JSON.stringify(socialKit),
    /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u,
    "social-kit.json must contain zero structural emojis",
  );

  const sitemapXml = await readFile(path.join(distDir, "sitemap.xml"), "utf8");
  assert.match(sitemapXml, /https:\/\/aievolutio\.com\/herramientas\.html/);
  assert.match(sitemapXml, /https:\/\/aievolutio\.com\/estado\.html/);

  // Todas las páginas raíz indexables deben declarar <link rel="canonical"> explícito y existir 404.html (noindex)
  for (const [pageFile, expectedCanonical] of [
    ["index.html", "https://aievolutio.com/"],
    ["diagnostico.html", "https://aievolutio.com/diagnostico.html"],
    ["calculadora.html", "https://aievolutio.com/calculadora.html"],
    ["herramientas.html", "https://aievolutio.com/herramientas.html"],
    ["estado.html", "https://aievolutio.com/estado.html"],
    ["equipo.html", "https://aievolutio.com/equipo.html"],
    ["blog.html", "https://aievolutio.com/blog.html"],
    ["archivo.html", "https://aievolutio.com/archivo.html"],
    ["contacto.html", "https://aievolutio.com/contacto.html"],
  ]) {
    const pageHtml = await readFile(path.join(distDir, pageFile), "utf8");
    assert.ok(
      pageHtml.includes(`href="${expectedCanonical}"`) && pageHtml.includes('rel="canonical"'),
      `${pageFile} must declare canonical ${expectedCanonical}`,
    );
  }
  const notFoundHtml = await readFile(path.join(distDir, "404.html"), "utf8");
  assert.match(notFoundHtml, /noindex, follow/);
  assert.match(notFoundHtml, /href="\/blog\.html"/);

  // Clasificación editorial basada en autor/categoría/título (no en menciones pasajeras a RGPD en body)
  assert.equal(
    getPostCategoryMeta({
      author: "AIVisio",
      category: "Estrategia",
      title: "Educación y pensamiento crítico en casa",
      body: "Recuerda respetar el RGPD y los datos legales al probar herramientas.",
    }).filterKey,
    "estrategia",
  );
  assert.equal(
    getPostCategoryMeta({
      author: "AIDux",
      category: "Operaciones",
      title: "Desenterrando el oro de tus conversaciones: feedback de clientes",
      body: "No subas contratos ni datos privados por RGPD.",
    }).filterKey,
    "tecnologia",
  );
});
