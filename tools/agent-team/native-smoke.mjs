#!/usr/bin/env node
// Simulator-only: builds the fictional demo and records XCTest evidence locally.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const run = resolve(root, '.agent-team/native', new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(run, { recursive: true });
function execute(command, args, log) {
  const fd = openSync(resolve(run, log), 'w');
  const result = spawnSync(command, args, { cwd: root, stdio: ['ignore', fd, fd], timeout: 20 * 60 * 1000 });
  closeSync(fd);
  if (result.status !== 0) throw new Error(`${command} failed; see ${resolve(run, log)} (${result.error?.message ?? result.status})`);
}
const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim();
const source = { commit: git(['rev-parse', 'HEAD']), trackedChanges: git(['status', '--short', '--untracked-files=no']) };
let status = 'failed';
try {
  const devicesResult = spawnSync('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], { encoding: 'utf8' });
  if (devicesResult.status !== 0) throw new Error('Xcode and an available iOS Simulator runtime are required');
  const devices = Object.entries(JSON.parse(devicesResult.stdout).devices)
    .filter(([runtime]) => runtime.includes('iOS'))
    .flatMap(([, entries]) => entries)
    .filter(device => device.isAvailable && device.name.startsWith('iPhone'));
  const device = process.env.NOMARION_SIMULATOR_UDID
    ? devices.find(entry => entry.udid === process.env.NOMARION_SIMULATOR_UDID)
    : devices.find(entry => entry.name === 'iPhone 17') ?? devices[0];
  if (!device) throw new Error('No matching available iPhone Simulator; physical devices are never selected');
  execute('npm', ['run', 'ios:sync'], 'sync.log');
  execute('xcodebuild', [
    '-project', 'ios/App/App.xcodeproj', '-scheme', 'AgentSmoke', '-configuration', 'Debug',
    '-destination', `platform=iOS Simulator,id=${device.udid}`,
    '-parallel-testing-enabled', 'NO',
    '-derivedDataPath', resolve(root, '.agent-team/native-derived'),
    '-resultBundlePath', resolve(run, 'smoke.xcresult'),
    'CODE_SIGNING_ALLOWED=NO', 'test',
  ], 'xcodebuild.log');
  status = 'passed';
  console.log(`Native smoke passed: ${run}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  writeFileSync(resolve(run, 'result.json'), JSON.stringify({ status, source, completedAt: new Date().toISOString(), scope: 'fictional local demo; Simulator only', evidence: run }, null, 2) + '\n');
}
