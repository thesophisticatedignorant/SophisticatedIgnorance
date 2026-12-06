/*
  Gives /shop and each tier (/shop/foundations ...) its own HTML after `vite build`.

  The SPA serves one index.html for every route, so every tier page carried the homepage's
  canonical and Google filed them as "Alternate page with proper canonical tag" instead of
  indexing them. This writes dist/shop.html and dist/shop/<tier>.html (served at the clean
  addresses by "cleanUrls" in firebase.json), each a copy of the built index.html with its own
  title, description, canonical, card, JSON-LD and noscript copy. The app still boots from it.
  The shop rewrites the address to /shop/<product> while scrolling, so Google finds those too;
  each product gets a page of its own, and the sitemap is rebuilt to list them all.

  Tier copy comes from src/data/catalogue.jsx, so edit the catalogue, not the output.
*/
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ORIGIN = "https://sophisticatedignorance.co";
// Search copies end with the parent house and the subsidiary, for image search.
const SEARCH_SUFFIX = "-cire-conglomerate-sophisticated-ignorance";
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

// Width and height from the file header: webp (VP8, VP8L, VP8X), png, jpeg. Unreadable gives null.
function imageSize(file) {
  try {
    const b = readFileSync(file);
    if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
      const kind = b.toString("ascii", 12, 16);
      if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (kind === "VP8L") {
        const v = b.readUInt32LE(21);
        return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) };
      }
      if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      return null;
    }
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch {
    // fall through: width and height are optional
  }
  return null;
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const xmlEsc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function setTag(html, re, tag, what) {
  if (!re.test(html)) throw new Error(`seo_pages: ${what} not found in dist/index.html`);
  return html.replace(re, () => tag);
}

