import tools from '../data/tools.json';
import categories from '../data/categories.json';

export { tools, categories };

export const priceLabels = {
  free: 'Free',
  freemium: 'Freemium',
  'open-source': 'Open source',
};

export const platformLabels = {
  web: 'Web',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  ios: 'iOS',
  android: 'Android',
  cli: 'CLI',
};

export const categoryBySlug = Object.fromEntries(
  categories.map((category) => [category.slug, category]),
);

export const toolBySlug = Object.fromEntries(tools.map((tool) => [tool.slug, tool]));

export function categoryTools(slug) {
  return tools.filter((tool) => tool.category === slug);
}

export function categoryCount(slug) {
  return categoryTools(slug).length;
}

export function allTags() {
  return [...new Set(tools.flatMap((tool) => tool.tags))].sort((a, b) => a.localeCompare(b));
}

export function allPlatforms() {
  return [...new Set(tools.flatMap((tool) => tool.platforms))];
}

export function allPricing() {
  return [...new Set(tools.map((tool) => tool.pricing))];
}

export function formatDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${months[month - 1]} ${year}`;
}

/** Slim shape handed to the client for fuzzy search - never the full entry. */
export function searchIndex(list = tools) {
  return list.map((tool) => ({
    slug: tool.slug,
    name: tool.name,
    description: tool.description,
    tags: tool.tags,
    category: tool.category,
    categoryName: categoryBySlug[tool.category]?.name ?? tool.category,
    pricing: tool.pricing,
    platforms: tool.platforms,
    offline: tool.offline,
  }));
}

export function tagList(list = tools) {
  return [...new Set(list.flatMap((tool) => tool.tags))].sort((a, b) => a.localeCompare(b));
}
