import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, follow, MAX_ATTEMPTS } from './retry-unassigned-run.mjs';

const repository = 'Crimsab/Repressurizer';
const sha = 'a'.repeat(40);
const unassigned = { name: 'macOS app check', conclusion: 'cancelled', annotations: ['The job was not acquired by Runner of type hosted even after multiple attempts'] };
const passed = { name: 'Web checks', conclusion: 'success', annotations: [] };
const run = (patch = {}) => ({ name: 'CI', status: 'completed', conclusion: 'cancelled', run_attempt: 1, head_sha: sha, head_branch: 'main', event: 'push', head_repository: { full_name: repository }, ...patch });
const action = (runPatch, jobs = [passed, unassigned], tip = sha) => decide({ run: run(runPatch), jobs, tip }).action;

test('retry when no machine took the job', () => assert.equal(action(), 'retry'));
test('keep a real failure red', () => assert.equal(action({ conclusion: 'failure' }, [{ name: 'Rust app check', conclusion: 'failure', annotations: ['Process completed with exit code 1.'] }]), 'stop'));
test('keep a real failure red next to a missing runner', () => assert.equal(action({}, [unassigned, { name: 'Web checks', conclusion: 'failure', annotations: [] }]), 'stop'));
test('do not revive a cancelled or timed out job', () => assert.equal(action({}, [{ name: 'macOS app check', conclusion: 'cancelled', annotations: ['The operation was canceled.'] }]), 'stop'));
test('leave outdated or deleted CI branches alone', () => {
  assert.equal(action({}, [unassigned], 'b'.repeat(40)), 'stop');
  assert.equal(action({}, [unassigned], null), 'stop');
  assert.equal(action({ name: 'macOS' }, [unassigned], 'b'.repeat(40)), 'stop');
});
test('retry a release after main moved on', () => assert.equal(action({ name: 'Release' }, [unassigned], 'b'.repeat(40)), 'retry'));
test('retry only the Mac when Windows and Linux are already published', () => assert.equal(action({ name: 'Release' }, [passed, unassigned, { name: 'Add macOS to the release', conclusion: 'skipped', annotations: [] }]), 'retry'));
test('a retried macOS run never starts a release', async () => {
  const { calls } = await simulate([run({ name: 'macOS' }), run({ name: 'macOS', run_attempt: 2, conclusion: 'success' })]);
  assert.deepEqual(calls, ['rerun']);
});
test('stop at the attempt limit', () => assert.equal(action({ run_attempt: MAX_ATTEMPTS }), 'stop'));

async function simulate(states, tip = sha) {
  const calls = [];
  let clock = 0;
  const result = await follow({
    repository, log: () => {}, now: () => clock, pause: async ms => { clock += ms; },
    api: {
      run: () => states.length > 1 ? states.shift() : states[0],
      jobs: () => [passed, unassigned], tip: () => tip,
      rerun: () => calls.push('rerun'), startRelease: () => calls.push('release'),
    },
  });
  return { calls, result };
}

test('retry main until it passes, then start the release once', async () => {
  const { calls } = await simulate([run(), run(), run({ run_attempt: 2, status: 'queued', conclusion: null }), run({ run_attempt: 2 }), run({ run_attempt: 3, conclusion: 'success' })]);
  assert.deepEqual(calls, ['rerun', 'rerun', 'release']);
});
test('never start a release from a pull request', async () => {
  const pr = { event: 'pull_request', head_branch: 'feature' };
  const { calls } = await simulate([run(pr), run({ ...pr, run_attempt: 2, conclusion: 'success' })]);
  assert.deepEqual(calls, ['rerun']);
});
test('a run that passed without a retry is left to Tag Release', async () => assert.deepEqual((await simulate([run({ conclusion: 'success' })])).calls, []));
