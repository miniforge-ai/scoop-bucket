import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { candidate, publish, verify } from './update.mjs';

const name = 'miniforge-windows-x86_64.zip';
const url = 'https://github.com/miniforge-ai/miniforge/releases/download/v2026.12.18.10/' + name;
const hash = createHash('sha256').update('payload').digest('hex');
const zip = { name, browser_download_url: url, state: 'uploaded', digest: 'sha256:' + hash };
const release = { tag_name: 'v2026.12.18.10', assets: [zip] };
const before = { version: '2026.12.18.9', bin: 'mf.cmd' };
const next = { ...before, version: '2026.12.18.10', url, hash };

test('only advance to a stable Windows release, preserving unrelated fields', () => {
  assert.deepEqual(candidate(before, release), next);
  assert.equal(candidate(next, release), undefined);
  assert.equal(candidate({ version: '2027.01.01.1' }, release), undefined);
  for (const skip of [{ assets: [] }, { draft: true }, { prerelease: true }]) {
    assert.equal(candidate(before, { ...release, ...skip }), undefined);
  }
  assert.throws(() => candidate(before, { ...release, tag_name: 'v1/other' }), /version/);
  assert.throws(() => candidate({ ...next, hash: 'changed' }, release), /changed/);
  for (const invalid of [{ digest: null }, { browser_download_url: 'https://example.org' }]) {
    assert.throws(() => candidate(before, { ...release, assets: [{ ...zip, ...invalid }] }), /asset/);
  }
});

test('both the checksum file and downloaded bytes must match GitHub', async () => {
  const response = (bytes, digest) => async path =>
    new Response(path === url ? bytes : digest + '  ' + name + '\r\n');
  await verify(next, response('payload', hash));
  await assert.rejects(verify(next, response('bad', hash)), /ZIP/);
  await assert.rejects(verify(next, response('payload', 'bad')), /checksum/);
  await assert.rejects(verify(next, async () => new Response('', { status: 404 })), /404/);
});

const encode = manifest => Buffer.from(JSON.stringify(manifest, null, 4) + '\n').toString('base64');

// A stand-in for GitHub: main holds one manifest, and a commit moves it.
function github(manifest, { signed = true, landed } = {}) {
  const files = { base: encode(manifest) };
  const inputs = [];
  let head = 'base';
  function call(path, data) {
    if (path === 'repos/owner/bucket/branches/main') return { commit: { sha: head } };
    if (path.includes('/contents/bucket/miniforge.json?ref=')) {
      // GitHub wraps the base64 it returns.
      return { content: files[path.split('?ref=')[1]].replace(/.{60}/g, '$&\n') };
    }
    assert.equal(path, 'graphql');
    const { input } = data.variables;
    inputs.push(input);
    if (input.expectedHeadOid !== head) throw Error('main moved');
    head = 'tip';
    files.tip = landed ?? input.fileChanges.additions[0].contents;
    return { data: { createCommitOnBranch: { commit: { oid: 'tip', signature: { isValid: signed } } } } };
  }
  return { call, inputs, move: () => { head = 'other'; } };
}

test('one signed commit puts a verified release on main, and a rerun does nothing', async () => {
  const { call, inputs } = github(before);
  const checked = [];
  const run = () => publish(release, 'owner/bucket', call, async found => checked.push(found));
  assert.deepEqual(await run(), { version: next.version, oid: 'tip' });
  assert.deepEqual(checked, [next]);
  assert.equal(inputs.length, 1);
  assert.deepEqual(inputs[0].branch, { repositoryNameWithOwner: 'owner/bucket', branchName: 'main' });
  assert.equal(inputs[0].expectedHeadOid, 'base');
  assert.deepEqual(inputs[0].fileChanges.additions, [{ path: 'bucket/miniforge.json', contents: encode(next) }]);
  assert.equal(await run(), undefined);
  assert.equal(inputs.length, 1);
});

test('nothing is committed when the download fails its check or main has moved', async () => {
  const bad = github(before);
  await assert.rejects(publish(release, 'owner/bucket', bad.call, async () => { throw Error('ZIP'); }), /ZIP/);
  assert.equal(bad.inputs.length, 0);
  const raced = github(before);
  await assert.rejects(publish(release, 'owner/bucket', raced.call, async () => raced.move()), /main moved/);
});

test('an unsigned commit or an unexpected manifest fails the run', async () => {
  const run = options => publish(release, 'owner/bucket', github(before, options).call, async () => {});
  await assert.rejects(run({ signed: false }), /signature/);
  await assert.rejects(run({ landed: encode(before) }), /Unexpected manifest/);
});

test('only the publish job on main can write, and pull requests get no secrets', async () => {
  const { readFile } = await import('node:fs/promises');
  const workflow = await readFile('.github/workflows/autoupdate.yml', 'utf8');
  const [tests, publishing] = workflow.split('\n  publish:');
  assert.doesNotMatch(tests, /secrets\.|: write/);
  assert.match(publishing, /github.event_name != 'pull_request' && github.ref == 'refs\/heads\/main'/);
  assert.match(publishing, /permissions:\s+contents: write\s+steps:/);
  assert.doesNotMatch(workflow, /secrets\./);
});
