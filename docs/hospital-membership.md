# Hospital membership and joining

Step 6 adds a replicated member list to the hospital exchange. Each participating installation runs its own database and signing key. The first hospital signs the founding entry. After that, the list **before** a change decides it. The founder has no special role after founding. There is no fixed network size.

| Change | Who decides |
| --- | --- |
| Admitting a hospital (`add`) | More than half of the core hospitals (the regional and central hospitals), once the list has three of them. With fewer, more than half of all members. |
| Removing a hospital or replacing its key (`remove`, `replace`) | The votes an admission needs, and also more than half of all members. Every member may vote, including a general hospital. |
| Leaving (`remove` of the hospital itself) | The hospital that leaves and one other member, who drafts the change. No majority is needed. |

Three core hospitals is the threshold because with one or two, each of them could block every decision and none of them could be removed.

This is an API for a fictional-data prototype. Each administrator signs in to their own installation. The organisation agreement, licence check and verification of the representative's ID-card signature or organisation's e-Seal happen outside EHIS. The application signature proves control of an installation key only. Keep the externally signed application and decision on file. Put only a non-sensitive reference in `evidence`. Every member receives that reference.

## Clinical use requirement

**System → Hospital exchange** lets a local administrator suspend a partner and record a case. Isolation survives a restart and an application-level clinical restore. The [incident procedure](hospital-incident-response.md) covers notifications, clinical review and separate clearance paths. A normal membership decision by itself cannot lift local quarantine.

The local restriction follows the original installation ID. For replacement identities EHIS matches a known registry code or the same partner URL. Manual pairs have no registry code. If a partner changes both its installation ID and address, the operator must establish its identity independently before pairing it. Confirm the replacement shows **Awaiting readmission** before recording the independent recovery review. Keep exchange suspended if the match is uncertain.

