# Known risks and acceptance gaps

## Current audit checkpoint — 28 November 2026

The remediation is based on the merged 0.2.3/code 17 source. Versioned receipts below describe earlier candidates. The new acceptance record is at the end of [VERIFICATION.md](VERIFICATION.md). A source export that omits a named attachment reference cannot establish a sender or message time. Confirmation of a time zone cannot resolve an ambiguous or nonexistent local time. Provider-specific behavior, physical-device Gallery order and a real export through the complete Android save flow require their own verification. See [dependency audit](DEPENDENCY_AUDIT.md) for the outstanding package findings.

## Historical checkpoint — 21 November 2026, installed launcher icons

chatStamp **0.2.2/code16**, app4975002762311404414/packagecom.menis10tec.chatstamp,
source **d26bddfa0eb37e090d24fb8a1969715e3e40b5d9**: full605host/127Python/59freshJVM/
72connected smoke, exact-source AndroidCI44826496766, signed/static checks and
actual API36 launcher update/reinstall/day/night acceptance PASS. Internal16 is
available (21Nov00:20local); same AAB promoted Alpha100% with EN/HE notes, both
submission steps completed: **Changes in review**, quick checks running.

Tank Malle **1.11.6/code17**, source44941104bac497dc0c9bf7bc4bbee4a5cdb90c36,
retains its existing package/key and separately passes host/build/independent
packaged-icon checks and actual isolated launcher reinstall. Internal17 available
(21Nov00:22local); same AAB Alpha100% submitted, **Changes in review**. No closed
approval/availability or actual Play installation of either new version claimed.
No tester/country settings, invitations, store art or production access changed.

Exact approved masters are unchanged. Durable native generation replaces old
legacy/adaptive/round/night/mono resources; chatStamp remains leafless. Both
reinstall icons rendered in the actual emulator launcher; no launcher-cache reset.
QA/data/network/display controls were restored and owned emulator stopped.
The owner's Meni Viner profile/existing authenticated tab resolved the initial
wrong-profile/new-tab login issue; there is no pending login request.

Fresh [report](../dist/play/native-launcher-icons-20261120/README.md),
[dedicated evidence](../dist/play/native-launcher-icons-20261120/),
[product instructions](../dist/play/native-launcher-release-20261120/README.md).
Earlier checks keep their own versions. Actual owner exports/Gallery,physical16,
16KiB execution and genuine tester eligibility remain UNVERIFIED. PR1 stays open.

## Prior code15 scope and continuing limits

Status for **0.2.1/code 15, com.menis10tec.chatstamp**, updated 2026-11-20 for direct sharing and Play submission. Earlier receipts retain their exact candidate scope. Consult [VERIFICATION.md](VERIFICATION.md) and the [fresh report](../dist/play/direct-share-0.2.1-15-20261120/README.md).

