/**
 * Validates src/data/tools.json and categories.json before every build.
 * Run with: npm run validate
 */
import { readFile } from 'node:fs/promises';

const tools = JSON.parse(await readFile(new URL('../src/data/tools.json', import.meta.url), 'utf8'));
const categories = JSON.parse(
  await readFile(new URL('../src/data/categories.json', import.meta.url), 'utf8'),
);

const errors = [];
const warnings = [];
const categorySlugs = new Set(categories.map((category) => category.slug));
const knownPlatforms = new Set(['web', 'windows', 'macos', 'linux', 'ios', 'android', 'cli']);
const knownPricing = new Set(['free', 'freemium', 'open-source']);
const slugs = new Set();

function fail(message) {
  errors.push(message);
}

if (!Array.isArray(tools)) fail('tools.json must contain an array');
if (tools.length < 12 || tools.length > 20) fail(`seed must have 12-20 tools, found ${tools.length}`);

for (const [index, tool] of tools.entries()) {
  const where = `tools[${index}] (${tool.slug ?? 'no slug'})`;

  for (const field of ['name', 'slug', 'description', 'url', 'category', 'pricing', 'verifiedAt', 'addedAt']) {
    if (typeof tool[field] !== 'string' || tool[field].trim() === '') {
      fail(`${where}: "${field}" is required`);
    }
  }
  if (!Array.isArray(tool.tags) || tool.tags.length === 0) fail(`${where}: at least one tag is required`);
  if (!Array.isArray(tool.platforms) || tool.platforms.length === 0) {
    fail(`${where}: at least one platform is required`);
  }
  if (!Array.isArray(tool.alternatives)) fail(`${where}: "alternatives" must be an array`);
  if (typeof tool.offline !== 'boolean') fail(`${where}: "offline" must be a boolean`);

  if (typeof tool.slug === 'string') {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tool.slug)) fail(`${where}: slug must be lowercase kebab-case`);
    if (slugs.has(tool.slug)) fail(`${where}: duplicate slug`);
    slugs.add(tool.slug);
  }

  if (typeof tool.description === 'string') {
    if (tool.description.length > 160) fail(`${where}: description is ${tool.description.length} chars (max 160)`);
    if (tool.description.length < 20) fail(`${where}: description is too short to be useful`);
  }

  if (typeof tool.url === 'string') {
    try {
      const url = new URL(tool.url);
      if (url.protocol !== 'https:') fail(`${where}: url must use https`);
    } catch {
      fail(`${where}: url is not a valid URL`);
    }
  }

  if (tool.category && !categorySlugs.has(tool.category)) fail(`${where}: unknown category "${tool.category}"`);
  if (tool.pricing && !knownPricing.has(tool.pricing)) fail(`${where}: unknown pricing "${tool.pricing}"`);

  for (const platform of tool.platforms ?? []) {
    if (!knownPlatforms.has(platform)) fail(`${where}: unknown platform "${platform}"`);
  }
  for (const tag of tool.tags ?? []) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tag)) fail(`${where}: tag "${tag}" must be lowercase kebab-case`);
  }
  for (const field of ['verifiedAt', 'addedAt']) {
    if (typeof tool[field] === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(tool[field])) {
      fail(`${where}: ${field} must be YYYY-MM-DD`);
    }
  }
  if (tool.alternatives?.includes(tool.slug)) fail(`${where}: cannot be its own alternative`);
  if (new Set(tool.alternatives).size !== tool.alternatives?.length) {
    fail(`${where}: duplicate alternatives`);
  }
}

const categoryCounts = new Map(categories.map((category) => [category.slug, 0]));
for (const tool of tools) {
  if (categoryCounts.has(tool.category)) categoryCounts.set(tool.category, categoryCounts.get(tool.category) + 1);
}
for (const [slug, count] of categoryCounts) {
  if (count === 0) warnings.push(`category "${slug}" has no entries`);
}

// Alternatives written as a slug of another entry are cross-checked; free-text
// alternatives (e.g. "GIMP") are allowed and are rendered unlinked.
for (const tool of tools) {
  for (const alternative of tool.alternatives ?? []) {
    if (slugs.has(alternative) && alternative === tool.slug) {
      fail(`${tool.slug}: cannot be its own alternative`);
    }
  }
}

if (warnings.length) {
  console.warn(warnings.map((warning) => `warn  ${warning}`).join('\n'));
}
if (errors.length) {
  console.error(errors.map((error) => `error ${error}`).join('\n'));
  process.exit(1);
}

const counts = [...categoryCounts.entries()]
  .map(([slug, count]) => `${slug} ${count}`)
  .join(' | ');
console.log(`ok  ${tools.length} tools validated across ${categories.length} categories`);
console.log(`    ${counts}`);
