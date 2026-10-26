/*
  Gives /shop and each tier (/shop/foundations ...) its own HTML after `vite build`.

  The SPA serves one index.html for every route, so every tier page carried the homepage's
  canonical and Google filed them as "Alternate page with proper canonical tag" instead of
  indexing them. This writes dist/shop.html and dist/shop/<tier>.html (served at the clean
  addresses by "cleanUrls" in firebase.json), each a copy of the built index.html with its own
  title, description, canonical, card, JSON-LD and noscript copy. The app still boots from it.

  Tier copy comes from src/data/catalogue.jsx, so edit the catalogue, not the output.
*/
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ORIGIN = "https://sophisticatedignorance.co";
const CACHE = "node_modules/.cache/seo-pages";

const PIECES = {
  foundations: "Pawn",
  fortifications: "Rook",
  relics: "Bishop",
  dominion: "Knight",
  adornments: "Queen",
  crownworks: "King",
};

async function loadSections() {
  mkdirSync(CACHE, { recursive: true });
  const out = `${CACHE}/catalogue.mjs`;
  await build({
    entryPoints: ["src/data/catalogue.jsx"],
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    external: ["react", "react/*"],
    logLevel: "error",
  });
  const { sections } = await import(pathToFileURL(out).href);
  rmSync(CACHE, { recursive: true, force: true });
  return sections;
}

// Tier bodies are strings or small JSX fragments; reduce either to plain text. Words the shop
// hides behind .redacted-text stay hidden: any sentence containing one is dropped whole.
const REDACTED = "\u0000";
function text(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  if (String(node.props?.className || "").includes("redacted-text")) return REDACTED;
  return text(node.props?.children);
}
const unredacted = (s) => s.split(/(?<=\.)\s+/).filter((x) => !x.includes(REDACTED)).join(" ");

const sentence = (s) => s.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (_, p, c) => p + c.toUpperCase());
const titleCase = (s) => s.replace(/\b[a-z]+/g, (w, i) => (i && /^(of|the|and|in|a)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s, n = 300) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n - 1)) + "…");
const ldJson = (o) => JSON.stringify(o, null, 2).replace(/</g, "\\u003c");

function setTag(html, re, tag, what) {
  if (!re.test(html)) throw new Error(`seo_pages: ${what} not found in dist/index.html`);
  return html.replace(re, () => tag);
}

function writePage(template, { file, url, title, description, ld, body }) {
  let html = template;
  html = setTag(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`, "title");
  html = setTag(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(description)}" />`, "description");
  html = setTag(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`, "canonical");
  html = setTag(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`, "og:url");
  html = setTag(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`, "og:title");
  html = setTag(html, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(title)}" />`, "twitter:title");
  for (const k of ["og:description", "twitter:description"]) {
    const attr = k.startsWith("og:") ? "property" : "name";
    html = setTag(html, new RegExp(`<meta ${attr}="${k}" content="[^"]*" />`), `<meta ${attr}="${k}" content="${esc(description)}" />`, k);
  }
  html = setTag(html, /<\/head>/, `  <script type="application/ld+json">\n${ldJson(ld)}\n    </script>\n  </head>`, "</head>");
  html = setTag(html, /<noscript>[\s\S]*?<\/noscript>/, `<noscript>\n      ${body}\n    </noscript>`, "noscript");
  writeFileSync(file, html);
}

const HOUSE = `A <a href="https://cireconglomerate.com/">CIRE Conglomerate</a> house, alongside <a href="https://sophisticatedbrilliance.com/">Sophisticated Brilliance</a> (fine jewelry) and CIRE Concierge (automotive and maritime services).`;
const SOCIAL = `<p>Instagram: <a href="https://www.instagram.com/sophisticatedignorance.co">@sophisticatedignorance.co</a> · <a href="https://www.instagram.com/cireconglomerate">@cireconglomerate</a></p>`;

const sections = await loadSections();
const template = readFileSync("dist/index.html", "utf8");
mkdirSync("dist/shop", { recursive: true });

const tierLink = (s) => `${ORIGIN}/shop/${s.id}`;
const tierName = (s) => `${titleCase(s.title.toLowerCase())} (${PIECES[s.id]})`;

