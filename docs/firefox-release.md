# Release ReSearch for Firefox

Publish the Mozilla-signed XPI and its matching source ZIP on GitHub Releases.

## Prepare the candidate

1. Keep the existing Gecko ID. Set the manifest version higher than the last version submitted to Mozilla.
2. Run the pull request checks and **Package Firefox extension** on the release commit. Download the unsigned ZIP, source ZIP, and checksums.
3. In Mozilla Add-ons Developer Hub, upload both ZIPs as a new unlisted version of ReSearch. Download the signed XPI. Check its version and Gecko ID. Record the release commit and the signed XPI's SHA-256.

## Verify before publishing

1. Install the signed XPI in clean profiles on Firefox 140 and current stable Firefox. Open a new tab and confirm that the hosted feed loads. Import a real website reading backup, then check Saved and Read after a browser restart.
2. In a second profile, install the previous signed XPI, save a paper, and upgrade by installing the candidate over it. Confirm the paper survives the upgrade and restart. Check Recent with history denied, history alone granted, both permissions granted, and each permission revoked.
3. Simulate loss of the feed and of the candidate pool separately. Check feed status, retry, and access to Saved and Read. Confirm the signed extension picks up a new Pages publication during its normal refresh.
4. After the candidate lands, verify the **Refresh ReSearch** and **Check published feed health** runs. Rehearse rollback on staging using a successful refresh run with a verified publication artifact. Verify the restored publication and run a normal refresh afterward.

## Publish the tested build

Tag the tested commit with the manifest version, such as `v1.0.1`. Attach the signed XPI and matching source ZIP to the GitHub release. Include the XPI checksum and link to the installation instructions. Download the published XPI and verify its checksum. [Installation instructions](../README.md#install-a-signed-release)

Suggested launch notes

- Open a Firefox new tab to browse research papers, save papers for later, and mark them as read. ReSearch uses your reading activity to rank recommendations on your device.
- Allow Firefox history access to see arXiv papers you opened in Recent. You can separately allow arXiv title lookup for entries with missing titles.
- ReSearch requires Firefox 140 or later. Export or import a reading backup in Preferences.
