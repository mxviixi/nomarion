import test from 'node:test';
import assert from 'node:assert/strict';
import { chicagoDate, transition, main } from './state.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const run = { stage: 'preflight', status: 'running', loop: 1, loops: 2, corrections: 0, candidate: 'abc' };
const sessions = ['web', 'native'].map((surface, index) => ({ persona: `Fictional persona ${index}`, surface, goal: 'Remember a shopping item', outcome: 'completed', steps: ['Opened app', 'Created a fictional note'], expectation: 'Find somewhere to save a reminder', observation: 'Found Notes and saved a reminder', evidence: ['Synthetic state-machine test fixture, not app evidence'] }));
const artifact = (stage, status = 'pass') => ({ stage, status, candidate: 'abc', summary: 'Observed result', evidence: ['local evidence'], payload: { findings: [], decisions: [], acceptanceCriteria: [], checks: [{ status: 'pass' }], sessions, method: 'synthetic-user-experience', deferredToEngineering: true } });
test('legacy runs retain their recorded engineering loops', () => {
  let current = structuredClone(run); const visits = [];
  while (current.status !== 'complete') { visits.push(`${current.loop}:${current.stage}`); current = transition(current, artifact(current.stage)); }
  assert.deepEqual(visits, ['1:preflight', '1:testers', '1:product-manager', '1:architect', '1:engineer', '1:verifier', '2:testers', '2:product-manager', '2:architect', '2:engineer', '2:verifier', '2:report']);
});
test('one-time pilot completes after one loop', () => {
  assert.equal(transition({ ...run, stage: 'verifier', loops: 1 }, artifact('verifier')).stage, 'report');
});
test('daily run has exactly one engineering loop followed by one experience loop', () => {
  let current = { ...run, loops: 2, loopKinds: ['engineering', 'experience'] };
  const visits = [];
  while (current.status !== 'complete') { visits.push(`${current.loop}:${current.stage}`); current = transition(current, artifact(current.stage)); }
  assert.deepEqual(visits.slice(-5), ['2:experience', '2:product-manager', '2:architect', '2:experience-review', '2:report']);
  assert.equal(visits.filter(v => v.endsWith(':engineer')).length, 1);
  assert.equal(visits.length, 11);
  assert.equal(current.loop, 2);
  assert.equal(current.verifiedCandidate, 'abc');
});
test('experience requires actual goal sessions and honest surface gaps, not a test-suite summary', () => {
  const experience = { ...run, stage: 'experience', loop: 2, loops: 2, loopKinds: ['engineering', 'experience'] };
  assert.throws(() => transition(experience, { ...artifact('experience'), payload: { findings: [] } }), /simulated user research/);
  assert.throws(() => transition(experience, { ...artifact('experience'), payload: { method: 'synthetic-user-experience', findings: [] } }), /personas/);
  const blocked = sessions.map(s => ({ ...s, outcome: 'blocked' }));
  assert.throws(() => transition(experience, { ...artifact('experience'), payload: { ...artifact('experience').payload, sessions: blocked } }), /actual user journeys/);
  const partial = [sessions[0], { ...sessions[1], outcome: 'blocked' }, { ...sessions[1], surface: 'web' }];
  assert.throws(() => transition(experience, { ...artifact('experience'), payload: { ...artifact('experience').payload, sessions: partial } }), /coverage-gap/);
  assert.equal(transition(experience, { ...artifact('experience'), payload: { ...artifact('experience').payload, sessions: partial, findings: [{ type: 'coverage_gap', surface: 'native' }] } }).stage, 'product-manager');
  assert.equal(transition({ ...experience, stage: 'experience-review' }, artifact('experience-review', 'fail')).status, 'blocked');
  assert.throws(() => transition({ ...experience, stage: 'engineer' }, artifact('engineer')), /cannot execute/);
  assert.throws(() => transition({ ...experience, stage: 'product-manager' }, { ...artifact('product-manager'), payload: { decisions: [] } }), /queued/);
});
test('failed verifier permits two corrections then blocks without promoting candidate', () => {
  const failed = artifact('verifier', 'fail');
  assert.equal(transition({ ...run, stage: 'verifier' }, failed).stage, 'engineer');
  assert.equal(transition({ ...run, stage: 'verifier', corrections: 2 }, failed).status, 'blocked');
});
test('rejects stale candidates, skipped stages, empty evidence and fake testing skips', () => {
  assert.throws(() => transition(run, artifact('engineer')));
  assert.throws(() => transition(run, { ...artifact('preflight'), candidate: 'old' }));
  assert.throws(() => transition(run, { ...artifact('preflight'), evidence: [] }));
  assert.throws(() => transition(run, artifact('preflight', 'no_work')));
  assert.throws(() => transition({ ...run, stage: 'verifier' }, { ...artifact('verifier'), payload: { checks: [{ status: 'untested' }] } }));
});
test('local day remains Chicago day across UTC and daylight saving', () => {
  assert.equal(chicagoDate(new Date('2026-09-28T02:00:00Z')), '2026-09-27');
  assert.equal(chicagoDate(new Date('2026-12-28T05:00:00Z')), '2026-12-27');
});
test('durable run rejects overlap, stale ownership and duplicate daily kickoff', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomarion-state-test-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'State test');
  fs.writeFileSync(path.join(dir, 'fixture.txt'), 'fictional\n'); git('add', 'fixture.txt'); git('commit', '-m', 'fixture');
  let current = main(['start'], dir);
  assert.throws(() => main(['start'], dir), /unfinished/);
  assert.throws(() => main(['block', '--owner', 'wrong', '--reason', 'test'], dir), /token/);
  const oldOwner = current.owner;
  main(['block', '--owner', oldOwner, '--reason', 'synthetic interruption'], dir);
  current = main(['resume', '--owner', oldOwner, '--reason', 'test coordinator is stopped'], dir);
  assert.notEqual(current.owner, oldOwner);
  assert.throws(() => main(['block', '--owner', oldOwner, '--reason', 'stale'], dir), /token/);
  while (current.status !== 'complete') {
    const file = path.join(dir, 'artifact.json');
    const receipt = { ...artifact(current.stage), candidate: current.candidate };
    if (current.stage === 'experience') receipt.payload.findings = [{ id: 'UX-REMINDER', summary: 'Synthetic discovery friction', type: 'usability_hypothesis' }];
    if (current.loop === 2 && current.stage === 'product-manager') receipt.payload.decisions = [{ findingId: 'UX-REMINDER', status: 'Product ready', reason: 'Queue for next engineering loop' }];
    fs.writeFileSync(file, JSON.stringify(receipt));
    current = main(['advance', '--owner', current.owner, '--artifact', file], dir);
  }
  assert.equal(main(['status'], dir).runs[0].history.length, 11);
  assert.equal(main(['status'], dir).backlog[0].status, 'Spec ready');
  assert.equal(main(['status'], dir).backlog[0].sourceKind, 'experience');
  assert.equal(current.verifiedCandidate, current.baseline);
  assert.throws(() => main(['start'], dir), /already exists/);
  const lock = path.join(main(['status'], dir).root, 'transaction.lock');
  fs.writeFileSync(lock, 'synthetic test lock');
  assert.throws(() => main(['start', '--pilot'], dir), /locked/);
  // Temporary fixtures remain available for inspection; no user files removed.
});
test('engineer hands off a committed candidate and pending review prevents duplicate fixes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomarion-candidate-test-'));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git(dir, 'init'); git(dir, 'config', 'user.email', 'test@example.invalid'); git(dir, 'config', 'user.name', 'Candidate test');
  fs.writeFileSync(path.join(dir, 'fixture.txt'), 'original\n'); git(dir, 'add', 'fixture.txt'); git(dir, 'commit', '-m', 'fixture');
  let current = main(['start', '--pilot'], dir);
  while (current.status !== 'complete') {
    let candidate = current.candidate;
    if (current.stage === 'engineer') {
      fs.writeFileSync(path.join(current.worktree, 'fixture.txt'), 'verified fictional correction\n');
      git(current.worktree, 'add', 'fixture.txt'); git(current.worktree, 'commit', '-m', 'synthetic correction');
      candidate = git(current.worktree, 'rev-parse', 'HEAD');
    }
    const file = path.join(dir, 'artifact.json');
    fs.writeFileSync(file, JSON.stringify({ ...artifact(current.stage), candidate }));
    current = main(['advance', '--owner', current.owner, '--artifact', file], dir);
  }
  assert.notEqual(current.verifiedCandidate, current.baseline);
  assert.throws(() => main(['start', '--pilot'], dir), /Pending candidate/);
  assert.throws(() => main(['reconcile', '--run', current.id, '--disposition', 'integrated', '--reason', 'not actually merged'], dir));
  const decision = main(['reconcile', '--run', current.id, '--disposition', 'rejected', '--reason', 'synthetic owner rejects fixture'], dir);
  assert.equal(decision.disposition, 'rejected');
});
