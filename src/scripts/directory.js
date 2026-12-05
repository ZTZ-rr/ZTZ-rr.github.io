/**
 * Directory behavior for /search and /category/[slug]:
 * fuzzy text search (Fuse.js), single-select filters, saved-only, URL sync.
 * The markup and every entry are server-rendered; this only hides rows.
 */
import Fuse from 'fuse.js';
import { getFavorites } from './favorites';

const DIMENSIONS = ['tag', 'platform', 'pricing'];
const TOGGLES = ['offline', 'saved'];

const valueLabels = {
  'open-source': 'Open source',
  macos: 'macOS',
  ios: 'iOS',
};

function labelFor(dimension) {
  return { tag: 'Tag', platform: 'Platform', pricing: 'Price' }[dimension] ?? dimension;
}

function labelForValue(value) {
  return valueLabels[value] ?? value.charAt(0).toUpperCase() + value.slice(1);
}

function readJSON(id) {
  const element = document.getElementById(id);
  if (!element) return [];
  try {
    return JSON.parse(element.textContent ?? '[]');
  } catch {
    return [];
  }
}

export function initDirectory() {
  const root = document.querySelector('[data-directory]');
  if (!(root instanceof HTMLElement)) return;

  const rows = [...root.querySelectorAll('[data-entry]')];
  const originalOrder = [...rows];
  const data = readJSON('directory-data');

  const fuse = new Fuse(data, {
    keys: [
      { name: 'name', weight: 0.45 },
      { name: 'description', weight: 0.3 },
      { name: 'tags', weight: 0.15 },
      { name: 'categoryName', weight: 0.1 },
    ],
    threshold: 0.4,
    ignoreLocation: true,
    minMatchCharLength: 2,
    includeScore: true,
  });

  const el = {
    count: root.querySelector('[data-result-count]'),
    word: root.querySelector('[data-result-word]'),
    empty: root.querySelector('[data-empty]'),
    toggle: root.querySelector('[data-filter-toggle]'),
    panel: root.querySelector('[data-filter-panel]'),
    badge: root.querySelector('[data-filter-badge]'),
    active: root.querySelector('[data-active-filters]'),
    clear: root.querySelector('[data-clear-filters]'),
    input: document.querySelector('[data-search-input]'),
    form: document.querySelector('[data-search-form]'),
  };

  const chips = [...root.querySelectorAll('[data-filter-group], [data-toggle]')];
  const state = { q: '', tag: '', platform: '', pricing: '', offline: false, saved: false };

  function activeCount() {
    return DIMENSIONS.filter((dimension) => state[dimension]).length +
      TOGGLES.filter((toggle) => state[toggle]).length;
  }

  function syncControls() {
    chips.forEach((chip) => {
      const group = chip.dataset.filterGroup;
      const toggle = chip.dataset.toggle;
      const pressed = group
        ? state[group] === chip.dataset.filterValue
        : Boolean(state[toggle]);
      chip.setAttribute('aria-pressed', String(pressed));
    });

    if (el.input instanceof HTMLInputElement && el.input.value !== state.q) {
      el.input.value = state.q;
    }

    renderActiveFilters();

    if (el.badge) {
      const count = activeCount();
      el.badge.textContent = String(count);
      el.badge.hidden = count === 0;
    }
  }

  function renderActiveFilters() {
    if (!el.active) return;
    el.active.replaceChildren();

    const active = [
      ...DIMENSIONS.filter((dimension) => state[dimension]).map((dimension) => ({
        key: dimension,
        label: `${labelFor(dimension)}: ${labelForValue(state[dimension])}`,
      })),
      ...TOGGLES.filter((toggle) => state[toggle]).map((toggle) => ({
        key: toggle,
        label: toggle === 'offline' ? 'Works offline' : 'Saved only',
      })),
    ];

    for (const filter of active) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'active-filter';
      button.dataset.clearFilter = filter.key;
      button.setAttribute('aria-label', `Remove filter: ${filter.label}`);
      button.append(document.createTextNode(filter.label));

      const cross = document.createElement('span');
      cross.className = 'active-filter__x';
      cross.setAttribute('aria-hidden', 'true');
      cross.textContent = '×';
      button.append(cross);

      el.active.append(button);
    }
  }

  function apply() {
    const query = state.q.trim();
    const scores = new Map();
    if (query) {
      for (const result of fuse.search(query)) scores.set(result.item.slug, result.score ?? 1);
    }

    const favorites = new Set(getFavorites());
    let visible = 0;

    for (const row of rows) {
      const rowData = row.dataset;
      let matches = true;

      if (query && !scores.has(rowData.slug)) matches = false;
      if (matches && state.tag && !(rowData.tags ?? '').split(' ').includes(state.tag)) matches = false;
      if (matches && state.platform && !(rowData.platforms ?? '').split(' ').includes(state.platform)) matches = false;
      if (matches && state.pricing && rowData.pricing !== state.pricing) matches = false;
      if (matches && state.offline && rowData.offline !== 'true') matches = false;
      if (matches && state.saved && !favorites.has(rowData.slug)) matches = false;

      row.hidden = !matches;
      if (matches) visible += 1;
    }

    if (el.count) el.count.textContent = String(visible);
    if (el.word) el.word.textContent = visible === 1 ? 'entry' : 'entries';
    if (el.empty) el.empty.hidden = visible !== 0;

    // Relevance order while searching; editorial order otherwise.
    const list = rows[0]?.parentElement;
    if (list) {
      const order = query
        ? [...rows].sort(
            (a, b) =>
              (scores.get(a.dataset.slug) ?? Number.POSITIVE_INFINITY) -
              (scores.get(b.dataset.slug) ?? Number.POSITIVE_INFINITY),
          )
        : originalOrder;
      for (const row of order) list.append(row);
    }
  }

  function readURL() {
    const params = new URLSearchParams(window.location.search);
    state.q = params.get('q') ?? '';
    for (const dimension of DIMENSIONS) state[dimension] = params.get(dimension) ?? '';
    state.offline = params.get('offline') === '1';
    state.saved = params.get('saved') === '1';
  }

  function writeURL(mode = 'replace') {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q);
    for (const dimension of DIMENSIONS) if (state[dimension]) params.set(dimension, state[dimension]);
    if (state.offline) params.set('offline', '1');
    if (state.saved) params.set('saved', '1');

    const query = params.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
    window.history[mode === 'push' ? 'pushState' : 'replaceState'](null, '', url);
  }

  // Initial state from the URL, so shared links and the back button work.
  readURL();
  syncControls();
  apply();

  if (el.input instanceof HTMLInputElement) {
    let debounce;
    el.input.addEventListener('input', () => {
      state.q = el.input.value;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        apply();
        writeURL('replace');
      }, 120);
    });
  }

  if (el.form instanceof HTMLFormElement) {
    el.form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (el.input instanceof HTMLInputElement) state.q = el.input.value;
      apply();
      writeURL('push');
    });
  }

  for (const chip of chips) {
    chip.addEventListener('click', () => {
      const group = chip.dataset.filterGroup;
      const toggle = chip.dataset.toggle;
      if (group) {
        state[group] = state[group] === chip.dataset.filterValue ? '' : (chip.dataset.filterValue ?? '');
      } else if (toggle) {
        state[toggle] = !state[toggle];
      }
      syncControls();
      apply();
      writeURL('push');
    });
  }

  if (el.toggle) {
    el.toggle.addEventListener('click', () => {
      const open = el.toggle.getAttribute('aria-expanded') === 'true';
      el.toggle.setAttribute('aria-expanded', String(!open));
      if (el.panel) el.panel.hidden = open;
    });
  }

  if (el.clear) {
    el.clear.addEventListener('click', () => {
      Object.assign(state, { q: '', tag: '', platform: '', pricing: '', offline: false, saved: false });
      if (el.input instanceof HTMLInputElement) el.input.value = '';
      syncControls();
      apply();
      writeURL('push');
      el.input?.focus();
    });
  }

  if (el.active) {
    el.active.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-clear-filter]') : null;
      if (!(target instanceof HTMLElement)) return;
      const key = target.dataset.clearFilter;
      if (DIMENSIONS.includes(key)) state[key] = '';
      else state[key] = false;
      syncControls();
      apply();
      writeURL('push');
    });
  }

  window.addEventListener('popstate', () => {
    readURL();
    syncControls();
    apply();
  });

  document.addEventListener('favorites:change', () => {
    if (state.saved) apply();
  });
}
