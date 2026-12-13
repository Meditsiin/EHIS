# Browser restoration evidence

Run `node scripts/browser-ehr-restore-evidence.mjs` with Microsoft Edge installed. To use the built application, run `npm run build` first and set `EHR_TEST_DIST=1` for the test process. The fixture creates a temporary fictional installation on loopback. The script writes observations to standard output without saving page contents, screenshots, traces or videos.

Headless desktop Edge uses its own back/forward cache policy. The test visits a staff chart and the portal health view, navigates to another document, then signs out in another tab. It checks Back and Forward after logout and includes an authorized Forward traversal as a positive control for each workspace. The portal must have an active service worker that handles a document request. These are online navigations.

Read each result alongside the reported Edge version.

- A trusted `pageshow` with `persisted: true` confirms that Edge restored the document from its back/forward cache. A new document with navigation type `back_forward` confirms a fresh history load. Cache restoration remains **pending** for any case where Edge chose a new document. When available, `reasons` lists the browser's top-level reason codes for skipping the cache.
- `visibleAtHide` checks workspace markers after the application handles `pagehide`. `visibleAtShow` checks them at `pageshow`. `visibleSamples` counts animation callbacks with visible markers out of `samples` taken in the foreground. Signed-out returns must end on sign-in and show zero visible markers. Multiple reports for one traversal indicate additional document changes.
- `worker` reports whether the returned page is controlled by the active portal service worker. It says nothing about offline availability of clinical records.

DOM observations cannot establish what appeared before JavaScript ran, between samples, in browser previews or in operating system snapshots. Independently check those surfaces on the actual managed workstations and devices, including installed portal apps, before any use with real patient information.
