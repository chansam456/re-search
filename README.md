# ReSearch

[![Refresh ReSearch](https://github.com/chansam456/re-search/actions/workflows/refresh.yml/badge.svg?branch=main)](https://github.com/chansam456/re-search/actions/workflows/refresh.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-7e57c2)](LICENSE)
[![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-orange?logo=firefox)](#quick-start-guide)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)](#quick-start-guide)

[Quick start](#quick-start-guide)

## About

ReSearch puts a research paper feed on your Firefox new-tab page. Browse recent papers, save what you want to read, and keep track of what you've finished.

## How it works

GitHub Actions gathers papers from arXiv, conference listings, and Semantic Scholar twice a week. Firefox loads the feed from GitHub Pages and uses your reading activity to rank papers on your device.

## Quick start guide

Try the [web dashboard](https://chansam456.github.io/re-search/) or load ReSearch as a temporary Firefox add-on.

1. Install desktop Firefox 140 or later and Node.js 24.
2. Clone the repository and build the add-on.

   ```sh
   git clone https://github.com/chansam456/re-search.git
   cd re-search
   npm --prefix web ci
   npm --prefix web run build:firefox
   ```

3. In Firefox, open `about:debugging` and select **This Firefox**.
4. Click **Load Temporary Add-on…** and select `web/dist-firefox/manifest.json`.
5. Open a new tab. ReSearch loads the shared paper feed.

After restarting Firefox, repeat steps 3 and 4 to load the add-on again. [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)
