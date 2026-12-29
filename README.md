# Meowsic

![Meowsic pixel cats](banner.png)

A Windows desktop music player built with Electron. Import local audio, group songs in folders, create playlists, and see listening time on a calendar. The player also includes a live spectrum, programmable playback shortcuts, and clickable pixel-art cats.

## Run locally

Use Windows x64, Node.js 24 and npm. From the directory containing package.json, run:

~~~sh
npm ci
npm start
~~~

Open **Library → Import music** to add local audio. Right-click the shortcut box beside volume to edit the playback keys. Click the cheese on Home to start the rat chase.

## Build the portable app

~~~sh
npm run build
~~~

The Windows executable appears in the release directory. The Electron app ID and local storage paths match version 1.14.1. To test with an isolated library, run `npm start -- --user-data-dir=./test-profile`.

## Source layout

- **main.cjs** and **preload.cjs** define the Electron window, local resources, IPC and global shortcuts.
- **index.html**, **style.css** and **app.js** implement the interface, local library and playback.
- **listening.js**, **art.js** and **spectrum.js** handle listening history, artwork and audio visualization.
- **cats.js** and **rat.js** animate the supplied sprites.
- **icon.ico** and **icon.png** are the current icons. **make-icon.cjs** is a historical utility for the original icon and overwrites both images if run.

## Artwork metadata

The repository includes **tags.js**, the browser bundle built from **meta.mjs**. To regenerate it, use the following commands in a disposable copy of the project:

~~~sh
npm install --no-save --package-lock=false music-metadata@13.10.0 esbuild@0.28.2
npx esbuild meta.mjs --bundle --platform=browser --format=iife --global-name=tags --legal-comments=inline --outfile=tags.js
~~~

See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled library credits and licenses.

## Scope of this source distribution

This repository contains the Meowsic desktop player. The YouTube and Spotify buttons launch separate Windows applications. Their source and binaries are outside this repository. The source build omits the extra packaging resources for those programs. Local audio import and playback work independently of them.

Audio files, personal libraries, listening history, installed dependencies and Windows builds are excluded.
