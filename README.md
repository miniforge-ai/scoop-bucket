# miniforge-ai/scoop-bucket

[Scoop](https://scoop.sh) bucket for installing
[Miniforge](https://github.com/miniforge-ai/miniforge) on Windows.

## Install

```powershell
# One-time scoop install (skip if already present)
# If you hit an execution-policy error first:
#   Set-ExecutionPolicy RemoteSigned -Scope CurrentUser
Invoke-Expression (New-Object System.Net.WebClient).DownloadString('https://get.scoop.sh')

# Add buckets and install. Babashka is pulled automatically as a dep.
scoop bucket add scoop-clojure https://github.com/littleli/scoop-clojure
scoop bucket add miniforge https://github.com/miniforge-ai/scoop-bucket
scoop install miniforge

mf version
```

Upgrade later with `scoop update miniforge`.

## How autoupdate works

After a Windows release, Miniforge sends a `miniforge-release` event.
The Autoupdate workflow also runs daily at 06:17 UTC and on manual
dispatch from main.
Each run checks the latest stable release directly. If Windows is missing,
the bucket keeps the last available version.

For a newer version, the updater verifies the ZIP against the published
checksum and GitHub's asset digest. It uses GitHub's signed commit API on
a version branch. Review and squash-merge the resulting pull request to
publish the manifest. Retries reuse the existing branch and open PR.

When the bucket has a `SCOOP_PR_TOKEN` secret scoped to pull request writes
on this repository, the workflow uses it solely to open the PR. Otherwise
the Actions summary links to the prefilled PR form. The default Actions
token creates the signed commit and has read-only pull request access.

If GitHub disables Autoupdate for inactivity, re-enable it in Actions and run
it on main.
Run `node --test update.test.mjs` with Node 22 or newer to test locally.

## Reporting issues

For bugs in miniforge itself, file in
[miniforge-ai/miniforge](https://github.com/miniforge-ai/miniforge/issues).
For issues with the scoop manifest or autoupdate workflow, file here.
