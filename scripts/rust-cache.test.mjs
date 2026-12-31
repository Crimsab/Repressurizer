import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { cacheKeys, limitTarget, pruneRegistry, pruneTarget } from './rust-cache.mjs';

const lock = (app, zbus) => `version = 4

[[package]]
name = "repressurizer"
version = "${app}"
dependencies = [
 "zbus",
]

[[package]]
name = "zbus"
version = "${zbus}"
source = "registry+https://github.com/rust-lang/crates.io-index"
`;
const manifest = (version, zbus = '5') => `[package]\nname = "repressurizer"\nversion = "${version}"\n\n[dependencies]\nzbus = { version = "${zbus}" }\n`;
const keys = (app, zbus, extra = {}) => cacheKeys({ name: 'macos', os: 'macOS', arch: 'X64', toolchain: '1.94.0', deploymentTarget: '11.0', lock: lock(app, zbus), manifests: [manifest(app)], ...extra });

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'rust-cache-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), 'x'.repeat(10));
  }
  return { root, has: file => existsSync(join(root, file)) };
}

test('a new app version reuses the same cache, also with Windows line endings', () => {
  assert.equal(keys('1.5.0', '5.19.1').key, keys('1.5.1', '5.19.1').key);
  assert.equal(keys('1.5.0', '5.19.1', { lock: lock('1.5.0', '5.19.1').replaceAll('\n', '\r\n') }).key, keys('1.5.0', '5.19.1').key);
});

test('a dependency change gets a new key but can start from the previous cache', () => {
  const before = keys('1.5.0', '5.19.1');
  const after = keys('1.5.0', '5.19.2');
  assert.notEqual(after.key, before.key);
  assert.ok(before.key.startsWith(after.prefix));
  assert.notEqual(keys('1.5.0', '5.19.1', { manifests: [manifest('1.5.0', '6')] }).key, before.key);
});

test('another compiler, macOS target or processor never shares artifacts', () => {
  const { prefix } = keys('1.5.0', '5.19.1');
  for (const extra of [{ toolchain: '1.95.0' }, { deploymentTarget: '12.0' }, { arch: 'ARM64' }]) {
    assert.notEqual(keys('1.5.0', '5.19.1', extra).prefix, prefix);
  }
});

test('pruning keeps dependencies for every architecture and drops the app and its bundles', t => {
  const { root, has } = fixture(t, [
    'CACHEDIR.TAG', '.rustc_info.json',
    'release/deps/libserde-1a.rlib', 'release/build/ring-2b/output', 'release/.fingerprint/serde-1a/lib',
    'aarch64-apple-darwin/release/deps/libtauri-3c.rlib', 'aarch64-apple-darwin/release/deps/librepressurizer_lib-4d.rlib',
    'aarch64-apple-darwin/release/deps/repressurizer_mcp-5e.d', 'aarch64-apple-darwin/release/.fingerprint/repressurizer-integration-6f/lib',
    'aarch64-apple-darwin/release/repressurizer', 'aarch64-apple-darwin/release/incremental/a/b',
    'universal-apple-darwin/release/bundle/dmg/app.dmg', 'universal-apple-darwin/release/repressurizer',
  ]);
  pruneTarget(root);
  for (const kept of ['CACHEDIR.TAG', 'release/deps/libserde-1a.rlib', 'release/build/ring-2b/output', 'release/.fingerprint/serde-1a/lib', 'aarch64-apple-darwin/release/deps/libtauri-3c.rlib']) assert.ok(has(kept), kept);
  for (const gone of ['.rustc_info.json', 'aarch64-apple-darwin/release/deps/librepressurizer_lib-4d.rlib', 'aarch64-apple-darwin/release/deps/repressurizer_mcp-5e.d', 'aarch64-apple-darwin/release/.fingerprint/repressurizer-integration-6f', 'aarch64-apple-darwin/release/repressurizer', 'aarch64-apple-darwin/release/incremental', 'universal-apple-darwin']) assert.ok(!has(gone), gone);
});

test('pruning keeps only the downloads in Cargo.lock and the sources of -sys crates', t => {
  const { root, has } = fixture(t, ['cache/i/zbus-5.19.1.crate', 'cache/i/zbus-5.19.0.crate', 'src/i/zbus-5.19.1/a', 'src/i/aws-lc-sys-0.47.0/a', 'src/i/aws-lc-sys-0.46.0/a']);
  pruneRegistry(root, `${lock('1.5.0', '5.19.1')}\n[[package]]\nname = "aws-lc-sys"\nversion = "0.47.0"\n`);
  assert.ok(has('cache/i/zbus-5.19.1.crate') && has('src/i/aws-lc-sys-0.47.0'));
  assert.ok(!has('cache/i/zbus-5.19.0.crate') && !has('src/i/zbus-5.19.1') && !has('src/i/aws-lc-sys-0.46.0'));
});

test('an oversized cache starts clean, a normal one is left alone', t => {
  const { root, has } = fixture(t, ['target/a', 'target/b']);
  assert.deepEqual(limitTarget(join(root, 'target'), 20), { size: 20, cleared: false });
  assert.deepEqual(limitTarget(join(root, 'target'), 19), { size: 20, cleared: true });
  assert.ok(!has('target'));
});
