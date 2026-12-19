import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { candidate, propose, verify } from './update.mjs';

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

test('sign one manifest commit, recover a lost response and never duplicate the PR', () => {
  const writes = [];
  let contents;
  let verified = true;
  const branch = 'autoupdate/miniforge-' + next.version;
  function call(path, data, token) {
    assert.equal(token, path.endsWith('/pulls') ? 'test-only' : undefined);
    if (data) writes.push(path);
    if (path.endsWith('/branches/main')) return { commit: { sha: 'base' } };
    if (path.includes('/matching-refs/')) return contents
      ? [{ ref: 'refs/heads/' + branch, object: { sha: 'tip' } }] : [];
    if (path.endsWith('/git/refs')) return assert.equal(data.ref, 'refs/heads/' + branch);
    if (path === 'graphql') {
      const input = data.variables.input;
      assert.equal(input.expectedHeadOid, 'base');
      assert.equal(input.branch.branchName, branch);
      assert.equal(input.fileChanges.additions[0].path, 'bucket/miniforge.json');
      contents = input.fileChanges.additions[0].contents;
      assert.deepEqual(JSON.parse(Buffer.from(contents, 'base64').toString()), next);
      return { data: { createCommitOnBranch: { commit: { oid: 'tip', signature: { isValid: true } } } } };
    }
    if (path.includes('/compare/')) return {
      total_commits: 1, files: [{ filename: 'bucket/miniforge.json', status: 'modified' }],
      commits: [{ commit: { verification: { verified } } }]
    };
    if (path.includes('/contents/')) return { content: contents };
    if (path.includes('/pulls?')) return writes.length === 3 ? [{}] : [];
    assert.equal(path, 'repos/owner/bucket/pulls');
    assert.equal(data.base, 'main');
    assert.equal(data.head, branch);
    throw Error('lost response');
  }
  const run = () => propose(next, 'owner/bucket', 'base', call, 'test-only');
  assert.equal(propose(next, 'owner/bucket', 'base', call),
    'https://github.com/owner/bucket/compare/main...' + branch + '?expand=1');
  assert.deepEqual(writes, ['repos/owner/bucket/git/refs', 'graphql']);
  assert.throws(run, /lost response/);
  run();
  assert.deepEqual(writes, ['repos/owner/bucket/git/refs', 'graphql', 'repos/owner/bucket/pulls']);
  verified = false;
  assert.throws(run, /signature/);
  assert.throws(() => propose(next, 'owner/bucket', 'stale', call), /Stale/);
});

test('only the main proposal job can mint a bucket-scoped PR token', async () => {
  const { readFile } = await import('node:fs/promises');
  const workflow = await readFile('.github/workflows/autoupdate.yml', 'utf8');
  const [tests, proposal] = workflow.split('\n  propose:');
  assert.doesNotMatch(tests, /secrets\.|: write/);
  assert.match(proposal, /github.event_name != 'pull_request' && github.ref == 'refs\/heads\/main'/);
  assert.match(proposal, /if: vars.SCOOP_PR_APP_CLIENT_ID != ''/);
  assert.match(proposal, /owner: miniforge-ai\s+repositories: scoop-bucket\s+permission-pull-requests: write/);
  assert.doesNotMatch(proposal, /permission-contents:|secrets\.SCOOP_PR_TOKEN/);
  assert.match(proposal, /SCOOP_PR_APP_TOKEN: \$\{\{ steps\.pr-app\.outputs\.token \}\}/);
});
