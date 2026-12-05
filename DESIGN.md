# Design notes

## Concept

Shelfmark is an index, not a landing page. The visual model is a well-set print reference: a warm paper ground, near-black ink, hairline rules, a serif display face, and one signal accent that behaves like a rubber stamp - only on the primary action and on things that are active.

The name: the brief left the project name as a placeholder. **Shelfmark** is the mark that identifies where a book sits on a shelf, which is exactly what a directory does for tools. It is used in the wordmark, the OG card, and the footer.

## Color

Exactly three colors, plus tints of the ink for borders, washes, and secondary text. No fourth hue.

| Token | Value | Role |
| --- | --- | --- |
| `--paper` | `#FAF9F6` | Page background, text on ink |
| `--ink` | `#141414` | Text, rules, active chips, footer |
| `--accent` | `#FF4B00` | Primary buttons, active-state indicators only |
| `--ink-70` | `#4A4A47` | Secondary body text (8.5:1 on paper) |
| `--ink-55` | `#6E6D68` | Labels, meta, hints (4.9:1 on paper) |
| `--line` | `#DCDAD2` | Hairline dividers |
| `--line-strong` | `#B9B7AE` | Interactive borders, dotted leaders |
| `--wash` | `#F1EFE9` | Hover rows, band background, code blocks |

Accent rules: the accent is only used as the background of `.button--primary` (with ink text, 5.5:1), as the fill of a saved bookmark, as the focus ring on an active (ink) control, and as the active-filter count badge. It is never body text, never a heading color, and never a large surface. `#FF4B00` on paper is 3.2:1, so it is only used where it is a non-text indicator.

No dark mode: the brief specifies one strict light palette, so forced dark themes are not provided. `color-scheme` is left to the browser default for form controls.

## Typography

Self-hosted, `font-display: swap`, latin subsets:

- **Instrument Serif** (display): headings, entry names, search input, ledes, staff-pick notes (italic).
- **Space Grotesk** (body/UI): body copy, labels, buttons, metadata, filters.

Fallbacks: `Georgia, 'Times New Roman', serif` and `'Segoe UI', system-ui, sans-serif`. No Inter, Roboto, or Arial is declared anywhere.

### Type scale

| Token | Size | Use |
| --- | --- | --- |
| `--text-5xl` | `clamp(48px, 11vw, 136px)` / 0.95 | Home hero |
| `--text-4xl` | `clamp(48px, 7vw, 96px)` / 0.92 | Page and tool titles |
| `--text-3xl` | `clamp(36px, 4.5vw, 56px)` / 1.05 | Section titles |
| `--text-2xl` | `clamp(28px, 3vw, 40px)` / 1.15 | Prose h2, tool lede |
| `--text-xl` | `clamp(24px, 2vw, 28px)` | Pick names, large serif accents |
| `--text-lg` | `22px` | Recent list names, pick notes |
| `--text-md` | `18px` | Ledes, prose body, meta table |
| `--text-base` | `16px` / 1.55 | Body |
| `--text-sm` | `14px` | Entry descriptions, small copy |
| `--text-xs` | `12px` | Hints, legal line |
| `--text-2xs` | `11px` / 1.4, tracked +0.14em | Eyebrows, labels, chips, buttons |

Display sizes use tight tracking (`-0.02em` to `-0.035em`) and tight leading. Labels are uppercase, 500 weight, wide tracking.

## Space and layout

A 4px base scale: `4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160` (`--s-1` … `--s-20`).

- **Section rhythm:** major sections use `96px` block padding minimum (`--s-12`); the home staff-picks section and note band use 96px, the band uses 96px plus borders. Adjacent sections therefore never sit closer than 96px.
- **Container:** max `1440px`, gutter `clamp(20px, 5vw, 64px)`.
- **Grid:** 12-column split for editorial layouts (e.g. picks aside 4 / list 7; hero search 7 / intro 4; tool main 8 / actions 4). Home sections deliberately alternate: split layout → dense wash band → full-width note band.
- **Breakpoints:** `1024px` (collapse splits), `768px` (stack hero, header wraps, form stacks), `480px` (single-column entries, meta tables). 360px is supported through the clamps and the 480px rules.

