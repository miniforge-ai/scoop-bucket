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

The default Actions token signs the commit and reads open pull requests.
A separate private GitHub App opens the PR with a short-lived token.
It cannot write repository contents. Without the App's client ID, the
Actions summary links to a prefilled PR form.

### Configure the PR App

1. Register a private GitHub App in the Miniforge organization. Disable
   webhooks. Grant **Pull requests** read and write access and leave the
   other permissions at their defaults.
2. Install it only on `miniforge-ai/scoop-bucket`.
3. Generate a private key. Store the complete PEM as the repository Actions
   secret `SCOOP_PR_APP_PRIVATE_KEY`. Keep it out of the repository.
4. Set the Actions variable `SCOOP_PR_APP_CLIENT_ID` to the App's client ID.
5. Run Autoupdate on main. Confirm the token step succeeds. The App opens a
   PR only when a newer verified Windows release is available.

If GitHub disables Autoupdate for inactivity, re-enable it in Actions and run
it on main.
Run `node --test update.test.mjs` with Node 22 or newer to test locally.

## Reporting issues

For bugs in miniforge itself, file in
[miniforge-ai/miniforge](https://github.com/miniforge-ai/miniforge/issues).
For issues with the scoop manifest or autoupdate workflow, file here.
