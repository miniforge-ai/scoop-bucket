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
checksum and GitHub's asset digest. It then commits the manifest straight to
main through GitHub's signed commit API, so `scoop update miniforge` offers
the release within minutes. No review is needed. If the download fails its
check or main has moved, the run fails and commits nothing. The next run
tries again.

The job uses only the default Actions token. If main gets a branch rule that
requires pull requests, Autoupdate needs an exception to it.

To withdraw a release, revert its commit here and delete the release or mark
it as a prerelease in Miniforge. Otherwise the next run publishes it again.

If GitHub disables Autoupdate for inactivity, re-enable it in Actions and run
it on main.
Run `node --test update.test.mjs` with Node 22 or newer to test locally.

## Reporting issues

For bugs in miniforge itself, file in
[miniforge-ai/miniforge](https://github.com/miniforge-ai/miniforge/issues).
For issues with the scoop manifest or autoupdate workflow, file here.