## Components

- **Search:** a thin underlined input, no pill, no box. Large serif text; the arrow is a text glyph. Focus is a second 1px underline, not a glow.
- **Category strip:** a horizontal text index separated by slashes, each with a tabular count.
- **Entry rows:** table-of-contents rows with a hairline top rule, serif name, plain description, uppercase metadata, bracketed pricing label, and a square save button. No cards, no rounded corners.
- **Filter bar:** sticky, solid paper (not translucent), hairline top and bottom. A compact row shows the live count, a Filters toggle with an active-count badge, removable active-filter chips, and Clear. The panel is a dense three-column block (Tag spans full width) with square chips using `aria-pressed`.
- **Staff picks:** numbered editorial list with oversized serif names and italic serif notes; a dotted leader is not used here (the recently-added list owns that device).
- **Recently added:** a two-column index with dotted leaders, category and date set in small caps.
- **Tool page:** oversized name, serif lede, an action rail (accent Visit button, save, last verified), then a definition-list metadata table and a simple alternatives list.
- **Footer:** editorial colophon - large wordmark, italic tagline, index columns, a note about type and tracking, and a legal line.
- **Icons:** none as decoration. One inline SVG bookmark, arrows as typographic `→`/`↗`/`←`. No emoji anywhere.
- **Motion:** 150ms ease on hover/focus color and transform only. `prefers-reduced-motion` reduces all animation and disables smooth scroll.

## Copy

Plain, specific, and unexcited. No fake metrics, no testimonials, no "supercharge". Counts are computed from real data. Where the brief requires data that does not exist, entries use bracketed placeholders - the seeded entries contain none, because every entry is a real tool described only by what it does. The submission flow marks the unverified fields as `[PLACEHOLDER: verification date]` and `[PLACEHOLDER: publication date]` on purpose.

## Decisions on ambiguity

1. **Project name:** the brief used `[PROJECT NAME]`; I chose Shelfmark and used it consistently (wordmark, title template, OG card, feed).
2. **Site URL:** the repo already had a `CNAME` (`www3.sozaaaa.xo.je`), so `astro.config.mjs` uses that as `site` for canonical URLs, sitemap, RSS, and OG metadata.
3. **Filters are single-select per dimension.** This keeps shareable URLs short and the state obvious; multi-select was not specified. A second click clears a chip.
4. **All seed entries share one `addedAt` date** (launch day). That is the honest value: the index was seeded at once. The RSS feed and "Recently added" sort on it.
5. **`offline` is defined narrowly:** the tool keeps working after the page has loaded without a connection (service worker/PWA or downloadable build). Only Squoosh, Excalidraw, and CyberChef qualify in the seed.
6. **Submission has no backend.** Because the site is static, the form validates locally, assembles the entry JSON, and opens a prefilled GitHub issue; a copyable JSON preview is always shown. No fake "thanks, submitted" state.
7. **OG image:** there is no image pipeline in a static Astro build, so `og.png` was rendered from a temporary page using the site's own fonts and palette in headless Chrome, then the page was removed.
8. **Legacy files:** the repo contained a few test files (`about/`, `favicon/`, `README.html`) from the previous site. They were left in place, are outside the Astro build, and are not deployed by the Actions workflow.
9. **No invented entry content.** Alternatives may be unindexed names (e.g. GIMP); they render unlinked rather than pretending to be entries.

## Anti-slop compliance

- No indigo/purple/violet, no gradient headline text, no glowing orbs, no glass cards, no dark SaaS background, no emoji bullets.
- No decorative gradients at all. The only `linear-gradient()` declarations are hard-stop ink/transparent triangles used to draw the native select arrow.
- No bento grid, no `rounded-2xl` cards. Corners are square throughout.
- Typography is Instrument Serif + Space Grotesk, self-hosted.
- Sections are separated by at least 96px.
- Accent appears only on primary actions and active states (see the color rules above).
