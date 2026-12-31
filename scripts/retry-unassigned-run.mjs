import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_ATTEMPTS = 6;
const UNASSIGNED = /not acquired by Runner/i;
const PASSING = ['success', 'skipped', 'neutral'];

/**
 * Retries a run only when GitHub never gave its failed jobs a machine.
 * A job that ran and failed is a real result and must stay red.
 */
export function decide({ run, jobs, tip }) {
  if (run.status !== 'completed') return { action: 'wait', reason: `run is ${run.status}` };
  if (run.conclusion === 'success') return { action: 'done', reason: 'run passed' };
  const failed = jobs.filter(job => !PASSING.includes(job.conclusion));
  if (failed.length === 0) return { action: 'stop', reason: 'no failed job found' };
  const ran = failed.filter(job => !job.annotations.some(message => UNASSIGNED.test(message)));
  if (ran.length > 0) return { action: 'stop', reason: `real result, not a missing runner: ${ran.map(job => job.name).join(', ')}` };
  // Rerunning an outdated commit would cancel or delay the checks of the newer one.
  if (['CI', 'macOS'].includes(run.name) && tip !== run.head_sha) return { action: 'stop', reason: 'a newer commit replaced this one' };
  if (run.run_attempt >= MAX_ATTEMPTS) return { action: 'stop', reason: `no runner after ${run.run_attempt} attempts` };
  return { action: 'retry', reason: `no runner for: ${failed.map(job => job.name).join(', ')}` };
}

/** GitHub may not announce a run restarted with the workflow token, so the release step is started explicitly. */
export function shouldStartRelease({ run, retried, repository, tip }) {
  return retried && run.name === 'CI' && run.conclusion === 'success' &&
    run.head_branch === 'main' && ['push', 'workflow_dispatch'].includes(run.event) &&
    run.head_repository?.full_name === repository && tip === run.head_sha;
}

export async function follow({ repository, api, pause = sleep, now = Date.now, log = console.log, budgetMs = 330 * 60_000 }) {
  const deadline = now() + budgetMs;
  let retriedAttempt = 0;
  while (now() < deadline) {
    const run = await api.run();
    // Right after a rerun request GitHub can still report the previous attempt.
    if (run.run_attempt <= retriedAttempt) { await pause(15_000); continue; }
    const completed = run.status === 'completed';
    const jobs = completed && run.conclusion !== 'success' ? await api.jobs(run) : [];
    const tip = completed ? await api.tip(run) : null;
    const decision = decide({ run, jobs, tip });
    if (decision.action === 'wait') { await pause(60_000); continue; }
    log(`Attempt ${run.run_attempt}: ${decision.action} (${decision.reason})`);
    if (decision.action === 'retry') {
      await api.rerun();
      retriedAttempt = run.run_attempt;
      continue;
    }
    if (shouldStartRelease({ run, retried: retriedAttempt > 0, repository, tip })) {
      log('Starting Tag Release');
      await api.startRelease();
    }
    return decision;
  }
  throw new Error('Gave up waiting for the retried run');
}

function gh(...args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`gh ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

export function githubApi(repository, runId) {
  const base = `repos/${repository}`;
  return {
    run: () => JSON.parse(gh('api', `${base}/actions/runs/${runId}`)),
    jobs: run => gh('api', '--paginate', '--jq', '.jobs[] | {id, name, conclusion}', `${base}/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`)
      .split('\n').filter(Boolean).map(line => JSON.parse(line))
      .map(job => PASSING.includes(job.conclusion) ? { ...job, annotations: [] } : {
        ...job,
        annotations: JSON.parse(gh('api', `${base}/check-runs/${job.id}/annotations`)).map(item => item.message ?? ''),
      }),
    tip: run => {
      if (!run.head_repository || !run.head_branch) return null;
      const branch = run.head_branch.split('/').map(encodeURIComponent).join('/');
      try {
        return JSON.parse(gh('api', `repos/${run.head_repository.full_name}/git/ref/heads/${branch}`)).object.sha;
      } catch (error) {
        if (/HTTP 404/.test(error.message)) return null;
        throw error;
      }
    },
    rerun: () => gh('run', 'rerun', String(runId), '--repo', repository, '--failed'),
    startRelease: () => gh('workflow', 'run', 'tag-release.yml', '--repo', repository, '--ref', 'main'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { REPOSITORY: repository, RUN_ID: runId } = process.env;
  if (!repository || !/^\d+$/.test(runId ?? '')) throw new Error('REPOSITORY and a numeric RUN_ID are required');
  await follow({ repository, api: githubApi(repository, runId) });
}