| Area | Current boundary and remaining work |
| --- | --- |
| Candidate and CI | Application source **45f27382b64d7e7fa688747eea3a42659e9bb61f**; independent roles PASS/CLEAR. Full smoke605 host/58files,127 Python,59 fresh JVM,72 connected API36, zero failures/errors/skips; npm ci/typecheck/lint/clean prebuild/arm64 QA assembly pass. Exact-source Android CI44748707957 success; strict signed production AAB/minified QA15 checks pass. Fresh minified share/guide/three-file save scope is separate from earlier physical14 and real owner-export acceptance. |
| Device coverage | Code15 uses an owned API36 emulator at the owner’s explicit request; actual page4096, captured viewport1080×1920. Physical code15 and requested physical API33 coverage are UNVERIFIED. Earlier Samsung A30/API30 and other emulator receipts retain their historical binary scope. No phone unlocking or production replacement occurred. |
| Real owner export | A real WhatsApp export with known message dates, shared once while chatStamp is closed and once while open, is **UNVERIFIED**. Synthetic Files shares and fixture tests do not establish this. Follow [TESTERS.md](TESTERS.md#owner-real-export-acceptance--still-unverified), keep the export private and do not commit it. |
| Gallery dates | Save success, embedded metadata, indexed-date readback and visible Gallery order are distinct. The A30/Samsung Gallery 12.1.09.1 five-file result applies to its tested files/sort mode. Other Galleries, formats, codecs, imported dates and devices require their own evidence. Filename/ZIP-date fallbacks are approximate; missing dates remain unavailable. |
| Custom folders/providers | Explicit persisted grants permit provider writes, not universal metadata preservation or Gallery indexing. Arbitrary local/cloud providers, changed capabilities and provider-revocation behavior are not exhaustively tested. Permission loss must surface truthfully; selecting a provider may invoke that provider's own cloud behavior, outside chatStamp's local processing. |
| History | Separate imports now retain session/destination records and all distinct actual output handles. Same-session retry/replay remains idempotent; a known custom-folder grant is retained on unknown cold replay only for the exact same session, save method and destination. Old history records remain compatible. This does not restore a grant revoked by the provider. |
| Process death | A live native operation can survive JS recreation and be reattached through its snapshot. Automatic recovery after complete process death is not promised. Broader orphan reconciliation, including the narrow insert-before-record window, and revoked-provider recovery remain **deferred** beyond the implemented owned-record cleanup. |
| Preview/external apps | Actual transcripts now use the internal 32 KiB bounded selectable/scrollable reader;357,772 synthetic UTF-8 bytes traversed 11 sections exactly on minified 14. Ordinary TXT/docs retain external fallback. Bounded thumbnails, one video and existing codec/provider limits remain. Earlier independent receiver proves code 13 grant transport, not every handler. |
| RTL/accessibility | Signed minified15 Hebrew restart/Home, all six guide pages at font1.3 and hardware Back pass; RTL arrows render. Debug English six-page guide also passes. Historical code14 title/filter/reader/paging/category and wide-English cases retain their own scope; the full screen×language×font×width matrix is UNVERIFIED. |
| Privacy link in the browser | The public bilingual policy freshly returns the20November ZIP/separate-file update and approved support alias. In-app Privacy action/browser rendering remains UNVERIFIED; a successful intent or public HTTP readback does not establish that UI case. |
| 16 KiB devices | Production/QA15 pass static ELF/ZIP/bundle16KiB checks across four ABI; genuine32-bit cases remain policy NOT_APPLICABLE. Runtime used4096-byte pages. Actual16KiB execution remains UNVERIFIED. |
| Play and testers | Correct app4975002762311404414/package com.menis10tec.chatstamp: internal15 available; same uploaded AAB promoted Alpha100%, EN/HE notes and both submission steps completed. Final publishing: Changes in review, quick checks running. Previous active Alpha14/178countries remains the confirmed closed baseline. All five lists read checked; no new invitations or membership edits. Actual Play install15 and closed15 availability/approval are UNVERIFIED. Earlier one tester count was not refreshed; genuine12/14 participation/production eligibility remain unestablished. |

Direct-share15 accepts bounded temporary native receipt leases for ZIP or separate transcript/attachments. A distinct-UID private provider, actual Android share sheet, cold/warm intake and no-grant recovery pass on signed minified QA. Three outputs saved with one independently embedded/indexed JPEG date; TXT/PDF message-date verification is not claimed. Debug private-discard files were inspected; **minified private discarded bytes remain UNVERIFIED**. Own public rows/files and QA/helper packages were removed and settings restored.

## Bounded imports and retained data

Native extraction streams the original granted URI and does not copy the ZIP. Limits are 20,000 entries, 2 GiB per entry and 8 GiB cumulative uncompressed bytes; TXT samples are 64 KiB each/16 MiB together and the selected transcript parse is capped at 16 MiB. Entry metadata and samples still consume bounded memory, and extraction/metadata scratch files require actual free space. No guarantee is made that every archive below the hard limits succeeds on every handset. See [technical notes](TECHNICAL_NOTES_ANDROID.md) for the exact format and destination policy.

Cancellation and timeout preserve already published files and report remaining outcomes separately. Cleanup can fail; such failures must remain visible instead of reporting a clean cancellation. Failed/cancelled private working files may remain for retry until discard/cleanup. Removing cache does not delete the user's already saved outputs. Settings/history/save records are local atomic JSON, not a database; a failed read/write is not permission to erase previous data.

## Dependency audit

The preparation snapshot is **11 package findings (9 moderate, 2 high), down from 37**. Reported remaining chains are build/development tooling; source-path reachability review does not mean all dependencies or future inputs are harmless. Re-audit the locked graph after changes and preserve per-package dispositions. Incompatible cross-major overrides and `npm audit fix --force` are not accepted remedies: the earlier suggested Expo 52 downgrade would undo the SDK 55/RN rebuild baseline.

## Release handoff

Use the [release checklist](PLAY_RELEASE_CHECKLIST.md), [upload steps](PLAY_UPLOAD_STEPS.md), [tester guide](TESTERS.md) and [external signing rules](ANDROID_RELEASE_SIGNING.md). Use the exact code 16 AAB/QA files in `dist/play/native-launcher-release-20261120/`; earlier binaries remain historical. The original eight PNGs retain historical code9 provenance. EN still uses its original four; the new Hebrew listing uses six fresh QA14 split posters plus a localized feature. [Current provenance](../store/play/owner-followup-20261120/store-he/README.md). These are synthetic QA captures, not private owner-export acceptance. The final foreground demo is freshly recorded on code 11, with separate code 11 artifact/runtime receipts. Confirm source, package, versionCode, SHA256, existing upload certificate, manifest and 16 KiB checks before upload. Routine testing installs only **com.menis10tec.chatstamp.qa**.

## 2026-11-19 portrait availability fix

Code 12 makes portrait hardware explicitly optional while retaining the activity's portrait request. Clean-prebuild/merged/final AAB/APK policy and independent AAPT 2 agree; internal/Alpha checks showed ready and 16 changes entered review without the original issue. This changes installation eligibility, not proof of every form factor. Exact 12 wide 1280×800 dp five-file/date handling passed on the API 36 emulator; arbitrary tablet/Desktop/TV/car/XR runtime is not certified.