function writePage(template, { file, url, canonical = url, title, description, image, ld, body }) {
  let html = template;
  html = setTag(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`, "title");
  html = setTag(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(description)}" />`, "description");
  html = setTag(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${canonical}" />`, "canonical");
  html = setTag(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`, "og:url");
  html = setTag(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`, "og:title");
  html = setTag(html, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(title)}" />`, "twitter:title");
  for (const k of ["og:description", "twitter:description"]) {
    const attr = k.startsWith("og:") ? "property" : "name";
    html = setTag(html, new RegExp(`<meta ${attr}="${k}" content="[^"]*" />`), `<meta ${attr}="${k}" content="${esc(description)}" />`, k);
  }
  if (image) {
    for (const k of ["og:image", "twitter:image"]) {
      const attr = k.startsWith("og:") ? "property" : "name";
      html = setTag(html, new RegExp(`<meta ${attr}="${k}" content="[^"]*" />`), `<meta ${attr}="${k}" content="${esc(image)}" />`, k);
    }
    // The square card dimensions no longer describe a product photo.
    html = html.replace(/\s*<meta property="og:image:(?:width|height|type|alt)" content="[^"]*" \/>/g, "");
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
    "Shop Sophisticated Ignorance, a CIRE Conglomerate house: high-fashion menswear, and contemporary, unconventional design in six tiers from Pawn to King: Foundations, Fortifications, Relics, Dominion, Adornments and Crownworks.";
  writePage(template, {
    file: "dist/shop.html",
    url,
    title: "Shop | Six Tiers from Pawn to King | Sophisticated Ignorance | IGNRC",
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
      <p><strong>Sophisticated Ignorance</strong>: high-fashion menswear, and contemporary, unconventional design. ${HOUSE}</p>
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
    title: `${name}: ${titleCase(s.epithet)} | Sophisticated Ignorance | IGNRC`,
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
      <p>Sophisticated Ignorance: high-fashion menswear, and contemporary, unconventional design. ${HOUSE}</p>
      <p>All tiers: ${sections.map((t) => `<a href="${tierLink(t)}">${titleCase(t.title.toLowerCase())}</a>`).join(" · ")}</p>
      ${SOCIAL}`,
  });
}

// /shop/<product>
const productUrls = [];
const productImages = new Map();
const normalizeList = [];
let colourPages = 0;
for (const s of sections) {
  const tier = titleCase(s.title.toLowerCase());
  for (const p of s.products || []) {
    const url = `${ORIGIN}/shop/${p.id}`;
    productUrls.push(url);
    const specs = (p.specs || []).filter((x) => typeof x === "string");
    const photo = (p.images || []).find((x) => typeof x === "string");
    const image = photo && ORIGIN + encodeURI(photo);
    const photos = [...new Set((p.images || []).filter((x) => typeof x === "string"))];
    const colours = p.colors || [];
    const baseName = p.name.replace(/^The\s+/i, "");
    const strip = [p.name, baseName, ...[...colours].sort((a, b) => b.length - a.length)];
    const seen = new Map();
    const perColour = new Map();
    const pics = photos.map((path, n) => {
      if (!existsSync(`dist${path}`)) throw new Error(`seo_pages: ${path} (${p.id}) not found in dist/`);
      let view = path.split("/").pop().replace(/\.[^.]+$/, "");
      for (const w of strip) view = view.replace(new RegExp(reEsc(w), "gi"), " ");
      view = titleCase(view.replace(/[-_.\s]+/g, " ").trim().toLowerCase());
      // File-name shorthand reads as noise in an alt: "Ext 1" is the exterior, "Int" the interior.
      const WORDS = { ext: "Exterior", rev: "Reverse", int: "Interior", n: "n" };
      view = view.split(" ").map((w) => WORDS[w.toLowerCase()] || w).join(" ");
      const lower = path.toLowerCase();
      const colour = [...colours]
        .sort((a, b) => b.length - a.length)
        .find((c) => (p.colorwayImages ? lower.includes(`/${c.toLowerCase()}/`) : lower.includes(c.toLowerCase())));
      // Number unnamed views within their colour, so "in White, View 1" is White's first photo.
      const shot = (perColour.get(colour) || 0) + 1;
      perColour.set(colour, shot);
      if (!view || /^\d+$/.test(view)) view = `View ${shot}`;
      let alt = `${p.name}${colour ? ` in ${colour}` : ""}, ${view}: ${tier}, the ${PIECES[s.id]} tier of Sophisticated Ignorance | IGNRC, a CIRE Conglomerate house`;
      const k = (seen.get(alt) || 0) + 1;
      seen.set(alt, k);
      if (k > 1) alt += ` ${k}`;
      // The photo is a transparent cut-out; search engines get a uniform copy (black,
      // 1600x2000, same scale) made by tools/normalize_products.py. The shop keeps the original.
      const seo = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const base = `/search-images/${p.id}${colour ? `-${seo(colour)}` : ""}-${seo(view)}`;
      let dest = base;
      for (let d = 2; normalizeList.some((x) => x.dest === `${dest}${SEARCH_SUFFIX}.jpg`); d++) dest = `${base}-${d}`;
      // Colourways of one view share a crop and scale in their search copies (see normalize_products.py).
      normalizeList.push({ src: path, dest: `${dest}${SEARCH_SUFFIX}.jpg`, group: `${p.id}|${seo(view)}` });
      return { abs: ORIGIN + encodeURI(`${dest}${SEARCH_SUFFIX}.jpg`), alt, width: 1600, height: 2000 };
    });
    productImages.set(p.id, pics);
    const description = clip(
      `${p.name}${p.epithet ? `: ${p.epithet}` : "."} From ${tier}, the ${PIECES[s.id]} tier of Sophisticated Ignorance, a CIRE Conglomerate house.${specs.length ? ` ${specs.join(". ")}.` : ""}`
    );
    writePage(template, {
      file: `dist/shop/${p.id}.html`,
      url,
      title: `${p.name} | ${tier} | Sophisticated Ignorance | IGNRC`,
      description,
      image,
      ld: {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebPage",
            "@id": `${url}#webpage`,
            url,
            name: `${p.name} | ${tier} | Sophisticated Ignorance`,
            description,
            isPartOf: { "@id": `${ORIGIN}/#website` },
            breadcrumb: { "@id": `${url}#breadcrumb` },
            mainEntity: {
              "@type": "CreativeWork",
              name: `${p.name}, ${tier} tier of Sophisticated Ignorance`,
              ...(p.epithet && { description: p.epithet }),
              ...(pics.length && {
                image: pics.map((x, n) => ({
                  "@type": "ImageObject",
                  contentUrl: x.abs,
                  url,
                  name: x.alt,
                  caption: `${x.alt}. © 2026 CIRE Conglomerate.`,
                  ...(x.width && x.height && { width: x.width, height: x.height }),
                  ...(n === 0 && { representativeOfPage: true }),
                  creator: { "@id": `${ORIGIN}/#org` },
                  creditText: "Sophisticated Ignorance",
                  copyrightNotice: "© 2026 CIRE Conglomerate",
                  copyrightHolder: { "@id": "https://cireconglomerate.com/#org" },
                  copyrightYear: 2026,
                  license: "https://cireconglomerate.com/licensing",
                  acquireLicensePage: "https://cireconglomerate.com/licensing",
                })),
              }),
              creator: { "@id": `${ORIGIN}/#org` },
              isPartOf: { "@id": `${tierLink(s)}#webpage` },
            },
          },
          {
            "@type": "BreadcrumbList",
            "@id": `${url}#breadcrumb`,
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Sophisticated Ignorance", item: `${ORIGIN}/` },
              { "@type": "ListItem", position: 2, name: "Shop", item: `${ORIGIN}/shop` },
              { "@type": "ListItem", position: 3, name: tier, item: tierLink(s) },
              { "@type": "ListItem", position: 4, name: p.name, item: url },
            ],
          },
        ],
      },
      body: `<h1>${esc(p.name)}</h1>
      ${p.epithet ? `<p><em>${esc(p.epithet)}</em></p>` : ""}
${pics.map((x) => `      <img src="${esc(x.abs)}" alt="${esc(x.alt)}"${x.width && x.height ? ` width="${x.width}" height="${x.height}"` : ""} loading="lazy">\n`).join("")}      <p>From <a href="${tierLink(s)}">${tier}</a>, the ${PIECES[s.id]} tier of <a href="${ORIGIN}/">Sophisticated Ignorance</a>.</p>
${specs.length ? `      <ul>\n${specs.map((x) => `        <li>${esc(x)}</li>`).join("\n")}\n      </ul>` : ""}
      <p>Sophisticated Ignorance: high-fashion menswear, and contemporary, unconventional design. ${HOUSE}</p>
      ${SOCIAL}`,
    });

    // /shop/<product>/<colour>: the shop puts the chosen colour in the address, so a shared link
    // previews with that colour's photo. Same product, so each points search engines at the product
    // page (canonical) and stays out of the sitemap. Must match colourSlug in src/utils/colourLinks.js.
    if ((p.colors || []).length > 1) {
      mkdirSync(`dist/shop/${p.id}`, { recursive: true });
      for (const c of p.colors) {
        const slug = c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const colourPhoto = p.colorwayImages
          ? (p.images || []).find((x) => typeof x === "string" && x.toLowerCase().includes(`/${c.toLowerCase()}/`))
          : (p.images || []).find((x) => typeof x === "string" && x.toLowerCase().includes(c.toLowerCase()));
        const colourUrl = `${url}/${slug}`;
        const colourTitle = `${p.name} in ${c} | ${tier} | Sophisticated Ignorance | IGNRC`;
        writePage(template, {
          file: `dist/shop/${p.id}/${slug}.html`,
          url: colourUrl,
          canonical: url,
          title: colourTitle,
          description: clip(`${p.name} in ${c}${p.epithet ? `: ${p.epithet}` : "."} From ${tier}, the ${PIECES[s.id]} tier of Sophisticated Ignorance, a CIRE Conglomerate house.`),
          // a colour not photographed yet keeps the site card rather than another colour's photo
          image: colourPhoto ? ORIGIN + encodeURI(colourPhoto) : p.colorwayImages ? undefined : image,
          ld: { "@context": "https://schema.org", "@type": "WebPage", url: colourUrl, name: colourTitle, isPartOf: { "@id": `${url}#webpage` } },
          body: `<h1>${esc(p.name)} in ${esc(c)}</h1>
      <p><a href="${url}">${esc(p.name)}</a>, from <a href="${tierLink(s)}">${tier}</a>, the ${PIECES[s.id]} tier of <a href="${ORIGIN}/">Sophisticated Ignorance</a>.</p>`,
        });
        colourPages++;
      }
    }
  }
}

