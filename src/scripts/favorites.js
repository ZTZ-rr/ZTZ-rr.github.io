/**
 * Saved tools - the only persistent state on the site.
 * Stored in localStorage, no account, no server.
 */
const STORAGE_KEY = 'shelfmark:favorites';

function readFavorites() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((slug) => typeof slug === 'string') : [];
  } catch {
    return [];
  }
}

function writeFavorites(favorites) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
  } catch {
    /* Storage can be unavailable (private mode, disabled cookies). The rest still works. */
  }
}

export function getFavorites() {
  return readFavorites();
}

export function toggleFavorite(slug) {
  if (!slug) return false;
  const favorites = readFavorites();
  const index = favorites.indexOf(slug);
  if (index === -1) favorites.push(slug);
  else favorites.splice(index, 1);
  writeFavorites(favorites);
  syncFavorites();
  return index === -1;
}

function syncFavorites() {
  const favorites = readFavorites();

  document.querySelectorAll('[data-save]').forEach((button) => {
    const saved = favorites.includes(button.dataset.save);
    const name = button.dataset.saveName ?? 'this tool';
    button.setAttribute('aria-pressed', String(saved));
    button.setAttribute('aria-label', saved ? `Remove ${name} from saved` : `Save ${name}`);
    const label = button.querySelector('[data-save-label]');
    if (label) label.textContent = saved ? 'Saved' : 'Save';
  });

  document.querySelectorAll('[data-saved-count]').forEach((element) => {
    element.textContent = String(favorites.length);
  });

  document.dispatchEvent(new CustomEvent('favorites:change', { detail: { favorites } }));
}

export function initFavorites() {
  syncFavorites();

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-save]') : null;
    if (!(target instanceof HTMLElement)) return;
    event.preventDefault();
    toggleFavorite(target.dataset.save ?? '');
  });

  // Keep tabs in sync.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) syncFavorites();
  });
}
