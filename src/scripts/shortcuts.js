/**
 * Keyboard shortcuts:
 *   /        focus the search field (or open /search)
 *   Ctrl+K   same, works even while typing
 *   Escape   clear, then blur, the search field
 */
export function initShortcuts() {
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing =
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

    const slash = event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey;
    const commandK = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey);

    if (!slash && !commandK) return;

    const input = document.querySelector('[data-search-input]');
    if (input instanceof HTMLInputElement) {
      event.preventDefault();
      input.focus();
      input.select();
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      input.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    } else {
      event.preventDefault();
      window.location.assign('/search');
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches('[data-search-input]')) return;
    if (input.value) {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      input.blur();
    }
  });
}
