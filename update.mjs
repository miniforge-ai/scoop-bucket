// Only the release metadata from the upstream repository selects a version.
// A dispatch is a wake-up signal, never a download URL or shell command.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

function api(path, data) {
  const args = data ? ['--input', '-'] : [];
  return JSON.parse(execFileSync('gh', ['api', path, ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GH_TOKEN: process.env.GH_TOKEN },
    input: JSON.stringify(data), encoding: 'utf8', timeout: 30000
  }));
}

// Commit straight to main, as the release does for the Homebrew tap. The commit names
// the main it was built from, so GitHub rejects it if main has moved since.
export async function publish(release, repo, call = api, check = verify) {
  const root = 'repos/' + repo;
  const read = ref => call(root + '/contents/' + file + '?ref=' + ref).content.replace(/\s/g, '');
  const base = call(root + '/branches/main').commit.sha;
  const next = candidate(JSON.parse(Buffer.from(read(base), 'base64').toString()), release);
  if (!next) return;
  await check(next);

  const contents = Buffer.from(JSON.stringify(next, null, 4) + '\n').toString('base64');
  const input = {
    branch: { repositoryNameWithOwner: repo, branchName: 'main' },
    expectedHeadOid: base,
    message: { headline: 'chore(scoop): update Miniforge to ' + next.version },
    fileChanges: { additions: [{ path: file, contents }] }
  };
  const { commit } = call('graphql', { query: mutation, variables: { input } }).data.createCommitOnBranch;
  if (!commit.signature?.isValid) throw Error('Missing verified signature');
  if (read(commit.oid) !== contents) throw Error('Unexpected manifest on main');
  return { version: next.version, oid: commit.oid };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const done = await publish(api('repos/' + upstream + '/releases/latest'), process.env.GITHUB_REPOSITORY);
  console.log(done ? `Published ${done.version} to main in ${done.oid}` : 'No newer Windows release available.');
}
