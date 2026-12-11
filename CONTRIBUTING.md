# Contributing

Thank you for taking an interest. Bug reports, fixes and ideas are all welcome.

## Getting set up

You need Node.js 18 or newer for the tests, and Python 3 (or any static file server) for the dev harnesses. There is nothing to install.

```sh
npm test                          # every check in the repo
npm run test:changed              # only what you have changed since origin/main, picked from the files (see scripts/changed-suites.js)
node scripts/test-all.js counter  # just one overlay (the kit's checks always run)
node scripts/test-all.js song-requests  # just the song request bot, which needs Python 3.9 or newer
node scripts/test-all.js stream-machine  # just Stream Machine, which needs the same
TEST_JOBS=1 npm test              # one suite at a time, if you want quieter output while debugging
node scripts/stress.js 20 counter   # one suite 20 times at once, to look for a test that fails only sometimes (heavy: CI does this)
cd overlays/counter && npm run dev   # an overlay's dev harness, at http://localhost:8000/dev/
```

## Making a change

1. Open an issue first for anything large.
2. Keep an overlay's `widget/widget.js` in plain ES5 (`var`, function expressions, no modules or arrow functions). It is pasted straight into the StreamElements editor.
3. Keep widgets free of run-time dependencies.
4. When you add a setting, add it to `widget/fields.json` and read it in `widget/widget.js`.
5. Add or update tests, and make sure `npm test` passes.
6. If behaviour changes, update that overlay's README. List its chat commands in a table whose first column is headed `Command`, with an example in each row where you can. The website's page of commands is made from those tables, and `npm test` fails for an overlay with a command word and nothing listed.
7. A new overlay needs a picture for its card on the website: `node kit/bin/overlay-kit.js gallery overlays/<name> --card` (it needs Chromium). `npm test` checks that every overlay has one.
8. A new overlay also needs a `category` in its `package.json`, which says which group it is shown under on the website and in the README: `goals`, `chat`, `info`, `start-end`, or `hosted` for an overlay that works alongside a separate service you run yourself. `npm test` checks that too.
9. A new tool goes in its own folder under `tools/`, and gets onto the website by a `tool` entry in its `package.json` with a `title`, a `description` at the top level, what it `needs`, and the `zip` and `unzipsTo` names. Its page is made from its README, and its zip holds everything in the folder except its `test` folder and what its own `.gitignore` lists, so list any config or login file there. `npm test` checks this.

## Releasing the song request app

The song request bot in `tools/song-requests` has its own version, separate from the overlays, and the app updates itself from its releases.

1. Change `tools/song-requests/VERSION` to the new version (three numbers, such as `1.2.0`), add a line to `CHANGELOG.md`, and merge to `main`. A change to the app that does not change `VERSION` is not released, so running apps will not be offered it.
2. That is all. The `Song requests release` workflow sees the new version on `main`, runs the tests, builds `song-requests-1.2.0.zip` and its `.sha256`, tags that commit `song-requests-v1.2.0` and publishes the release. Nothing is released twice, and pushing the tag by hand still works and does the same.
3. The workflow then rebuilds the website, which publishes a small `latest.json` saying the new version is out. Running apps read that file, so they notice within the hour and offer the update.

Anyone can check a release: `python3 tools/song-requests/release/build.py` builds the same zip, byte for byte. Turn on protection for `song-requests-v*` tags in the repository's settings, so only you can create them, because anything published there is installed on streamers' computers.

Apps always update straight to the newest release, never one version at a time. From 1.0.2 an update may add new files to the app's folder, so a release can add a module without anyone having to release twice. Apps older than 1.0.2 only know the file names they shipped with, and would refuse a release holding a new one and stay where they are, since they never look at older releases. So leave 1.0.2 out for a while before the first release that adds a file, and check what is installed first if you can. An update can still never write outside the folder, replace anyone's own data (settings, sign-ins, request state, blocked songs, logs) or add a program file of a kind other than the app's own.

## Releasing Stream Machine

Stream Machine has its own version too, and updates itself from its own releases in the same way.

1. Change `tools/stream-machine/VERSION`, add a line to `CHANGELOG.md`, and merge to `main`. The first merge that brings the file in releases that version.
2. The `Stream Machine release` workflow runs the app's and the song bot's tests, builds `stream-machine-X.Y.Z.zip` and its `.sha256`, tags the commit `stream-machine-vX.Y.Z` and publishes it.

Its download also holds the overlays' widget files and the song bot's code, so a change to either reaches Stream Machine's users only with a new Stream Machine version. `node tools/stream-machine/release/build.js` builds the same zip, byte for byte. Protect `stream-machine-v*` tags as you do the song bot's.

## Changing a style preset

The presets are defined once, in [`kit/src/presets.js`](kit/src/presets.js), and every preset has to pass the contrast standards in [`kit/docs/STANDARDS.md`](kit/docs/STANDARDS.md). After changing one, run `node kit/bin/overlay-kit.js sync-presets overlays/<name>` for each overlay, regenerate its picture with `node kit/bin/overlay-kit.js gallery overlays/<name>` (it needs Chromium), and commit. `npm test` fails for an overlay that is out of step.

## Pull requests

Every pull request runs the checks it can affect on Node 18, 20 and 22, chosen from the files it changes by `scripts/changed-suites.js`, which `npm run test:changed` also uses. A change to the song request bot runs the bot's tests and not the overlays', and a change to one overlay runs that overlay and its browser checks. Anything shared, such as the kit, the scripts or the package files, and anything the script does not recognise, runs everything, and so does every push to `main`, which catches anything a change reached that was not expected. To add a kind of file that needs no checks, or a tool with a suite of its own, edit the lists at the top of that script and add a case to `scripts/test-changed-suites.js`. If a check fails, the log shows which overlay and which test, and `node scripts/test-all.js <overlay>` reproduces it on its own. A change to a style preset also needs `npm run check-contrast` to pass, and that is part of `npm test`.

## Licence

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
