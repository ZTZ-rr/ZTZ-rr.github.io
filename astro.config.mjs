import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Custom domain comes from the CNAME file already in the repository.
export default defineConfig({
  site: 'https://www3.sozaaaa.xo.je',
  integrations: [
    sitemap({
      filter: (page) =>
        !page.endsWith('/rss.xml') &&
        !page.endsWith('/404') &&
        !page.endsWith('/404/'),
    }),
  ],
});
