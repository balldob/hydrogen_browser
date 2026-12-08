# Hydrogen

**The lightest browser in the universe.** Hydrogen is a web browser compiled from Firefox's
source code, with its own name, logo, ice-blue theme, start page and privacy defaults.

<p align="center"><img src="assets/icons/hydrogen-256.png" width="128" alt="Hydrogen logo"></p>

Like other Firefox-based browsers (LibreWolf, Floorp, Zen), Hydrogen keeps Mozilla's engine as it
is and adds its own layer: branding, a few small patches and default settings. Building it means
compiling all of Firefox, so it takes a few hours and about 40 GB of disk the first time. Rebuilds
after small changes take minutes.

## What makes it Hydrogen

| Area | Hydrogen |
| --- | --- |
| Name and logo | "Hydrogen" everywhere Firefox would say its own name: window titles, menus, About dialog, installer. The app is `hydrogen` / `hydrogen.exe` |
| Look | Deep-navy surfaces with an ice-blue glow, rounded tabs and a pill-shaped address bar |
| Start page | Built into the browser as `about:newtab` / `about:home`: your own shortcuts, a greeting, a choice of search engine and accent colours (Hydrogen, Deuterium, Tritium, Plasma, Ice) |
| Privacy | Strict tracking protection, HTTPS-only mode, Global Privacy Control, DuckDuckGo by default, no telemetry, studies, Pocket or sponsored content, and uBlock Origin installed on first run |
| Tailscale | A toolbar button that lists the devices on your tailnet: open one, copy its address, pick an exit node, connect or disconnect (see below) |
| Updates | Automatic: when Mozilla releases a new Firefox ESR, GitHub builds a new Hydrogen on it and installed copies update themselves (see below). Mozilla's own updater is off, since it would turn Hydrogen back into Firefox |

## Install on Windows (updates itself)

Open **PowerShell** and run:

```powershell
irm https://github.com/balldob/hydrogen_browser/releases/latest/download/hydrogen-update.ps1 | iex
```

This installs Hydrogen into `%LOCALAPPDATA%\Programs\Hydrogen` (no admin rights needed), adds Start
menu and desktop shortcuts, and adds a **Hydrogen Update** task to Windows' Task Scheduler. The task
checks for a new release when you sign in and every 6 hours. If there is one and Hydrogen is
closed, it downloads it, checks its SHA-256 checksum and swaps it in; a notification tells you when
that happens. Your bookmarks and settings live in `%APPDATA%\Hydrogen` and are kept.

To uninstall, use **Settings → Apps → Installed apps → Hydrogen**.

### How new versions get made

`.github/workflows/release.yml` runs every day. It asks Mozilla for the newest Firefox ESR, and if
Hydrogen doesn't have a release for it yet, it builds Hydrogen on it, publishes a GitHub release
(`hydrogen-windows-arm64.zip`, `hydrogen-update.ps1` and `SHA256SUMS`), moves `FIREFOX_VERSION`
up, then installs the release on a Windows on ARM machine to check the updater works. If a new
Firefox needs changes to Hydrogen's patches, the build fails, GitHub emails you, and nothing is
released. You can also start it by hand from **Actions → Release Hydrogen → Run workflow**.

## Tailscale

