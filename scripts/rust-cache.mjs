import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Keeps compiled Rust dependencies between CI runs.
 * Swatinem/rust-cache deletes every artifact older than a week as soon as Cargo.lock changes, even when it is
 * still valid, so one dependency update rebuilt all of them. Cargo already detects what is out of date.
 */
const OWN_CRATE = /^(lib)?repressurizer([-_.]|$)/;
const PROFILE_CONTENT = ['deps', '.fingerprint', 'build'];

/** Our own version changes with every release and must not count as a dependency change. */
export function normalizeLock(text) {
  return text.replace(/\r\n/g, '\n').split(/\n(?=\[\[package\]\])/)
    .map(block => /^source = /m.test(block) ? block : block.replace(/^(\[\[package\]\]\nname = .*\n)version = .*\n/, '$1'))
    .join('\n');
}

export function normalizeManifest(text) {
  return text.replace(/\r\n/g, '\n').replace(/(^\[package\]\n(?:(?!\[).*\n)*?)version = .*\n/m, '$1');
}

const hash = parts => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);

export function cacheKeys({ name, os, arch, toolchain, deploymentTarget = '', lock, manifests }) {
  // A different compiler or macOS target invalidates everything, so those never share a restore prefix.
  const prefix = `cargo-${name}-${os}-${arch}-${hash([toolchain.replace(/\r\n/g, '\n'), deploymentTarget])}-`;
  return { prefix, key: prefix + hash([normalizeLock(lock), ...manifests.map(normalizeManifest)]) };
}

const remove = path => rmSync(path, { recursive: true, force: true });
const isProfile = path => PROFILE_CONTENT.some(name => existsSync(join(path, name)));

/** Leaves only compiled third-party crates: the app is rebuilt every time and bundles are large. */
export function pruneTarget(target) {
  if (!existsSync(target)) return;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const path = join(target, entry.name);
    if (!entry.isDirectory()) {
      if (entry.name !== 'CACHEDIR.TAG') remove(path);
    } else if (isProfile(path)) {
      for (const item of readdirSync(path)) {
        if (!PROFILE_CONTENT.includes(item)) remove(join(path, item));
        else for (const artifact of readdirSync(join(path, item))) if (OWN_CRATE.test(artifact)) remove(join(path, item, artifact));
      }
    } else if (readdirSync(path).some(child => isProfile(join(path, child)))) {
      pruneTarget(path);
    } else {
      remove(path);
    }
  }
}

/** Drops downloads that Cargo.lock no longer uses, and sources that Cargo can unpack again. */
export function pruneRegistry(registry, lock) {
  const used = new Set([...lock.replace(/\r\n/g, '\n').matchAll(/^name = "(.+)"\nversion = "(.+)"$/gm)].map(match => `${match[1]}-${match[2]}`));
  for (const [folder, keep] of [
    ['cache', name => used.has(name.replace(/\.crate$/, ''))],
    // Build scripts of -sys crates compare file times, so unpacking their sources again would rebuild them.
    ['src', name => used.has(name) && /-sys-\d/.test(name)],
  ]) {
    const root = join(registry, folder);
    if (!existsSync(root)) continue;
    for (const index of readdirSync(root)) {
      for (const name of readdirSync(join(root, index))) if (!keep(name)) remove(join(root, index, name));
    }
  }
}

export function directorySize(path) {
  let total = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) total += directorySize(child);
    else if (entry.isFile()) total += statSync(child).size;
  }
  return total;
}

/** Dependency updates leave the previous artifacts behind; past the limit it is cheaper to start clean once. */
export function limitTarget(target, maxBytes) {
  if (!existsSync(target)) return { size: 0, cleared: false };
  const size = directorySize(target);
  if (size > maxBytes) remove(target);
  return { size, cleared: size > maxBytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const read = path => readFileSync(path, 'utf8');
  const target = 'src-tauri/target';
  const command = process.argv[2];
  if (command === 'key') {
    const { CACHE_NAME, RUNNER_OS, RUNNER_ARCH, MACOSX_DEPLOYMENT_TARGET, GITHUB_OUTPUT } = process.env;
    if (!CACHE_NAME || !RUNNER_OS || !RUNNER_ARCH || !GITHUB_OUTPUT) throw new Error('CACHE_NAME and the GitHub runner environment are required');
    const keys = cacheKeys({
      name: CACHE_NAME, os: RUNNER_OS, arch: RUNNER_ARCH,
      toolchain: read('rust-toolchain.toml'), deploymentTarget: MACOSX_DEPLOYMENT_TARGET,
      lock: read('src-tauri/Cargo.lock'), manifests: [read('src-tauri/Cargo.toml'), read('packages/rust/Cargo.toml')],
    });
    appendFileSync(GITHUB_OUTPUT, `key=${keys.key}\nprefix=${keys.prefix}\n`);
    console.log(keys.key);
  } else if (command === 'limit') {
    const limit = Number(process.argv[3]);
    if (!(limit > 0)) throw new Error('A limit in GB is required');
    const { size, cleared } = limitTarget(target, limit * 1e9);
    console.log(`Restored artifacts: ${(size / 1e9).toFixed(2)} GB${cleared ? `, over ${limit} GB: starting clean` : ''}`);
  } else if (command === 'prune') {
    pruneTarget(target);
    pruneRegistry(join(process.env.CARGO_HOME || join(homedir(), '.cargo'), 'registry'), read('src-tauri/Cargo.lock'));
    if (existsSync(target)) console.log(`Artifacts to save: ${(directorySize(target) / 1e9).toFixed(2)} GB`);
  } else {
    throw new Error('Usage: node scripts/rust-cache.mjs key|limit GB|prune');
  }
}
