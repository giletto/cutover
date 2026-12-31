'use strict';

const LaunchFixtures = (() => {
  const batches = typeof module !== 'undefined' ? require('../src/launch') : launchCases;
  const initial = batches.renewal;
  // Supplied as an independent payroll export. Never fix the input with the
  // same rate table the reconciler will use to check the correction.
  const correction = {
    eventId: 'nl-july-v2',
    batch: { ...initial.batch, replaces: initial.eventId },
    roster: initial.roster,
    deductions: `employee_id,plan,amount
E1041,plus,98.00
E1042,basic,45.00
E1043,basic,45.00
E1044,plus,98.00
E1045,waive,0.00
E1046,plus,98.00
E1047,basic,45.00
E1048,basic,45.00
E1049,plus,98.00
E1050,waive,0.00
E1051,plus,98.00
E1052,basic,45.00
E1053,basic,45.00
E1054,plus,98.00
E1055,waive,0.00
E1056,plus,98.00
E1057,basic,45.00
E1058,basic,45.00
E1059,plus,98.00
E1060,waive,0.00
E1061,plus,98.00
E1062,basic,45.00
E1063,basic,45.00
E1064,plus,98.00`,
  };
  return { initial, correction, day: '2026-07-01' };
})();
if (typeof module !== 'undefined') module.exports = LaunchFixtures;
