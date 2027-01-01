# ReSearch

[![Refresh ReSearch](https://github.com/chansam456/re-search/actions/workflows/refresh.yml/badge.svg?branch=main)](https://github.com/chansam456/re-search/actions/workflows/refresh.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-7e57c2)](LICENSE)
[![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-orange?logo=firefox)](#install-a-signed-release)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)](#build-the-firefox-add-on)

[Install for Firefox](#install-a-signed-release) · [Web dashboard](https://chansam456.github.io/re-search/) · [Host your own feed](#setup)

## About

ReSearch puts a research paper feed on your Firefox new-tab page. Browse recent papers, save what you want to read, and keep track of what you've finished within a rolling window.

## How it works

GitHub Actions gathers papers from arXiv and conference listings on Mondays and Thursdays. Profiles with seed papers can also get Semantic Scholar recommendations. Firefox loads the shared feed from GitHub Pages and uses your reading activity to rank papers on your device. [Pipeline guide](pipeline/README.md)

## Quick start guide

Try the [web dashboard](https://chansam456.github.io/re-search/) or install the signed add-on in desktop Firefox 140 or later.

### Install a signed release

1. Download the signed XPI from the [latest GitHub release](https://github.com/chansam456/re-search/releases/latest).
2. In Firefox, open `about:addons` and choose **Install Add-on From File…** from the gear menu. Select the XPI and confirm the installation.
3. Open a new tab to see your feed.

To update, install the newer XPI over the existing add-on. Firefox keeps your reading data. Use **Preferences** to export a reading backup or import one from the web dashboard.

### Build the Firefox add-on

Use a temporary add-on when developing locally or testing a build that points to your own feed.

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

Click **Preferences** on the new tab to change dark mode or the Maple season, or to export or import a reading backup.

After restarting Firefox, repeat steps 3 and 4 to load the add-on again. [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

Maintainers can follow the [Firefox release checklist](docs/firefox-release.md).

## Firefox privacy

ReSearch downloads the shared feed and candidate paper pool from GitHub Pages. Saved and read papers, feedback and preferences stay in Firefox storage. You are able to export/backup this data by going to **Manage Extensions → Preferences → Reading Data → Export Reading Data**.

Recent reads Firefox history on your device after you grant history access. It searches for arXiv links to store in your **Recent** tab. If you also allow arXiv title lookup, ReSearch sends arXiv the IDs of visited papers that lack usable titles. It uses the response to display titles and authors. The request omits Firefox history titles, visit timestamps and full visited URLs. You can use Recent without the lookup and revoke either permission under **ReSearch → Permissions and data** in Firefox's Add-ons Manager.

## Setup

Use your own GitHub account to build and host your feed. Hosting on GitHub Pages allows the extension to grab your own personalized feed data, and this also works for installations across multiple devices for the same user. The steps below assume you maintain the same repository name, `re-search`. Replace `YOUR-USERNAME` with your GitHub username.

1. Fork ReSearch to your GitHub account and clone your fork.

   ```sh
   git clone https://github.com/YOUR-USERNAME/re-search.git
   cd re-search
   ```

2. Edit [`profiles/default.toml`](profiles/default.toml) to change the default Computer Vision topics and arXiv categories. Add 5 to 10 seed papers in the same file if you want Semantic Scholar recommendations. [Profile setup guide](profiles/README.md)
3. In your fork, enable workflows in **Actions** and select **GitHub Actions** as the source under **Settings → Pages**. The refresh workflow reads the site URL and path from Pages. *If you have a Semantic Scholar API key*, add it as the `SEMANTIC_SCHOLAR_API_KEY` repository secret under **Settings → Secrets and variables → Actions**. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. Commit and push your changes to `main` on your fork. Open **Actions → Refresh ReSearch → Run workflow** and check **Start with an empty feed history**. A push-triggered run can fail until this first deployment creates a feed. After deployment, open the URL under **Settings → Pages** and check your feed. Leave the box unchecked for later manual refreshes.
5. To connect Firefox, set `dataRoot` in the [Firefox entry point](web/extension/main.tsx) to your Pages URL with `/data/` appended. Set `host_permissions` in the [extension manifest](web/extension/manifest.json) to your Pages origin followed by `/*`. Build and load a temporary add-on using the [local build steps](#build-the-firefox-add-on). Open a new tab and check that it shows your feed.
