'use strict';
// A scene is a projection of a specific command prefix. No mutable browser
// state, cached answer, or URL-supplied decision can authorize an action.
const Story = (() => {
  const local = typeof module !== 'undefined';
  const engine = local ? require('../launch/engine') : LaunchRoom;
  const traces = local ? require('./routes') : ReplayRoutes;
  const reviewCases = ['revision', 'access', 'revoked'];

  function build(scenario) {
    const target = engine.unattended(scenario);
    const trace = traces[scenario];
    if (target.commands.length !== trace.path.at(-1).step) throw Error('Workflow steps have changed.');
    const result = engine.receipt(target);
    const review = trace.route === 'review';
    if (
      review !== reviewCases.includes(scenario) ||
      (trace.route === 'verified') !== (result.status === 'verified') ||
      (trace.route === 'investigate') !== (result.status === 'quarantined')
    )
      throw Error('Unexpected route.');
    const download = review ? engine.handoff(target) : result;
    const frames = [];
    const chapter = (id, group, step, title, accent, note) => {
      const state = engine.run(scenario, target.commands.slice(0, step));
      const view = engine.inspect(state);
      const nodes = trace.path.filter((n) => n.step <= step);
      frames.push({ id, group, step, title, accent, note, state, view, nodes });
    };
    const count = target.initial.summary.issues;
    const gap = Math.abs(target.initial.summary.varianceCents) / 100;
    chapter(
      'start',
      0,
      0,
      'Payroll is',
      '$' + gap + ' short.',
      'July deductions still use June rates. Cutover compares every election with the new rate card and flags ' +
        count +
        ' short deductions.',
    );
    chapter(
      'corrected',
      0,
      3,
      'All 24 rows',
      'now match.',
      'The replacement keeps the same roster. Operations checks the totals and a separate controller signs off.',
    );
    chapter(
      'meeting',
      1,
      3,
      'One task has',
      'no owner.',
      'Afterword finds a request without an assignee. It masks a staff ID and email, then waits for a reviewer to name the owner.',
    );
    chapter(
      'assigned',
      1,
      5,
      'A name and',
      'a deadline.',
      'The reviewer assigns the briefing to Mara. The deadline scan queues one reminder for today and leaves two for later.',
    );
    chapter(
      'policy',
      2,
      5,
      'Two sources',
      'disagree.',
      'The handbook says $60 per month. A later email says $80. Briefbase withholds the reply until a policy owner resolves the conflict.',
    );
    chapter(
      'approved',
      2,
      7,
      'One policy',
      'replaces two.',
      'A second reviewer approves $80 from July 1. The draft cites the replacement policy. Both earlier sources are retired.',
    );
    chapter(
      'packet',
      3,
      8,
      'Three checks,',
      'one packet.',
      'The workflow records the exact payroll, recap and policy versions. Any late change invalidates this packet before it can leave.',
    );
    if (review) {
      const holds = {
        revision: [
          'New notes.',
          'On hold.',
          'The guide moved to Wednesday and the briefing was cancelled. Afterword pauses reminders. A reviewer must confirm the withdrawal.',
        ],
        revoked: [
          'Policy revoked.',
          'Stop.',
          'The approved allowance was withdrawn. Briefbase refuses both earlier quotes. A new proposal and review are required.',
        ],
        access: [
          'Access lost.',
          'Draft held.',
          'The handbook and its summaries are no longer visible to employees. The workflow retires the packet until access is checked again.',
        ],
      };
      chapter('review', 4, 9, ...holds[scenario]);
    } else {
      if (scenario === 'lost' || scenario === 'outage') {
        chapter(
          'timeout',
          3,
          9,
          'No reply.',
          'Did it land?',
          'The receiver never acknowledged the notice. A second submission could duplicate work. The workflow looks up the original reference first.',
        );
      }
      if (scenario === 'outage') {
        chapter(
          'retry',
          3,
          10,
          'Nothing stored.',
          'Retry once.',
          'The lookup confirms that the first attempt never arrived. Only now can the workflow submit the same notice again.',
        );
      }
      const end = {
        lost: [
          'One notice.',
          'One record.',
          'The receiver stored the notice before the reply was lost. A lookup confirms the exact batch without sending it again.',
        ],
        mismatch: [
          'Wrong batch.',
          'Stop.',
          'There is a stored record, but the receipt names a different batch. The workflow quarantines the result for investigation.',
        ],
        outage: [
          'Two tries.',
          'One record.',
          'The second attempt returned a matching receipt. The original reference ties the retry to the same correction.',
        ],
        clean: [
          'First try.',
          'Verified.',
          'The receiver confirms the exact reference, event, rate card and headcount. No lookup or retry was necessary.',
        ],
      };
      chapter('result', 4, target.commands.length, ...end[scenario]);
    }
    return { scenario, trace, frames, result, download, review };
  }

  function locationFor(hash) {
    const [key, scene] = hash.replace(/^#/, '').split('/');
    const story = build(Object.hasOwn(engine.cases, key) ? key : 'lost');
    return {
      story,
      index: Math.max(
        0,
        story.frames.findIndex((f) => f.id === scene),
      ),
    };
  }
  return { build, locationFor };
})();
if (typeof module !== 'undefined') module.exports = Story;
