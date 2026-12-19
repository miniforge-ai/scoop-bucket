// Only the release metadata from the upstream repository selects a version.
// A dispatch is a wake-up signal, never a download URL or shell command.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const file = 'bucket/miniforge.json';
const asset = 'miniforge-windows-x86_64.zip';
const upstream = 'miniforge-ai/miniforge';
const mutation = `mutation($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid signature { isValid } } }
}`;

export function candidate(manifest, release) {
  if (release.draft || release.prerelease) return;
  const match = /^v(\d{4}\.\d{2}\.\d{2}\.\d+)$/.exec(release.tag_name);
  if (!match) throw Error('Invalid release version');
  const version = match[1];
  const order = version.localeCompare(manifest.version, 'en', { numeric: true });
  if (order < 0) return;
  const zip = release.assets.find(a => a.name === asset && a.state === 'uploaded');
  if (!zip) return; // Windows is optional on a green release.
  const url = `https://github.com/${upstream}/releases/download/v${version}/${asset}`;
  if (zip.browser_download_url !== url || !/^sha256:[a-f0-9]{64}$/.test(zip.digest)) {
    throw Error('Unexpected Windows asset URL or digest');
  }
  const hash = zip.digest.slice(7);
  if (order === 0) {
    if (manifest.hash !== hash || manifest.url !== url) throw Error('Published asset changed');
    return;
  }
  return { ...manifest, version, url, hash };
}

export async function verify({ url, hash }, download = fetch) {
  async function get(path) {
    const res = await download(path, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw Error(`HTTP ${res.status} downloading ${path}`);
    return res;
  }
  const checksum = (await (await get(url + '.sha256')).text()).trim();
  if (checksum !== hash + '  ' + asset) throw Error('Invalid release checksum');
  const bytes = await (await get(url)).arrayBuffer();
  if (createHash('sha256').update(Buffer.from(bytes)).digest('hex') !== hash) {
    throw Error('Downloaded ZIP does not match the release');
  }
}

function api(path, data, token = process.env.GH_TOKEN) {
  const args = data ? ['--input', '-'] : [];
  return JSON.parse(execFileSync('gh', ['api', path, ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GH_TOKEN: token },
    input: JSON.stringify(data), encoding: 'utf8', timeout: 30000
  }));
}

export function propose(next, repo, base, call = api, prToken = '') {
  const root = 'repos/' + repo;
  const branch = 'autoupdate/miniforge-' + next.version;
  const title = 'chore(scoop): update Miniforge to ' + next.version;
  const contents = Buffer.from(JSON.stringify(next, null, 4) + '\n').toString('base64');
  if (call(root + '/branches/main').commit.sha !== base) throw Error('Stale main checkout');
  const ref = 'heads/' + branch;
  const existing = call(root + '/git/matching-refs/' + ref).find(r => r.ref === 'refs/' + ref);
  if (!existing) call(root + '/git/refs', { ref: 'refs/' + ref, sha: base });

  // Recover safely if the previous attempt stopped after creating the branch or commit.
  let oid = existing?.object.sha ?? base;
  if (oid === base) {
    const input = {
      branch: { repositoryNameWithOwner: repo, branchName: branch },
      expectedHeadOid: base, message: { headline: title },
      fileChanges: { additions: [{ path: file, contents }] }
    };
    const { commit } = call('graphql', { query: mutation, variables: { input } }).data.createCommitOnBranch;
    if (!commit.signature?.isValid) throw Error('Missing verified signature');
    oid = commit.oid;
  }
  const diff = call(root + '/compare/main...' + oid);
  const change = diff.files?.[0];
  if (diff.total_commits !== 1 || diff.files.length !== 1 || change.filename !== file ||
      change.status !== 'modified' || !diff.commits[0].commit.verification.verified ||
      call(root + '/contents/' + file + '?ref=' + oid).content.replace(/\s/g, '') !== contents) {
    throw Error('Unexpected update branch contents or signature');
  }
  const head = repo.split('/')[0] + ':' + branch;
  if (call(root + '/pulls?state=open&base=main&head=' + encodeURIComponent(head)).length) return;
  const compare = 'https://github.com/' + repo + '/compare/main...' + branch + '?expand=1';
  if (!prToken) return compare;
  const pr = call(root + '/pulls', {
    base: 'main', head: branch, title,
    body: 'Verified the Windows ZIP against its GitHub digest and published checksum.\n\n' + next.url
  }, prToken);
  return pr.html_url;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = JSON.parse(readFileSync(file, 'utf8'));
  const next = candidate(current, api('repos/' + upstream + '/releases/latest'));
  if (next) {
    await verify(next);
    const link = propose(next, process.env.GITHUB_REPOSITORY, process.env.GITHUB_SHA,
                         api, process.env.SCOOP_PR_APP_TOKEN);
    if (link) {
      console.log('Review the signed manifest update:', link);
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, '[Review the signed update](' + link + ')\n');
    }
  } else {
    console.log('No newer Windows release available.');
  }
}