If you use [Tailscale](https://tailscale.com), the button with three linked dots on the toolbar
shows your tailnet. It lights up blue when Tailscale is connected (and glows when you're browsing
through an exit node). Click it to:

- see your devices, with a green dot for the ones that are online;
- open a device in a new tab (`http://<device>.<tailnet>.ts.net/`). Hydrogen's HTTPS-only mode is
  relaxed for that device until you quit, since home servers and routers usually only speak http;
- copy a device's Tailscale IP;
- pick an **exit node**, to browse through one of your own devices (that's for the whole
  computer, not just Hydrogen);
- connect, disconnect, or open the Tailscale admin console.

Hydrogen does this by running the `tailscale` command from the Tailscale app you already have
installed; it doesn't sign in to Tailscale itself. If Tailscale isn't installed, the button
offers a download link. Don't want the button? Right-click it and choose **Remove from Toolbar**,
or set `hydrogen.tailscale.enabled` to `false` in `about:config`.

## Get a build without compiling (GitHub Actions)

GitHub can build Hydrogen for you on its own machines, for free on public repositories:

1. Open the repository's **Actions** tab and choose **Build Hydrogen**.
2. Click **Run workflow** and pick `windows-arm64` (Surface Pro X, Copilot+ PCs and other Windows
   on ARM laptops), `windows-x64` (most other Windows PCs) or `linux-x64`.
3. When the run finishes (a few hours), download **hydrogen-…** under *Artifacts*. Unzip it and run
   `hydrogen.exe` from the `hydrogen` folder.

## Build it yourself

You need about 40 GB of free disk, 16 GB of RAM (8 GB works, but slowly) and a few hours.

**Linux and macOS**

```sh
git clone https://github.com/balldob/hydrogen_browser.git hydrogen
cd hydrogen
./hydrogen.sh fetch       # download Firefox's source from Mozilla and verify it
./hydrogen.sh prepare     # apply Hydrogen's branding, files and patches
./hydrogen.sh bootstrap   # install compilers and tools (Mozilla's script)
./hydrogen.sh build       # compile (hours the first time)
./hydrogen.sh run         # try it
./hydrogen.sh package     # make dist/hydrogen-*.tar.xz or .dmg
```

**Windows**

1. Install [MozillaBuild](https://ftp.mozilla.org/pub/mozilla/libraries/win32/MozillaBuildSetup-Latest.exe),
   Mozilla's Windows build environment.
2. Open `C:\mozilla-build\start-shell.bat`. Everything below runs in that window.
3. Run the same commands as above. To build for Windows on ARM from an x64 PC, run
   `export HYDROGEN_TARGET=arm64` first.
4. Keep the build folder's path short (for example `export HYDROGEN_BUILD_DIR=/c/h`), because
   some of Firefox's file paths otherwise pass Windows' 260-character limit.

Building on an ARM laptop itself is possible, but slow and hot, so GitHub Actions is the easier
way to get a Windows on ARM build.

## How it works

```
FIREFOX_VERSION         the Firefox release Hydrogen is built from (153.8.0esr)
hydrogen.sh             fetch / prepare / bootstrap / build / run / package
branding/hydrogen/      name, icons, installer art and default settings (browser/branding/hydrogen)
hydrogen/               start page, theme, Tailscale button and policies, copied into the source
patches/                small changes to Firefox's code that hook those files in
mozconfigs/             build options (app name, branding, no updater or crash reporter)
tools/make-branding.js  renders every image in branding/hydrogen from assets/hydrogen.svg
windows/                hydrogen-update.ps1, the Windows installer and updater
.github/workflows/      build.yml (build on demand), release.yml (daily release check), test-windows.yml
```

The patches:

- `0001-hydrogen-start-page` serves Hydrogen's start page for `about:home` and `about:newtab`
  (set `hydrogen.newtab.enabled` to `false` in `about:config` to get Firefox's page back).
- `0002-hydrogen-theme` adds the ice-blue theme to the browser window's stylesheet.
- `0003-hydrogen-policies` ships Hydrogen's enterprise policies in every build.
- `0004-hydrogen-vendor` puts Hydrogen's name on the app's vendor and profile folders.
- `0005-hydrogen-tailscale` adds the Tailscale button (`hydrogen/tailscale.sys.mjs`) to every window.

To change the logo, edit `assets/hydrogen.svg` and run `node tools/make-branding.js`. To change
build options for just your machine, put them in `mozconfigs/local` (it isn't committed).

## Notes

- Hydrogen isn't affiliated with or endorsed by Mozilla. Firefox is a trademark of the Mozilla
  Foundation; Hydrogen uses its own name and artwork and doesn't use Mozilla's official branding.
- macOS `.icns` icons and the Mac disk-image art still come from Mozilla's "unofficial" branding.

## License

Hydrogen's own files are MIT licensed (see `LICENSE`). Firefox's source code, including the parts
of `branding/hydrogen` derived from Mozilla's unofficial branding, is licensed under the
[MPL 2.0](https://mozilla.org/MPL/2.0/).