Every participating hospital must be able to isolate a compromised partner and continue local care while a membership decision is pending. A membership vote records a network decision. Each site must separately confirm when isolation took effect, including sites that were offline. See the [mandatory independent assessment](security.md#single-hospital-compromise-containment) for the required evidence and conditions for readmission. These requirements await independent verification.

## Enrol an installation

The paths below are relative to `/api/ehr/admin/sync/membership`. All writes use JSON and require an administrator. Use HTTPS origins without a trailing slash. Loopback HTTP is supported for local tests. Configure the receiving server's allowed host as for other EHIS requests. Keep separate keys for every installation.

1. Start with an unpaired installation. Check `GET /api/ehr/admin/sync` for the local identity and any manual partners. Manual pairing remains available outside a network. Removing a manual partner deletes its cached rows, subscriptions and held backup copies, so plan any migration before removing it. Once enrolled, the signed list controls pairing.
2. **Once per network**, the founding hospital sends `POST /bootstrap` with the following shape. Keep the returned `genesis` hash as the network identifier.

   ```json
   {
     "hospital": {
       "name": "Example Hospital A",
       "registryCode": "TEST-A",
       "licence": "TEST-L-A",
       "level": "Regional hospital",
       "url": "https://a.example.test"
     },
     "evidence": "Founding agreement 001"
   }
   ```

3. The candidate sends `POST /request` locally with its own five hospital fields, without the `hospital` wrapper. `level` is `Regional hospital` (piirkondlik haigla), `Central hospital` (keskhaigla) or `General hospital` (üldhaigla; a local hospital is entered as general). The applicant signs it and the members approve it with the rest of the entry. Regional and central hospitals are the core hospitals of the network: see step 7. Have its representative sign the complete returned object externally and deliver it to an existing member. The object contains the hospital details, signing and encryption public keys, key fingerprint and installation signature.
4. A hospital that votes on admissions (a core hospital once the network has three of them, any member before that) checks the signed document, agreement, address and keys. It sends `POST /propose` with `action` set to `add`, the complete returned object as `request`, and the decision reference as `evidence`. This casts the first vote. In a network of one member, that vote decides.
5. The other voting hospitals receive pending decisions through the scheduled **Pull from other hospitals** job. Run it manually through Operations to accelerate a round. Each administrator reads the base path with GET, checks the exact pending change against the signed paperwork, then sends `POST /approve` with `{"hash":"<pending hash>"}`. The current head, members, the hospitals that vote on admissions (`voters`), how many of them are needed (`required`), how many of all members a removal or replacement also needs (`requiredOfAll`), pending changes and who approved them are visible on the base path. A committed change appears in `members` and advances `height`. Wait for the chosen contact to have the committed entry.
6. The candidate verifies the network's genesis hash and the contact's signing fingerprint through an independent channel. It sends `POST /join` locally with `genesis`, `id` and `url` of that network and contact. Any current member with the approved entry can serve it. EHIS verifies the signed response and replays the chain before installing the peer list and opening the encrypted locator key. A failed join leaves the local roster unchanged.
7. Leave the pull job enabled on each site. It runs every 60 seconds by default, configurable with `EHR_SYNC_INTERVAL` in seconds. Zero disables scheduling. Check `GET /api/ehr/admin/sync` for peer errors and last pull times. New members publish their own patients. A regional or central hospital (a core hospital) pulls from every member, fetches signed locator pages directly from each origin and passes the entries on in its own log. Every other hospital pulls the member list and the locator from the core hospitals only. When no core hospital answers, it pulls from every member in that run and tries the core hospitals again at the next; `routing.mode` in `GET /api/ehr/admin/sync` shows `core`, `fallback` or `everyone`. A network without a regional or central hospital works as before: every member pulls from every other one. A patient's clinical rows still require a separate request with an access reason, sent directly to the hospital that holds them.

## Removal and key replacement

For a returning installation, start with `EHR_EXCHANGE_HOLD=1` to suspend hospital exchange. Reconcile restrictions under [the incident procedure](hospital-incident-response.md#1-confirm-local-isolation) before reconnecting.

For removal, propose `{"action":"remove","target":"<old id>","evidence":"Decision 002"}`. Any member may propose and approve a removal or a replacement. It is committed when enough admitting hospitals (`required`) and enough of all members (`requiredOfAll`) have signed.

To leave, ask any other member to propose your removal. Run the pull job, then approve the pending change on your own installation. Your signature decides it at once. Another member drafts the change because the draft carries the next locator key, which the hospital that leaves must not learn. Keep the installation running until the other members show the new `height`: they learn the committed entry by pulling it from the hospital that left.

For key replacement, use `replace` and include the new installation's signed `request` with the same registry code. A replacement has a new fingerprint. Complete the same vote and join procedure. The old fingerprint cannot be reused. A replacement installation must separately recover any required clinical records and backup material. Membership approval does not re-sign historical clinical events.

Each member applies a committed revocation when it learns of it. It stops accepting the old key for data and backup requests, drops that peer's subscriptions and cached rows and rebuilds the locator under a fresh key. The former key can fetch the chain only through its own revocation. Prior disclosures and old encrypted backup files cannot be recalled. Offline installations retain their last known membership until they reconnect.

## Implementation and limits

- `sync_membership` stores the ordered changes and distinct Ed25519 votes. Each signed change covers the previous hash, action, applicant or target, evidence reference and encrypted key envelopes. `sync_votes` keeps one vote per signer for the next entry. A backup restore retains both tables. Keep the database and signing key safe together, with separate protected copies. Never run two writers with copies of one signing key.
- Each site derives a separate X25519 private key from its signing secret using HKDF-SHA256. An ephemeral public key and recipient-specific AES-256-GCM envelopes travel in the signed entry. The network key supersedes the manual locator key. Adding a hospital wraps the existing key for it. Removal and replacement wrap a new random key for every remaining member.
- The signed `GET /api/ehr/sync/membership?after=<height>` exchange precedes normal pulls. `GET /api/ehr/sync/locator?after=<token>` returns up to 500 tokens from that origin. The receiver resumes the change log from the signed head observed before paging so updates during the copy are included. Rebuilding the local index yields between patient batches.
- Coordinate one proposal at a time. An honest installation signs only one successor. Split votes, lost keys or unavailable members can stall changes indefinitely. There is no forced override. In a network with three or more core hospitals, a majority of compromised core installations can admit a hospital. They cannot remove one without more than half of all members. A hospital's level is itself decided by vote when it is admitted or replaced. In a network of two, both must sign every change. A hospital that wants to leave needs one other member willing to draft the change. Independent witness comparison, backup-key escrow and post-restore recovery from peer records remain outside step 6.
- Votes do not fall back: while more than half of the core hospitals in a network with three or more cannot be reached, the locator and the records still travel, but no hospital is admitted or removed. A hospital can still leave. A core hospital is trusted to pass locator entries on unchanged; nothing compares what the core hospitals pass on yet. A hospital asks every core hospital at each pull, which suits a handful of them.

## Local responsiveness check

On 11 December 2026 two loopback installations shared a Node.js process on Windows. The larger one had 10,000 generated patients without encounters and 49 demo patients. After opening a generated chart, the check timed consecutive authenticated HTTP history reads there. All 10,049 locator entries arrived at the second installation and the first retained its cached workspace.

| What the larger site was doing | Reads | Median | 95th percentile |
| --- | ---: | ---: | ---: |
| Serving local requests alone | 30 | 5 ms | 6 ms |
| Recomputing locator entries after joining | 99 | 13 ms | 22 ms |
| Serving a locator snapshot | 24 | 11 ms | 16 ms |

On 12 December 2026 three loopback installations shared a process: a regional hospital, and two general hospitals of which one had 10,049 locator entries. The longest time the process could not serve another request was 28 ms while the regional hospital copied those entries and passed them on (0.5 s in all), 30 ms while the other general hospital copied them from the regional hospital (0.6 s in all), and 5 ms during a pull with nothing new.

These are local development timings from one run. With other tests running, the respective medians were 13, 31 and 21 ms. Local reads use cached data throughout, but still share CPU and storage with sync. Measure again with representative chart sizes and concurrent users before deployment.
