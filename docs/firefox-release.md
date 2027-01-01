# Release ReSearch for Firefox

1. **Set the version.** Keep the existing Gecko ID and raise the [manifest version](../web/extension/manifest.json) above the last version submitted to Mozilla.
2. **Build the candidate.** Run the pull request checks and dispatch [Package Firefox extension](../.github/workflows/extension.yml) on the release branch before tagging. Download the unsigned ZIP, source ZIP, and checksums.
3. **Get it signed.** Submit both ZIPs as a new unlisted version in Mozilla Add-ons Developer Hub. Download the signed XPI. Check its version and Gecko ID, then record its SHA-256 and the source commit.
4. **Test the signed XPI.** On Firefox 140 and current stable, check a clean install, a new tab with the hosted feed, and an upgrade from the previous release. Confirm reading data survives restart. Check backup import, Recent permissions and revocation, and retry after a feed failure.
5. **Verify Pages.** After merging, check the refresh and feed health runs. Use staging for a [rollback rehearsal](../pipeline/README.md#restore-a-verified-publication).
6. **Publish.** Tag the tested commit with the manifest version. Attach the signed XPI, matching source ZIP, and checksums to the GitHub release. Link to the [installation guide](../README.md#install-a-signed-release). Confirm the tag build passes and verify the checksums of the published downloads.
