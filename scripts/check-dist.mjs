#!/usr/bin/env node
// Build-output check. Run after `npm run build`:  node scripts/check-dist.mjs [distDir]
// Standard library only. Exits 1 and lists every problem found.
//
// 1. Every page in src/pages is built.
// 2. Every internal href/src/srcset in built HTML resolves to a file or a page.
// 3. Every #anchor (same page or cross page) points at an id/name that exists.
// 4. Every page has a non-empty <title> and meta description.
// 5. The privacy page still has every <h2> section declared in its source and
//    a mailto link; the contact page has a mailto link on the site's domain.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(process.argv[2] ?? join(root, 'dist', 'client'));
const problems = new Set();

function walk(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

if (!existsSync(distDir)) {
  console.error(`check-dist: ${distDir} not found; run npm run build first`);
  process.exit(1);
}

// ---- site origin, from astro.config ------------------------------------------
const config = readFileSync(join(root, 'astro.config.mjs'), 'utf8');
const siteMatch = config.match(/\bsite\s*:\s*['"]([^'"]+)['"]/);
if (!siteMatch) {
  console.error('check-dist: no `site` found in astro.config.mjs');
  process.exit(1);
}
const origin = new URL(siteMatch[1]).origin;
const host = new URL(origin).hostname;

// ---- expected routes -----------------------------------------------------------
const pagesDir = join(root, 'src', 'pages');
const htmlRoutes = new Set();

for (const file of walk(pagesDir)) {
  const rel = relative(pagesDir, file).split('\\').join('/');
  const ext = extname(rel);
  if (ext !== ".astro" || rel.split("/").some((s) => s.startsWith("_"))) continue;
  if (rel.includes('[')) {
    problems.add(`dynamic route ${rel}: check-dist cannot derive its pages; extend the checker`);
    continue;
  }
  let route = '/' + rel.slice(0, -ext.length).replace(/(^|\/)index$/, '$1');
  if (route.length > 1 && route.endsWith('/')) route = route.slice(0, -1);
  htmlRoutes.add(route);
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function findFile(pathname) {
  const p = safeDecode(pathname).replace(/^\//, '');
  const candidates = [join(distDir, p, 'index.html'), join(distDir, p)];
  if (!pathname.endsWith('/')) candidates.push(join(distDir, p + '.html'));
  return candidates.find((c) => existsSync(c) && statSync(c).isFile());
}

for (const route of [...htmlRoutes].sort()) {
  if (!findFile(route)) problems.add(`missing page: ${route} (expected from src/pages)`);
}

// ---- link and anchor checks ----------------------------------------------------
const pages = walk(distDir).filter((f) => f.endsWith('.html'));
const idCache = new Map();

function pageUrl(file) {
  return '/' + relative(distDir, file).split('\\').join('/').replace(/index\.html$/, '');
}

function stripNoise(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
}

function idsOf(file) {
  if (!idCache.has(file)) {
    const html = stripNoise(readFileSync(file, 'utf8'));
    const ids = new Set();
    for (const m of html.matchAll(/\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      ids.add(m[1] ?? m[2] ?? m[3]);
    }
    idCache.set(file, ids);
  }
  return idCache.get(file);
}

function refsOf(html) {
  const refs = [];
  for (const m of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const attrs = m[2];
    for (const a of attrs.matchAll(/\s(href|src|srcset|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const val = a[2] ?? a[3];
      if (a[1].toLowerCase() === 'srcset') {
        for (const part of val.split(',')) refs.push(part.trim().split(/\s+/)[0]);
      } else if (!(m[1].toLowerCase() === 'link' && /rel\s*=\s*["']?(canonical|alternate)/i.test(attrs))) {
        refs.push(val);
      }
    }
  }
  return refs.filter(Boolean);
}

for (const page of pages) {
  const here = pageUrl(page);
  const html = stripNoise(readFileSync(page, 'utf8'));
  for (const raw of refsOf(html)) {
    const ref = raw.replace(/&amp;/g, '&').trim();
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) {
      // Absolute URL: only same-site ones are checked.
      if (!new RegExp(`^(?:https?:)?//${host.replace(/\./g, '\\.')}(?=[/?#]|$)`, 'i').test(ref)) continue;
    }
    let url;
    try {
      url = new URL(ref, origin + here);
    } catch {
      problems.add(`${here}: unparseable reference "${raw}"`);
      continue;
    }
    const hash = safeDecode(url.hash.slice(1));
    const file = findFile(url.pathname);
    if (!file) {
      problems.add(`${here}: broken link "${raw}" -> ${url.pathname} not found`);
      continue;
    }
    if (hash && hash !== 'top' && file.endsWith('.html') && !idsOf(file).has(hash)) {
      problems.add(`${here}: broken anchor "${raw}" -> no #${hash} in ${pageUrl(file)}`);
    }
  }
}

// ---- title and description on every page ---------------------------------------
for (const page of pages) {
  const here = pageUrl(page);
  const html = stripNoise(readFileSync(page, 'utf8'));
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim();
  if (!title) problems.add(`${here}: missing or empty <title>`);
  const desc = [...html.matchAll(/<meta\b([^>]*)>/gi)]
    .map((m) => m[1])
    .find((a) => /name\s*=\s*["']description["']/i.test(a));
  const content = desc?.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  if (!(content?.[1] ?? content?.[2] ?? '').trim()) {
    problems.add(`${here}: missing or empty meta description`);
  }
}

// ---- privacy and contact content -----------------------------------------------
function pageHtml(route) {
  const f = findFile(route);
  return f ? stripNoise(readFileSync(f, 'utf8')) : null;
}

const decode = (s) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").trim();

// Sections come from the privacy page's own source, so removing one from the
// source on purpose passes, but a build that drops a section fails.
const privacySrc = readFileSync(join(pagesDir, 'privacy.astro'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const sections = [...privacySrc.matchAll(/<h2[^>]*>([^<{]+)<\/h2>/g)].map((m) => decode(m[1]));
const privacy = pageHtml('/privacy');
if (sections.length === 0) {
  problems.add('privacy: no <h2> sections found in src/pages/privacy.astro');
} else if (privacy) {
  const built = new Set([...privacy.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => decode(m[1])));
  for (const s of sections) if (!built.has(s)) problems.add(`privacy: section "${s}" missing from build`);
  if (!/href="mailto:[^"]+@[^"]+"/i.test(privacy)) problems.add('privacy: no mailto contact link');
}

const contact = pageHtml('/contact');
if (contact) {
  const re = new RegExp(`href="mailto:[^"@]+@${host.replace(/\./g, '\\.')}["?]`, 'i');
  if (!re.test(contact)) problems.add(`contact: no mailto link on @${host}`);
}

if (problems.size) {
  console.error(`check-dist: ${problems.size} problem(s) in ${distDir}`);
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`check-dist: ok (${pages.length} pages, ${htmlRoutes.size} expected routes, ${sections.length} privacy sections)`);
