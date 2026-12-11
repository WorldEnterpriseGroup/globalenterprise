// Self-hosted proof-of-work for the principal-dialogue form (Altcha v1 wire format).
// No third party sees the visitor: the challenge comes from our own handler, the
// browser solves it with WebCrypto, and the handler verifies it, refuses a reused
// challenge, and refuses a post sent sooner than the minimum fill time.
(() => {
  if (window.__globalEnterpriseIntakeBound) return;
  window.__globalEnterpriseIntakeBound = true;

  const OUTCOME_MESSAGES = {
    verify: 'We could not verify this submission. Please wait a few seconds and send it again, or email info@globalenterprise.com.',
    fields: 'Please check the form: name, title, organization, a valid work email, your role, the conversation context, a mandate of at least 20 characters, and consent are required.',
    links: 'Please describe the mandate in your own words without links or HTML. Names, titles and organizations cannot contain web addresses.',
    busy: 'We are receiving many requests right now. Please try again later or email info@globalenterprise.com.',
    unavailable: 'The form could not be prepared just now. Please reload the page in a moment, or email info@globalenterprise.com.',
  };
  const REFRESH_MARGIN_MS = 5 * 60 * 1000;
  const CHUNK = 500;

  const toHex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const encoder = new TextEncoder();

  const expiresAt = (salt) => {
    const match = /[?&]expires=(\d+)/.exec(salt || '');
    return match ? Number(match[1]) * 1000 : 0;
  };

  async function solve(challenge) {
    const max = Number(challenge.maxnumber) || 100000;
    for (let start = 0; start <= max; start += CHUNK) {
      const end = Math.min(start + CHUNK, max + 1);
      const numbers = [];
      for (let number = start; number < end; number += 1) numbers.push(number);
      const digests = await Promise.all(numbers.map((number) => crypto.subtle.digest('SHA-256', encoder.encode(`${challenge.salt}${number}`))));
      const hit = digests.findIndex((digest) => toHex(digest) === challenge.challenge);
      if (hit >= 0) return numbers[hit];
    }
    throw new Error('intake challenge has no solution');
  }

  async function fetchChallenge(endpoint) {
    const reply = await fetch(endpoint, { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json' } });
    if (!reply.ok) throw new Error(`intake challenge request failed with ${reply.status}`);
    const challenge = await reply.json();
    if (challenge?.algorithm !== 'SHA-256' || typeof challenge.challenge !== 'string' || typeof challenge.salt !== 'string' || typeof challenge.signature !== 'string') {
      throw new Error('intake challenge response is malformed');
    }
    return challenge;
  }

  function showSummary(form, message) {
    const summary = form.querySelector('[data-form-summary]');
    if (!summary) return;
    summary.replaceChildren();
    const paragraph = document.createElement('p');
    paragraph.textContent = message;
    summary.append(paragraph);
    summary.hidden = false;
    summary.focus({ preventScroll: true });
    summary.scrollIntoView?.({ block: 'nearest' });
  }

  function bind(form) {
    const endpoint = form.getAttribute('action');
    const proofInput = form.querySelector('input[name="intake_proof"]');
    const status = form.querySelector('[data-intake-status]');
    if (!endpoint || !proofInput || !window.crypto?.subtle || !window.fetch) return;

    let pending = null;
    let expiry = 0;
    const setStatus = (text) => { if (status) status.textContent = text; };

    const prepare = () => {
      proofInput.value = '';
      pending = (async () => {
        const challenge = await fetchChallenge(endpoint);
        const number = await solve(challenge);
        expiry = expiresAt(challenge.salt);
        proofInput.value = btoa(JSON.stringify({ algorithm: challenge.algorithm, challenge: challenge.challenge, number, salt: challenge.salt, signature: challenge.signature }));
        return true;
      })();
      pending.catch((error) => {
        console.error('Global Enterprise intake check could not be prepared', error);
        pending = null;
      });
      return pending;
    };

    prepare();

    form.addEventListener('submit', async (event) => {
      if (!form.checkValidity()) return; // the field validator explains what is missing
      const fresh = proofInput.value && expiry - Date.now() > REFRESH_MARGIN_MS;
      if (fresh) return;
      event.preventDefault();
      if (form.dataset.intakeBusy === 'true') return;
      form.dataset.intakeBusy = 'true';
      setStatus('Preparing a secure submission. This takes a moment.');
      try {
        if (!pending || (proofInput.value && expiry - Date.now() <= REFRESH_MARGIN_MS)) prepare();
        await pending;
        setStatus('');
        form.requestSubmit ? form.requestSubmit() : form.submit();
      } catch (error) {
        console.error('Global Enterprise intake check failed', error);
        setStatus('');
        showSummary(form, OUTCOME_MESSAGES.unavailable);
        prepare();
      } finally {
        delete form.dataset.intakeBusy;
      }
    });

    // A rejected post returns here with ?intake=<class>; say why, in words.
    const outcome = new URLSearchParams(window.location.search).get('intake');
    if (outcome && Object.hasOwn(OUTCOME_MESSAGES, outcome)) showSummary(form, OUTCOME_MESSAGES[outcome]);
  }

  const start = () => document.querySelectorAll('form[data-intake-challenge]').forEach(bind);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
