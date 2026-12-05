---
layout: ../layouts/MarkdownLayout.astro
title: About
kicker: The index
description: What Shelfmark is, how entries get in, and what the labels mean.
---

Shelfmark is a small, hand-curated index of free tools that run in a browser. No installs, no account walls, no sponsored placements. It exists because the useful part of a tool directory is the judgment, not the inventory.

## How entries get in

Every entry starts as a suggestion - from the editors or from a [submission](/submit). It is published only if:

1. The official link resolves and is not an affiliate or download wrapper.
2. There is a usable free way in: a free tier, a free web app, or open-source software you can run yourself.
3. The description says what the tool does, in 160 characters or fewer.
4. The category, tags, platforms, and pricing label are all filled in.

The index is intentionally small. A tool that is merely popular does not get in; a tool that is useful and free does.

## Verification

Each entry carries a **last verified** date. That is the date an editor last checked the link and the core facts of the entry - the free tier, the platforms, and the pricing label. Prices and products change, so a date is a promise of when we looked, not a guarantee forever.

{/* The paragraph above is the anchor target for the footer's verification link. */}

If something is stale or wrong, [open an issue](https://github.com/ZTZ-rr/ZTZ-rr.github.io/issues) or use the [submission form](/submit).

## Labels

- **Free** - no payment needed for the tool as listed.
- **Freemium** - a usable free tier; paid plans unlock more.
- **Open source** - the source is available, and can often be self-hosted.
- **Works offline** - yes only when the tool keeps working after the page has loaded without a connection (installed web app, service worker, or a downloadable build). It is not a guess about a desktop companion.
- **Platforms** - where the tool officially runs. Every entry runs on the web; others are listed only when the same tool offers them.

## Privacy

This site sets no cookies and runs no analytics. Saved tools live in your browser's localStorage and never leave it - clearing site data clears them. There are no accounts. Like any web host, GitHub Pages receives ordinary request logs when a page is served.

## Corrections and contributions

The index lives in the open at [github.com/ZTZ-rr/ZTZ-rr.github.io](https://github.com/ZTZ-rr/ZTZ-rr.github.io). Issues and pull requests are welcome. See the [changelog](/changelog) for what has changed.

## Colophon

Set in Instrument Serif and Space Grotesk, self-hosted under the SIL Open Font License. Built with [Astro](https://astro.build) and hand-written CSS, deployed as static files to GitHub Pages. The sitemap and RSS feed are generated at build time. No component library, no client framework.
