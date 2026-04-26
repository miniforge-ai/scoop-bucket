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

`bucket/miniforge.json` declares `checkver` and `autoupdate` blocks
pointing at the miniforge release feed. The `Autoupdate` workflow
(`.github/workflows/autoupdate.yml`) refreshes the manifest on three
triggers:

1. **`repository_dispatch`** — fired by miniforge's release.yml on
   each `v*` tag (instant, ~10s after the release publishes).
2. **`workflow_dispatch`** — manual via the Actions UI.
3. **`schedule`** — daily at 06:00 UTC as a safety net.

Public-repo Actions runners are free, so neither the cron nor the
dispatch run costs anything against any minute budget.

## Reporting issues

For bugs in miniforge itself, file in
[miniforge-ai/miniforge](https://github.com/miniforge-ai/miniforge/issues).
For issues with the scoop manifest or autoupdate workflow, file here.
