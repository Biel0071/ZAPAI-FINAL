const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');
const argumentsByName = new Map();

for (const argument of process.argv.slice(2)) {
  const match = argument.match(/^--(ref|artifact)=(.+)$/);
  if (!match) {
    console.error(`Unsupported argument: ${argument}`);
    process.exit(2);
  }
  argumentsByName.set(match[1], match[2]);
}

const ref = argumentsByName.get('ref');
const artifact = argumentsByName.get('artifact');
const host = process.env.VPS_HOST;
const username = process.env.VPS_USERNAME;
const appRoot = process.env.ZAPAI_ROOT || '/opt/zapai';
const keyPath = process.env.VPS_SSH_KEY_PATH
  ? path.resolve(process.env.VPS_SSH_KEY_PATH)
  : null;

function fail(message) {
  console.error(`[deploy] ${message}`);
  process.exit(2);
}

if (!ref || !/^[0-9a-f]{40}$/i.test(ref)) {
  fail('Pass a full reviewed commit SHA with --ref=<sha>.');
}
if (!artifact || !fs.existsSync(artifact) || !fs.statSync(artifact).isFile()) {
  fail('Pass an existing frontend tar.gz with --artifact=<path>.');
}
if (!host || !/^[A-Za-z0-9.-]+$/.test(host)) {
  fail('Set VPS_HOST to the authorized VPS hostname or IP address.');
}
if (!username || !/^[A-Za-z0-9._-]+$/.test(username)) {
  fail('Set VPS_USERNAME to the authorized SSH account.');
}
if (!/^\/[A-Za-z0-9/_-]+$/.test(appRoot)) {
  fail('ZAPAI_ROOT must be an absolute path containing only letters, digits, /, _ or -.');
}
if (keyPath && !fs.existsSync(keyPath)) {
  fail('VPS_SSH_KEY_PATH does not point to an existing SSH key file.');
}

const gitCheck = spawnSync('git', ['cat-file', '-e', `${ref}^{commit}`], {
  cwd: projectRoot,
  stdio: 'ignore',
  windowsHide: true,
});
if (gitCheck.status !== 0) fail('The requested commit is not available in the local repository.');

const archiveCheck = spawnSync('tar', ['-tzf', path.resolve(artifact)], {
  cwd: projectRoot,
  encoding: 'utf8',
  windowsHide: true,
});
if (archiveCheck.status !== 0 || !archiveCheck.stdout.split(/\r?\n/).some(entry => entry.replace(/^\.\//, '') === 'index.html')) {
  fail('The frontend artifact must be a readable gzip tar containing index.html at its root.');
}

const sshOptions = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes'];
if (keyPath) sshOptions.push('-i', keyPath);
const target = `${username}@${host}`;
const remoteArtifact = `${appRoot}/releases/frontend-${ref}.tar.gz`;

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) {
    console.error(`[deploy] Could not start ${command}: ${result.error.message}`);
    process.exit(result.status || 1);
  }
  if (result.status !== 0) process.exit(result.status || 1);
}

run('ssh', [
  ...sshOptions,
  target,
  `mkdir -p '${appRoot}/releases' && cd '${appRoot}' && git fetch origin main`,
]);
run('scp', [
  ...sshOptions,
  path.resolve(artifact),
  `${target}:${remoteArtifact}`,
]);
run('ssh', [
  ...sshOptions,
  target,
  `cd '${appRoot}' && bash ops/deploy/auto-deploy.sh --ref=${ref} --artifact='${remoteArtifact}'`,
]);
