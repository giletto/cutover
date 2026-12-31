'use strict';
const { next, fresh, advance, verify, receipt } = require('./engine');
const { fields, InputError } = require('../src/engine');

// Each n8n hop sends only the previous receipt. Recompute all state and fail
// closed on missing, extra, reordered or out-of-stage decisions. This sandbox
// cannot call live services or write to the operator's payroll ledger.
function phase(name, input) {
  try {
    let state;
    if (name === 'payroll') {
      fields(input, ['scenario']);
      state = fresh(input.scenario);
    } else state = verify(input);
    function apply(code) {
      const action = next(state);
      if (!action || action.code !== code) throw Error();
      advance(state, action.options.length ? { code, choice: action.options[0] } : { code });
    }
    switch (name) {
      case 'payroll':
        apply('correct');
        apply('verify');
        apply('sign');
        break;
      case 'meeting':
        apply('assign');
        apply('scan');
        break;
      case 'policy':
        apply('propose');
        apply('approve');
        break;
      case 'stage':
        apply('stage');
        // A changed decision goes to a person. This route never resolves a
        // late policy revocation or a meeting withdrawal on their behalf.
        if (['revision', 'revoke', 'restrict'].includes(next(state)?.code)) apply(next(state).code);
        break;
      case 'submit':
        if (state.job) throw Error();
        apply('submit');
        break;
      case 'lookup':
        apply('lookup');
        break;
      case 'retry':
        if (state.job?.log.at(-1) !== 'missing') throw Error();
        apply('submit');
        break;
      default:
        throw Error();
    }
    return receipt(state);
  } catch {
    throw new InputError('Invalid rehearsal input or checkpoint. Restart with a supported case.');
  }
}
const routes = ['payroll', 'meeting', 'policy', 'stage', 'submit', 'lookup', 'retry'].map((name) => [
  '/api/rehearsal/' + name,
  (input, client) => {
    if (client !== 'northline') throw new InputError('Unavailable rehearsal.');
    return phase(name, input);
  },
]);
module.exports = { phase, routes };
