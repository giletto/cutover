'use strict';
const showVariance = (() => {
  const $ = (id) => document.getElementById(id);
  const { money, reasons } = Cutover;
  const amount = (n) => (n > 0 ? '+' : '') + money(n);
  const pageSize = 6;

  return (report, review) => {
    const rows = report.exceptions;
    const corrected = new Set();
    let page = 0;
    const finish = () => {
      $('variance').close();
      review();
    };
    function totals() {
      const { over, short, gross, net, remaining } = Variance.preview(report, corrected);
      $('netEstimate').textContent = amount(net);
      $('grossEstimate').textContent = money(gross);
      $('overTotal').textContent = money(over) + ' over';
      $('shortTotal').textContent = money(short) + ' short';
      // Keep the scale fixed at the original gross as users clear rows.
      const scale = 100 / (report.grossCents || 1);
      $('overBar').setAttribute('width', over * scale);
      $('shortBar').setAttribute('width', short * scale);
      $('shortBar').setAttribute('x', over * scale);
      let detail = 'Opposite differences cancel in the net total.';
      if (!remaining) detail = 'The real file still needs correction and sign-off.';
      else if (net === 0) detail = 'A zero net total can still hide errors.';
      else if (!short) detail = 'All remaining dollar differences are overcharges.';
      else if (!over) detail = 'All remaining dollar differences are shortfalls.';
      $('varianceStatus').textContent =
        remaining + (remaining === 1 ? ' exception remains. ' : ' exceptions remain. ') + detail;
      $('toggleAll').textContent = remaining ? 'Preview all fixes' : 'Reset preview';
    }
    function render() {
      const offset = page * pageSize;
      const visible = rows.slice(offset, offset + pageSize);
      const items = visible.map((row, i) => {
        const index = offset + i;
        const label = document.createElement('label');
        const input = document.createElement('input');
        const info = document.createElement('span');
        const lines = document.createElement('small');
        const delta = document.createElement('b');
        input.type = 'checkbox';
        input.checked = corrected.has(index);
        input.onchange = () => {
          if (input.checked) corrected.add(index);
          else corrected.delete(index);
          totals();
        };
        info.textContent = reasons[row.reasons[0]][0];
        const refs = (name, nums) =>
          !nums.length
            ? 'No ' + name.toLowerCase() + ' row'
            : name + ' ' + nums.slice(0, 3).join(', ') + (nums.length > 3 ? ' +' + (nums.length - 3) : '');
        lines.textContent = refs('Election', row.electionLines) + ' · ' + refs('Payroll', row.payrollLines);
        info.append(lines);
        delta.textContent = amount(row.differenceCents);
        label.append(input, info, delta);
        return label;
      });
      $('estimateRows').replaceChildren(...items);
      $('estimatePages').hidden = rows.length <= pageSize;
      $('estimateIndex').textContent = offset + 1 + '–' + (offset + visible.length) + ' of ' + rows.length;
      $('earlier').disabled = !page;
      $('later').disabled = offset + visible.length === rows.length;
      totals();
    }
    $('varianceClose').onclick = () => $('variance').close();
    $('toReview').hidden = !review;
    $('toReview').onclick = review ? finish : null;
    $('earlier').onclick = () => {
      page--;
      render();
    };
    $('later').onclick = () => {
      page++;
      render();
    };
    $('toggleAll').onclick = () => {
      if (corrected.size === rows.length) corrected.clear();
      else rows.forEach((_, index) => corrected.add(index));
      render();
    };
    render();
    $('variance').showModal();
    $('variance').scrollTop = 0;
  };
})();
