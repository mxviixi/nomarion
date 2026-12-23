import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const stages = ['preflight', 'testers', 'product-manager', 'architect', 'engineer', 'verifier', 'report'];
export const loopKind = run => run.loopKinds?.[run.loop - 1] || 'engineering';
const experienceStages = ['experience', 'product-manager', 'architect', 'experience-review', 'report'];
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
export const chicagoDate = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);
const write = (file, value) => {
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
export function validateArtifact(run, artifact) {
  if (loopKind(run) === 'experience' && !experienceStages.includes(run.stage)) throw new Error('Experience loop cannot execute engineering stages');
  if (artifact.stage !== run.stage) throw new Error(`Expected stage ${run.stage}`);
  if (!['pass', 'no_work', 'fail'].includes(artifact.status)) throw new Error('Invalid status');
  if (typeof artifact.summary !== 'string' || !artifact.summary.trim()) throw new Error('Summary required');
  if (!Array.isArray(artifact.evidence) || !artifact.evidence.length) throw new Error('Evidence required');
  if (artifact.candidate !== run.candidate) throw new Error('Artifact candidate does not match run');
  if (!artifact.payload || typeof artifact.payload !== 'object') throw new Error('Role payload required');
  if (['testers', 'experience'].includes(run.stage) && !Array.isArray(artifact.payload.findings)) throw new Error('Testers must provide findings');
  if (run.stage === 'product-manager' && !Array.isArray(artifact.payload.decisions)) throw new Error('PM decisions required');
  if (run.stage === 'architect' && !Array.isArray(artifact.payload.acceptanceCriteria)) throw new Error('Acceptance criteria required');
  if (['verifier', 'experience-review'].includes(run.stage) && !Array.isArray(artifact.payload.checks)) throw new Error('Verification checks required');
  if (['verifier', 'experience-review'].includes(run.stage) && artifact.status === 'pass' && (!artifact.payload.checks.length || artifact.payload.checks.some(check => check.required !== false && check.status !== 'pass'))) throw new Error('Every required verification check must pass');
  if (['preflight', 'testers', 'verifier', 'experience', 'experience-review'].includes(run.stage) && artifact.status === 'no_work') throw new Error('Testing stages require pass or fail');
  if (loopKind(run) === 'experience' && ['product-manager', 'architect'].includes(run.stage) && artifact.status !== 'fail' && artifact.payload.deferredToEngineering !== true) throw new Error('Experience feedback must be queued for a later engineering loop');
  if (run.stage === 'experience' && artifact.status === 'pass') {
    if (artifact.payload.method !== 'synthetic-user-experience') throw new Error('Label simulated user research explicitly');
    const sessions = artifact.payload.sessions;
    if (!Array.isArray(sessions) || sessions.length < 2 || new Set(sessions.map(s => s.persona)).size < 2) throw new Error('Two distinct user personas must attempt goals');
    for (const session of sessions) {
      if (!['web', 'native'].includes(session.surface) || !['completed', 'partial', 'abandoned', 'blocked'].includes(session.outcome)) throw new Error('Session surface/outcome required');
      for (const key of ['persona', 'goal', 'expectation', 'observation']) if (typeof session[key] !== 'string' || !session[key].trim()) throw new Error(`Session ${key} required`);
      if (!Array.isArray(session.steps) || !session.steps.length || !Array.isArray(session.evidence) || !session.evidence.length) throw new Error('Actual UI steps and evidence required');
    }
    if (new Set(sessions.filter(s => s.outcome !== 'blocked').map(s => s.persona)).size < 2) throw new Error('Two personas must perform actual user journeys');
    if (!['web', 'native'].every(surface => sessions.some(s => s.surface === surface))) throw new Error('Attempt web and native surfaces; record unavailable surface as blocked');
    for (const session of sessions.filter(s => s.outcome === 'blocked')) {
      if (!artifact.payload.findings.some(f => f.type === 'coverage_gap' && f.surface === session.surface)) throw new Error('Blocked surface needs an explicit coverage-gap finding');
    }
  }
}
export function transition(run, artifact) {
  validateArtifact(run, artifact);
  const next = structuredClone(run);
  if (artifact.status === 'fail') {
    if (run.stage === 'verifier' && run.corrections < 2) {
      next.stage = 'engineer';
      next.corrections++;
    } else {
      next.status = 'blocked';
      next.blocker = artifact.summary;
    }
    return next;
  }
  if (run.stage === 'verifier') {
    next.verifiedCandidate = run.candidate;
    if (run.loop < run.loops) {
      next.loop++;
      next.corrections = 0;
      next.stage = loopKind(next) === 'experience' ? 'experience' : 'testers';
    } else next.stage = 'report';
  } else if (run.stage === 'report') next.status = 'complete';
  else if (loopKind(run) === 'experience') next.stage = experienceStages[experienceStages.indexOf(run.stage) + 1];
  else next.stage = stages[stages.indexOf(run.stage) + 1];
  return next;
}

export function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const common = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const root = path.join(common, 'nomarion-agent-team');
  fs.mkdirSync(root, { recursive: true });
  const stateFile = path.join(root, 'state.json');
  const command = argv[0] || 'status';
  if (command === 'status') return fs.existsSync(stateFile) ? read(stateFile) : { root, runs: [], active: null };
  const lock = path.join(root, 'transaction.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx', 0o600); }
  catch { throw new Error(`State transaction locked: ${lock}. Inspect recorded PID; recover only after proving its process is gone.`); }
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  try {
    const state = fs.existsSync(stateFile) ? read(stateFile) : { version: 1, root, runs: [], active: null };
    const value = flag => argv[argv.indexOf(flag) + 1];
    if (command === 'reconcile') {
      const pending = state.runs.find(r => r.id === value('--run'));
      if (!pending || pending.status !== 'complete' || !argv.includes('--reason')) throw new Error('Completed --run and owner decision --reason required');
      const disposition = value('--disposition');
      if (!['rejected', 'superseded', 'integrated'].includes(disposition)) throw new Error('Disposition must be rejected, superseded or integrated');
      if (disposition === 'integrated') git(cwd, 'merge-base', '--is-ancestor', pending.verifiedCandidate, git(cwd, 'rev-parse', 'HEAD'));
      pending.disposition = disposition; pending.dispositionReason = value('--reason');
      write(stateFile, state); return pending;
    }
    if (command === 'start') {
      if (state.active) throw new Error('An unfinished run exists. Inspect status and explicitly resume it.');
      const kind = argv.includes('--pilot') ? 'pilot' : 'daily';
      const date = chicagoDate();
      if (kind === 'daily' && state.runs.some(r => r.kind === kind && r.date === date)) throw new Error('Daily run already exists; do not duplicate it.');
      const sourceDirty = Boolean(git(cwd, 'status', '--porcelain', '--untracked-files=no'));
      const base = git(cwd, 'rev-parse', 'HEAD');
      const pending = state.runs.filter(r => r.status === 'complete' && r.verifiedCandidate !== r.baseline && !r.integrated && !r.disposition);
      for (const r of pending) {
        try { git(cwd, 'merge-base', '--is-ancestor', r.verifiedCandidate, base); r.integrated = true; }
        catch { throw new Error(`Pending candidate ${r.verifiedCandidate} from ${r.id}; reconcile with owner before opening another candidate.`); }
      }
      const id = `${date}-${kind}-${randomUUID().slice(0, 8)}`;
      const directory = path.join(root, 'runs', id);
      // Keep served source outside .git: Vite correctly denies .git paths.
      const worktree = path.join(path.dirname(path.dirname(common)), '.nomarion-agent-worktrees', id);
      fs.mkdirSync(directory, { recursive: true });
      fs.mkdirSync(path.dirname(worktree), { recursive: true });
      git(cwd, 'worktree', 'add', '-b', `codex/agent-team-${id}`, worktree, base);
      const run = { id, date, kind, directory, worktree, sourceDirty, baseline: base, candidate: base, verifiedCandidate: base,
        loops: kind === 'pilot' ? 1 : 2, loopKinds: kind === 'pilot' ? ['engineering'] : ['engineering', 'experience'], loop: 1, stage: 'preflight', status: 'running', corrections: 0,
        startedAt: new Date().toISOString(), owner: randomUUID(), history: [] };
      state.runs.push(run); state.active = id;
      write(stateFile, state); return run;
    }
    const run = state.runs.find(r => r.id === state.active);
    if (!run) throw new Error('No active run');
    if (!argv.includes('--owner') || value('--owner') !== run.owner) throw new Error('Matching --owner token required');
    if (command === 'resume') {
      if (!argv.includes('--reason')) throw new Error('Document --reason after checking no other coordinator is running');
      run.status = 'running'; run.owner = randomUUID();
      run.resumedAt = new Date().toISOString(); run.resumeReason = value('--reason');
      if (chicagoDate(new Date(run.budgetStartedAt || run.startedAt)) !== chicagoDate()) run.budgetStartedAt = run.resumedAt;
    } else if (command === 'block') {
      if (!argv.includes('--reason')) throw new Error('--reason required');
      run.status = 'blocked'; run.blocker = value('--reason');
    } else if (command === 'advance') {
      if (run.status !== 'running') throw new Error('Resume blocked run first');
      const since = run.budgetStartedAt || run.startedAt;
      if (Date.now() - Date.parse(since) > 4 * 60 * 60 * 1000) throw new Error('Four-hour safeguard reached; block and report progress');
      if (!argv.includes('--artifact')) throw new Error('--artifact path required');
      const artifact = read(value('--artifact'));
      if (artifact.status !== 'fail' && run.stage !== 'engineer') {
        if (git(run.worktree, 'rev-parse', 'HEAD') !== run.candidate || git(run.worktree, 'status', '--porcelain', '--untracked-files=no')) throw new Error('Worktree changed since candidate was recorded');
      }
      // Only the engineer may move the candidate to a clean committed descendant.
      if (run.stage === 'engineer' && artifact.status === 'pass') {
        if (git(run.worktree, 'status', '--porcelain', '--untracked-files=no')) throw new Error('Commit candidate changes before engineering handoff');
        const head = git(run.worktree, 'rev-parse', 'HEAD');
        if (head !== artifact.candidate) throw new Error('Engineer artifact must identify worktree HEAD');
        git(run.worktree, 'merge-base', '--is-ancestor', run.verifiedCandidate, head);
        run.candidate = head;
      }
      const next = transition(run, artifact);
      const evidencePath = path.join(run.directory, `${String(run.history.length + 1).padStart(3, '0')}-loop-${run.loop}-${run.stage}.json`);
      write(evidencePath, artifact);
      next.history.push({ loop: run.loop, kind: loopKind(run), stage: run.stage, status: artifact.status, artifact: evidencePath, at: new Date().toISOString() });
      state.backlog ||= [];
      if (['testers', 'experience'].includes(run.stage)) {
        for (const finding of artifact.payload.findings) {
          if (!finding.id || !finding.summary || !finding.type) throw new Error('Finding id, summary and type required');
          const existing = state.backlog.find(item => item.id === finding.id);
          if (existing) existing.lastSeen = run.id;
          else state.backlog.push({ ...finding, sourceKind: loopKind(run), status: 'New', firstSeen: run.id, lastSeen: run.id });
        }
      }
      if (run.stage === 'product-manager') {
        for (const decision of artifact.payload.decisions) {
          const item = state.backlog.find(entry => entry.id === decision.findingId);
          if (!item || !['Product ready', 'Needs evidence', 'Deferred', 'Rejected'].includes(decision.status) || !decision.reason) throw new Error('PM decision needs known findingId, valid status and reason');
          item.status = decision.status; item.reason = decision.reason;
        }
        next.findingIds = artifact.payload.decisions.filter(item => item.status === 'Product ready').map(item => item.findingId);
      }
      const status = artifact.status === 'fail' ? 'Blocked' : {
        architect: 'Spec ready', engineer: 'Verifying', verifier: 'Ready for review',
      }[run.stage];
      if (status && artifact.status !== 'no_work') {
        for (const item of state.backlog.filter(entry => (next.findingIds || []).includes(entry.id))) {
          item.status = status; item.candidate = next.candidate; item.run = run.id;
        }
      }
      Object.assign(run, next);
      if (run.status === 'complete') { state.active = null; run.completedAt = new Date().toISOString(); }
    } else throw new Error('Use status, start [--pilot], advance, block, resume or reconcile');
    write(stateFile, state); return run;
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(main(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
