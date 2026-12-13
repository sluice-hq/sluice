#!/usr/bin/env node
// Measures the compressed JavaScript and CSS each prerendered page loads, after `next build`.
//
// For every `.next/server/app/**/*.html` file it collects the `/_next/static/**.js` files named by
// <script src> tags and the stylesheets named by <link rel="stylesheet">, sums their gzip sizes, prints a
// table and writes `.next/js-budget.json`.
//
// Budgets come from an optional `js-budget.config.json` next to package.json:
//   { "public": 90, "console": 160,               // KB of gzipped JS per page
//     "routes": { "public": ["/", ...], "console": ["/app", ...] },
//     "overrides": { "/pipelines": 200 } }        // optional per-route KB
// JS KB counts every <script src>, including Next's `noModule` polyfill chunk; Modern leaves that chunk out, which is what
// a current browser downloads. The budget is checked against JS KB.
// This script is REPORT-ONLY: it always exits 0 unless JS_BUDGET_ENFORCE=1 is set, in which case it exits 1
// when any measured page is over its budget.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nextDir = join(root, '.next');
const appDir = join(nextDir, 'server', 'app');
const configPath = join(root, 'js-budget.config.json');
const enforce = process.env.JS_BUDGET_ENFORCE === '1';
const KB = 1024;

if (!existsSync(appDir)) {
  console.error(`No prerendered pages found at ${relative(root, appDir)}. Run "npm run build" first.`);
  process.exit(enforce ? 1 : 0);
}

const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
const routeGroups = config.routes ?? {};
const groupOf = (route) => {
  for (const [group, routes] of Object.entries(routeGroups)) if (routes.includes(route)) return group;
  return 'other';
};
const budgetOf = (route, group) => config.overrides?.[route] ?? (typeof config[group] === 'number' ? config[group] : null);

function* htmlFiles(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) yield* htmlFiles(path);
    else if (entry.endsWith('.html')) yield path;
  }
}

function routeOf(file) {
  const path = '/' + relative(appDir, file).split(sep).join('/').replace(/\.html$/, '');
  return path === '/index' ? '/' : path.replace(/\/index$/, '');
}

const attribute = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'))?.[1];
const sizeCache = new Map();

function gzipKb(assetUrl) {
  const clean = assetUrl.split(/[?#]/)[0];
  if (!clean.startsWith('/_next/static/')) return null;
  if (!sizeCache.has(clean)) {
    const file = join(nextDir, clean.slice('/_next/'.length));
    sizeCache.set(clean, existsSync(file) ? gzipSync(readFileSync(file), { level: 9 }).length : null);
  }
  return sizeCache.get(clean);
}

function measure(file) {
  const html = readFileSync(file, 'utf8');
  const js = new Set();
  const legacy = new Set();
  const css = new Set();
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    const src = attribute(tag, 'src');
    if (src && /\.js(\?|#|$)/.test(src)) {
      js.add(src.split(/[?#]/)[0]);
      // Next's polyfill chunk is `noModule`: only browsers without ES modules download it, and none of the supported ones do.
      if (/\snomodule\b/i.test(tag)) legacy.add(src.split(/[?#]/)[0]);
    }
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const href = attribute(tag, 'href');
    if (href && /\bstylesheet\b/i.test(attribute(tag, 'rel') ?? '')) css.add(href.split(/[?#]/)[0]);
  }
  const total = (files) => [...files].reduce((sum, url) => sum + (gzipKb(url) ?? 0), 0);
  const missing = [...js, ...css].filter((url) => url.startsWith('/_next/static/') && gzipKb(url) === null);
  return { jsBytes: total(js), legacyBytes: total(legacy), cssBytes: total(css), jsFiles: js.size, cssFiles: css.size, missing };
}

const pages = [...htmlFiles(appDir)].map((file) => {
  const route = routeOf(file);
  const group = groupOf(route);
  const budgetKb = budgetOf(route, group);
  const sizes = measure(file);
  const jsKb = sizes.jsBytes / KB;
  return {
    route, group, budgetKb,
    jsGzipBytes: sizes.jsBytes, jsGzipKb: Number(jsKb.toFixed(1)),
    legacyGzipKb: Number((sizes.legacyBytes / KB).toFixed(1)), modernGzipKb: Number(((sizes.jsBytes - sizes.legacyBytes) / KB).toFixed(1)),
    cssGzipBytes: sizes.cssBytes, cssGzipKb: Number((sizes.cssBytes / KB).toFixed(1)),
    jsFiles: sizes.jsFiles, cssFiles: sizes.cssFiles,
    overBudget: budgetKb !== null && jsKb > budgetKb,
    missingFiles: sizes.missing,
  };
}).sort((a, b) => a.group.localeCompare(b.group) || a.route.localeCompare(b.route));

const pad = (value, width, right = false) => (right ? String(value).padStart(width) : String(value).padEnd(width));
const widths = { route: Math.max(5, ...pages.map((page) => page.route.length)), group: 7 };
console.log(`\nCompressed (gzip) JavaScript and CSS per prerendered page${enforce ? ' [ENFORCING]' : ' [report only]'}\n`);
console.log([pad('Route', widths.route), pad('Group', widths.group), pad('JS KB', 8, true), pad('Modern', 8, true), pad('CSS KB', 8, true), pad('JS files', 9, true), pad('Budget', 8, true), '  Status'].join('  '));
for (const page of pages) {
  console.log([
    pad(page.route, widths.route), pad(page.group, widths.group), pad(page.jsGzipKb.toFixed(1), 8, true),
    pad(page.modernGzipKb.toFixed(1), 8, true), pad(page.cssGzipKb.toFixed(1), 8, true), pad(page.jsFiles, 9, true),
    pad(page.budgetKb === null ? '-' : page.budgetKb, 8, true), `  ${page.overBudget ? 'OVER BUDGET' : page.budgetKb === null ? '' : 'ok'}`,
  ].join('  '));
}

const missing = pages.filter((page) => page.missingFiles.length);
if (missing.length) console.log(`\nWarning: ${missing.length} page(s) reference static files that were not found on disk: ${missing.map((p) => p.route).join(', ')}`);

const over = pages.filter((page) => page.overBudget);
const summary = Object.keys({ ...routeGroups, other: 1 }).map((group) => {
  const members = pages.filter((page) => page.group === group);
  if (!members.length) return null;
  const values = members.map((page) => page.jsGzipKb);
  return { group, pages: members.length, minJsGzipKb: Math.min(...values), maxJsGzipKb: Math.max(...values) };
}).filter(Boolean);
console.log('');
for (const item of summary) console.log(`${item.group}: ${item.pages} page(s), ${item.minJsGzipKb.toFixed(1)}-${item.maxJsGzipKb.toFixed(1)} KB gzip JS`);
console.log(over.length
  ? `\n${over.length} page(s) over budget${enforce ? '' : ' (not enforced; set JS_BUDGET_ENFORCE=1 to fail the build)'}.`
  : '\nNo page is over a configured budget.');
console.log('Dynamic routes that are not prerendered (for example /jobs/[id] and /assets/[id]) have no HTML and are not measured.');

const output = join(nextDir, 'js-budget.json');
writeFileSync(output, JSON.stringify({
  generatedAt: new Date().toISOString(), enforce, compression: 'gzip level 9', unit: 'KB = 1024 bytes',
  budgets: { public: config.public ?? null, console: config.console ?? null, overrides: config.overrides ?? {} },
  summary, pages,
}, null, 2) + '\n');
console.log(`Wrote ${relative(root, output)}`);

process.exit(enforce && over.length ? 1 : 0);
