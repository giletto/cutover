'use strict';

const examples = (() => {
  const names = [
    'Nora Flores',
    'Leo Zhang',
    'Mika Patel',
    'Isa Santos',
    'Robin Hill',
    'Uma Singh',
    'Lina Costa',
    'Avery Park',
    'Kit Turner',
    'Emil Beck',
    'Dana Cruz',
    'Imani King',
    'Rae Stone',
    'Nina Bell',
    'Felix Tan',
    'Zoë Green',
    'Jules Gray',
    'Maya Lane',
    'Alex Vale',
    'Jo Chen',
    'Ali James',
    'Remy Ford',
    'Jae Han',
    'Aria Shah',
  ];
  const ids = names.map((_, i) => 'E' + (1041 + i));
  const plans = names.map((_, i) => ['plus', 'basic', 'basic', 'plus', 'waive'][i % 5]);
  const roster = [
    'employee_id,name,plan',
    ...names.map((name, i) => [ids[i], name, plans[i]].join(',')),
  ].join('\n');
  const clean = plans.map((plan, i) =>
    [ids[i], plan, { basic: '42.00', plus: '95.00', waive: '0.00' }[plan]].join(','),
  );
  const deductions = (rows) => ['employee_id,plan,amount', ...rows].join('\n');
  const errors = [...clean];
  errors[0] = 'E1041,plus,59.00';
  errors[1] = 'E1042,plus,95.00';
  errors.push(errors[3]);
  errors.splice(2, 1);
  return {
    review: { eventId: 'northline-001', roster, deductions: deductions(errors) },
    ready: { eventId: 'northline-002', roster, deductions: deductions(clean) },
    ambiguous: {
      eventId: 'northline-003',
      roster: roster + '\nE1041,Nora Flores,basic',
      deductions: deductions([...clean, 'E1098,basic,42.00']),
    },
  };
})();
if (typeof module !== 'undefined') module.exports = examples;
