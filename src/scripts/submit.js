/**
 * Submission form. Shelfmark is static, so nothing is sent from the page:
 * the form validates locally, builds an entry, and opens a prefilled
 * GitHub issue. A copyable JSON preview is always offered as a fallback.
 */
import { site } from '../data/site';

const DESCRIPTION_LIMIT = 160;

function slugify(value) {
  return (
    value
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'submitted-tool'
  );
}

function parseTags(value) {
  return [
    ...new Set(
      value
        .split(',')
        .map((tag) => tag.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''))
        .filter(Boolean),
    ),
  ];
}

function setError(form, name, message) {
  const slot = form.querySelector(`[data-error-for="${name}"]`);
  if (slot) slot.textContent = message;

  const controls = form.querySelectorAll(`[name="${name}"], [data-group="${name}"] input`);
  controls.forEach((control) => {
    if (message) {
      control.setAttribute('aria-invalid', 'true');
      const describedBy = new Set((control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
      describedBy.add(`error-${name}`);
      control.setAttribute('aria-describedby', [...describedBy].join(' '));
    } else {
      control.removeAttribute('aria-invalid');
      const describedBy = (control.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== `error-${name}`);
      if (describedBy.length) control.setAttribute('aria-describedby', describedBy.join(' '));
      else control.removeAttribute('aria-describedby');
    }
  });

  return Boolean(message);
}

export function initSubmitForm() {
  const form = document.querySelector('[data-submit-form]');
  if (!(form instanceof HTMLFormElement)) return;

  const output = document.querySelector('[data-submission-output]');
  const outputJSON = document.querySelector('[data-submission-json]');
  const outputLink = document.querySelector('[data-submission-link]');
  const copyButton = document.querySelector('[data-copy-submission]');
  const status = document.querySelector('[data-form-status]');
  const description = form.querySelector('[name="description"]');
  const counter = document.querySelector('[data-char-count]');
  let latestEntry = null;

  if (description instanceof HTMLTextAreaElement && counter) {
    const updateCounter = () => {
      const length = description.value.length;
      counter.textContent = `${length} / ${DESCRIPTION_LIMIT}`;
      counter.dataset.over = String(length > DESCRIPTION_LIMIT);
    };
    description.addEventListener('input', updateCounter);
    updateCounter();
  }

  const clearError = (event) => {
    const control = event.target;
    if (!(control instanceof HTMLElement)) return;
    const name = control.getAttribute('name');
    if (name) setError(form, name, '');
  };
  form.addEventListener('input', clearError);
  form.addEventListener('change', clearError);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);

    const name = String(data.get('name') ?? '').trim();
    const url = String(data.get('url') ?? '').trim();
    const category = String(data.get('category') ?? '').trim();
    const pricing = String(data.get('pricing') ?? '').trim();
    const descriptionText = String(data.get('description') ?? '').trim();
    const tags = parseTags(String(data.get('tags') ?? ''));
    const platforms = data.getAll('platforms').map(String);
    const alternatives = String(data.get('alternatives') ?? '')
      .split(',')
      .map((alternative) => alternative.trim())
      .filter(Boolean);
    const notes = String(data.get('notes') ?? '').trim();
    const submitter = String(data.get('submitter') ?? '').trim();

    let valid = true;
    const flag = (name, message) => {
      if (setError(form, name, message)) valid = false;
    };

    flag('name', name.length < 2 ? 'Give the tool its real name.' : '');

    let urlError = '';
    if (!url) urlError = 'A link is required.';
    else {
      try {
        const parsed = new URL(url);
        if (!['https:', 'http:'].includes(parsed.protocol)) urlError = 'Use an http(s) link.';
      } catch {
        urlError = 'That does not look like a full URL.';
      }
    }
    flag('url', urlError);
    flag('category', category ? '' : 'Pick the closest category.');
    flag('pricing', pricing ? '' : 'Pick one pricing model.');
    flag('platforms', platforms.length ? '' : 'Pick at least one platform.');
    flag('tags', tags.length ? '' : 'Add at least one tag, separated by commas.');

    let descriptionError = '';
    if (descriptionText.length < 20) descriptionError = 'Say what it does in at least 20 characters.';
    else if (descriptionText.length > DESCRIPTION_LIMIT) {
      descriptionError = `Trim it to ${DESCRIPTION_LIMIT} characters (currently ${descriptionText.length}).`;
    }
    flag('description', descriptionError);

    if (!valid) {
      if (status) status.textContent = 'Some fields need attention. Fix them and try again.';
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    latestEntry = {
      name,
      slug: slugify(name),
      description: descriptionText,
      url,
      category,
      tags,
      pricing,
      platforms,
      verifiedAt: '[PLACEHOLDER: verification date]',
      addedAt: '[PLACEHOLDER: publication date]',
      offline: data.get('offline') === 'on',
      alternatives,
    };

    const json = JSON.stringify(latestEntry, null, 2);
    const body = [
      '### Tool submission',
      '',
      '```json',
      json,
      '```',
      '',
      notes ? `**Notes for the editor:**\n\n${notes}` : '**Notes for the editor:** _none_',
      '',
      submitter ? `**Submitted by:** ${submitter}` : '**Submitted by:** _anonymous_',
      '',
      '---',
      '- [ ] The official link resolves and is not an affiliate link',
      '- [ ] There is a usable free way in',
      '- [ ] The description is 160 characters or fewer',
    ].join('\n');

    const issueURL = `${site.repo}/issues/new?title=${encodeURIComponent(`[Submission] ${name}`)}&body=${encodeURIComponent(body)}`;

    if (outputJSON) outputJSON.textContent = json;
    if (outputLink instanceof HTMLAnchorElement) outputLink.href = issueURL;
    if (output) output.hidden = false;
    if (status) status.textContent = 'Issue draft ready. Nothing has been sent yet.';

    window.open(issueURL, '_blank', 'noopener,noreferrer');
    output?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  });

  if (copyButton) {
    copyButton.addEventListener('click', async () => {
      if (!latestEntry) return;
      try {
        await navigator.clipboard.writeText(JSON.stringify(latestEntry, null, 2));
        if (status) status.textContent = 'Entry copied to the clipboard.';
        copyButton.textContent = 'Copied';
        window.setTimeout(() => {
          copyButton.textContent = 'Copy entry';
        }, 2000);
      } catch {
        if (status) status.textContent = "Copy isn't available here - select the entry text instead.";
      }
    });
  }
}
