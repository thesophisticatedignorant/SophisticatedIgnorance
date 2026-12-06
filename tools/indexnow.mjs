/* Tell IndexNow (Bing, Yandex, Seznam, Naver and the engines that read them: DuckDuckGo, Yahoo,
   Ecosia, Copilot, ChatGPT search) about every page in the live sitemap. Runs after a deploy
   (npm run deploy), so the other search engines hear about changes the same day Google does.
   usage: node tools/indexnow.mjs <host>   e.g. node tools/indexnow.mjs cireconglomerate.com */
const KEY = "01cf3a988305daf806cd6e55021a5caf"; // served at https://<host>/<KEY>.txt
const host = process.argv[2];
if (!host) { console.error("indexnow: pass the host, e.g. cireconglomerate.com"); process.exit(1); }
const xml = await (await fetch(`https://${host}/sitemap.xml`, { cache: "no-store" })).text();
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
if (!urlList.length) { console.error(`indexnow: no URLs in https://${host}/sitemap.xml`); process.exit(1); }
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host, key: KEY, keyLocation: `https://${host}/${KEY}.txt`, urlList }),
});
console.log(`indexnow: ${host}: ${urlList.length} URLs -> HTTP ${res.status}`);
if (res.status >= 300) process.exit(1);