// /shop/house-of-crowns is a section of /shop, not a page of its own; say so.
writePage(template, {
  file: "dist/shop/house-of-crowns.html",
  url: `${ORIGIN}/shop/house-of-crowns`,
  canonical: `${ORIGIN}/shop`,
  title: "House of Crowns | Sophisticated Ignorance | IGNRC",
  description: "Shop Sophisticated Ignorance, a CIRE Conglomerate house: high-fashion menswear, and contemporary, unconventional design in six tiers from Pawn to King.",
  ld: { "@context": "https://schema.org", "@type": "WebPage", url: `${ORIGIN}/shop/house-of-crowns`, isPartOf: { "@id": `${ORIGIN}/#website` } },
  body: `<p><a href="${ORIGIN}/shop">Shop Sophisticated Ignorance</a></p>`,
});

// Sitemap: entries already in public/sitemap.xml keep their lastmod; new ones are dated today.
// Product URLs are dated today too, since their photo lists are new.
{
  const known = new Map([...readFileSync("public/sitemap.xml", "utf8").matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1], m[2]]));
  const today = new Date().toISOString().slice(0, 10);
  const urls = [`${ORIGIN}/`, `${ORIGIN}/shop`, ...sections.map(tierLink), ...productUrls];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls
  .map((u) => {
    const pics = productImages.get(u.slice(`${ORIGIN}/shop/`.length)) || [];
    const isProduct = productUrls.includes(u);
    const imgs = isProduct ? pics.map((x) => `\n    <image:image><image:loc>${xmlEsc(x.abs)}</image:loc></image:image>`).join("") : "";
    return `  <url>\n    <loc>${u}</loc>\n    <lastmod>${(!isProduct && known.get(u)) || today}</lastmod>${imgs}\n  </url>`;
  })
  .join("\n")}
</urlset>
`;
  writeFileSync("dist/sitemap.xml", xml);
  writeFileSync("dist/.normalize.json", JSON.stringify(normalizeList, null, 2) + "\n");
}

console.log(`seo_pages: wrote /shop, ${sections.length} tier pages, ${productUrls.length} product pages, ${colourPages} colour pages and sitemap.xml`);
