'use strict';

// Scoped examples are separate from the original standalone n8n fixtures.
const launchCases = (() => {
  const input = typeof module !== 'undefined' ? require('./demo') : examples;
  const batch = { client: 'northline', period: '2026-06', rateCard: 'NL-26A', replaces: null };
  return {
    review: { ...input.review, eventId: 'nl-june-v1', batch },
    ready: { ...input.ready, eventId: 'nl-june-v2', batch: { ...batch, replaces: 'nl-june-v1' } },
    ambiguous: { ...input.ambiguous, eventId: 'nl-may-v1', batch: { ...batch, period: '2026-05' } },
    renewal: {
      ...input.ready,
      eventId: 'nl-july-v1',
      batch: { ...batch, period: '2026-07', rateCard: 'NL-26B' },
    },
  };
})();
if (typeof module !== 'undefined') module.exports = launchCases;