// /shop
{
  const url = `${ORIGIN}/shop`;
  const description =
    "Shop Sophisticated Ignorance, a CIRE Conglomerate house: elevated essentials, and contemporary, unconventional design in six tiers from Pawn to King: Foundations, Fortifications, Relics, Dominion, Adornments and Crownworks.";
  writePage(template, {
    file: "dist/shop.html",
    url,
    title: "Shop | Sophisticated Ignorance | Six Tiers from Pawn to King",
    description,
    ld: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      "@id": `${url}#webpage`,
      url,
      name: "Shop Sophisticated Ignorance",
      description,
      isPartOf: { "@id": `${ORIGIN}/#website` },
      about: { "@id": `${ORIGIN}/#org` },
      mainEntity: {
        "@type": "ItemList",
        itemListElement: sections.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: tierName(s), url: tierLink(s) })),
      },
    },
    body: `<h1>Shop Sophisticated Ignorance</h1>
      <p><strong>Sophisticated Ignorance</strong>: elevated essentials, and contemporary, unconventional design. ${HOUSE}</p>
      <ul>
${sections.map((s) => `        <li><a href="${tierLink(s)}">${s.num} ${tierName(s)}: ${titleCase(s.epithet)}</a></li>`).join("\n")}
      </ul>
      ${SOCIAL}`,
  });
}

// /shop/<tier>
for (const s of sections) {
  const url = tierLink(s);
  const name = titleCase(s.title.toLowerCase());
  const about = sentence(unredacted(text(s.body))).trim().replace(new RegExp(`\\b${s.id}\\b`, "g"), name);
  const pieces = s.products || [];
  const description = clip(`${name}, the ${PIECES[s.id]} tier of Sophisticated Ignorance (a CIRE Conglomerate house): ${titleCase(s.epithet)}. ${about}`);
  const items = pieces.map((p) => `        <li><strong>${esc(p.name)}</strong>${p.epithet ? `: ${esc(p.epithet)}` : ""}${p.specs?.length ? ` ${esc(p.specs.filter((x) => typeof x === "string").join(". "))}.` : ""}</li>`);
  writePage(template, {
    file: `dist/shop/${s.id}.html`,
    url,
    title: `${name}: ${titleCase(s.epithet)} | ${PIECES[s.id]} Tier | Sophisticated Ignorance`,
    description,
    ld: {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "CollectionPage",
          "@id": `${url}#webpage`,
          url,
          name: `${name}: ${titleCase(s.epithet)}`,
          description,
          isPartOf: { "@id": `${ORIGIN}/#website` },
          about: { "@id": `${ORIGIN}/#org` },
          breadcrumb: { "@id": `${url}#breadcrumb` },
          ...(pieces.length && {
            mainEntity: {
              "@type": "ItemList",
              itemListElement: pieces.map((p, i) => ({
                "@type": "ListItem",
                position: i + 1,
                item: {
                  "@type": "CreativeWork",
                  name: `${p.name}, ${name} tier of Sophisticated Ignorance`,
                  ...(p.epithet && { description: p.epithet }),
                  creator: { "@id": `${ORIGIN}/#org` },
                },
              })),
            },
          }),
        },
        {
          "@type": "BreadcrumbList",
          "@id": `${url}#breadcrumb`,
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Sophisticated Ignorance", item: `${ORIGIN}/` },
            { "@type": "ListItem", position: 2, name: "Shop", item: `${ORIGIN}/shop` },
            { "@type": "ListItem", position: 3, name, item: url },
          ],
        },
      ],
    },
    body: `<h1>${name}: ${esc(titleCase(s.epithet))}</h1>
      <p>The ${PIECES[s.id]} tier of <a href="${ORIGIN}/">Sophisticated Ignorance</a>. ${esc(about)}</p>
${items.length ? `      <ul>\n${items.join("\n")}\n      </ul>` : `      <p>Coming soon.</p>`}
      <p>Sophisticated Ignorance: elevated essentials, and contemporary, unconventional design. ${HOUSE}</p>
      <p>All tiers: ${sections.map((t) => `<a href="${tierLink(t)}">${titleCase(t.title.toLowerCase())}</a>`).join(" · ")}</p>
      ${SOCIAL}`,
  });
}

console.log(`seo_pages: wrote /shop and ${sections.length} tier pages`);
