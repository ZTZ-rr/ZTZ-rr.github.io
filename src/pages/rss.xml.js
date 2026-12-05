import rss from '@astrojs/rss';
import { categoryBySlug, tools } from '../lib/directory';
import { site } from '../data/site';

export async function GET(context) {
  const sorted = [...tools].sort((a, b) => b.addedAt.localeCompare(a.addedAt));

  return rss({
    title: `${site.name} - new entries`,
    description: 'New free browser tools added to the Shelfmark index.',
    site: context.site,
    items: sorted.map((tool) => ({
      title: `${tool.name} - ${categoryBySlug[tool.category]?.name ?? tool.category}`,
      description: tool.description,
      link: `/tool/${tool.slug}`,
      pubDate: new Date(`${tool.addedAt}T12:00:00Z`),
    })),
    customData: '<language>en</language>',
  });
}
