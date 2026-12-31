'use strict';

// A sensitivity analysis over the redacted exception report. A selection
// removes that row's difference from the estimate, never from the payroll.
const Variance = (() => {
  function preview(report, corrected = new Set()) {
    const rows = report.exceptions;
    if (
      !(corrected instanceof Set) ||
      [...corrected].some((index) => !Number.isSafeInteger(index) || index < 0 || index >= rows.length)
    )
      throw Error('Choose an existing exception.');
    if (rows.some((row) => row.differenceCents === null))
      throw Error('Resolve duplicate elections before estimating the total.');
    let over = 0;
    let short = 0;
    for (const [index, row] of rows.entries()) {
      if (corrected.has(index)) continue;
      const amount = row.differenceCents;
      if (!Number.isSafeInteger(amount)) throw Error('Expected a difference in cents.');
      if (amount > 0) over += amount;
      else short -= amount;
    }
    return { over, short, gross: over + short, net: over - short, remaining: rows.length - corrected.size };
  }
  return { preview };
})();
if (typeof module !== 'undefined') module.exports = Variance;
