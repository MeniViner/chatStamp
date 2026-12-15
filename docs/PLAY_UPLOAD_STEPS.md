# chatStamp — Google Play continuation

## Current checkpoint — 13 December 2026, local conversations and reference-based media 0.2.9 (23)

The signed 0.2.9/code23 production AAB is in `dist/play/release-0.2.9-23/` (23,289,081 bytes, SHA-256 `f9f9d7c7deb707ec8d8f12d93da21ae89174418a076238b999148a942dcd8999`). It adds the durable local conversation archive, overlap-aware transcript merging, incremental exports, a searchable conversation viewer, participant identity, Android per-app locale configuration and exact locale settings launch. GitHub PR #4 merged as `80ae5bdc19cd11f993866f3bafe26f8f882b56c5` and tagged `v0.2.9`. The bundle was uploaded through the Android Publisher API to **Internal testing** and **Alpha**; both tracks report 0.2.9 (23) `completed`, while production is empty. The superseded 0.2.8 (22) testing candidate had added the conversation library and incremental exports. Physical-handset verification, real WhatsApp exports/Gallery order, Play review/availability and actual 16 KiB execution remain **UNVERIFIED**.

## Previous checkpoint — 12 December 2026, contact files filter 0.2.7 (21)

The signed 0.2.7/code21 production AAB is in `dist/play/release-0.2.7-21/` (23,302,709 bytes, SHA-256 `039b62ceff17f92d10cd0122e420db3345f6995a291879196d0309e75d9ebe90`). Contact files (`.vcf`) now have their own dedicated **Contacts** tab in the selection screen, separate from **Documents**. The bundle was uploaded through the Android Publisher API to **Internal testing** and **Alpha**; both tracks report 0.2.7 (21) `completed`. Google Play review/availability to testers and installation on physical handsets remain **UNVERIFIED**.

## Previous checkpoint — 11 December 2026, remembered date filters 0.2.6 (20)

The signed 0.2.6/code20 production AAB is in `dist/play/release-0.2.6-20/` (50,882,935 bytes, SHA-256 `b006a25fb5dbb63485517aa03392f23a966c66011d87cffc78aebd73f0b3faeb`). The selection screen now remembers a lower-bound message-date filter and sort direction per chat, offers All/Today/Last 7 days/Last 30 days/Since last export presets, and clears with **Show all**. An explicit clear no longer falls back to the newest history export. The bundle was uploaded through the Android Publisher API to **Internal testing** and **Alpha**; both tracks report 0.2.6 (20) `completed`. Google Play review/availability to testers and installation on physical handsets remain **UNVERIFIED**.

## Previous checkpoint — 11 December 2026, automatic ChatStamp folder 0.2.5 (19)

The signed 0.2.5/code19 production AAB is in `dist/play/release-0.2.5-19/` (50,878,261 bytes, SHA-256 `0d733cb56abfeb08ddd98076e0a32f9166f7b8674a73280061c4271d94e5d7a4`). The default save flow no longer asks for folder access: exports are written through MediaStore to `Download/ChatStamp/<export>`. Choosing another destination in Settings still uses Android's folder picker once and reuses that grant. The bundle was uploaded through the Android Publisher API to **Internal testing** and **Alpha**; both tracks report 0.2.5 (19) `completed`. Google Play review/availability to testers and installation on physical handsets remain **UNVERIFIED**.

## Earlier checkpoint — 10 December 2026, corrected export 0.2.4 (18)

The signed 0.2.4/code 18 production AAB is ready in `dist/play/release-0.2.4-18/`, with a bilingual release note and exact owner upload steps in its README. Static release validation and isolated minified QA saves in both layouts passed. **It is not uploaded or active on Google Play.** A local credential search found no usable chatStamp Android Publisher service account, and the existing cached OAuth token lacks the required scope. The owner must upload the bundle to Internal testing and, if the friend uses it, promote the same code 18 to the existing Alpha closed track. Verify both track states before testing through Play; do not infer real export or Gallery success from the synthetic QA run.

## Current checkpoint — 22 November 2026, design pass 0.2.3 (17)

chatStamp **0.2.3/code17**, source `5c1f2e5` (branch
`claude/revanced-design-chatstamp-7834de`): ReVanced-style design language and
bubble chat reader. Signed AAB SHA256 `3b5494d1…f318` passed `verify-release.py`
with the existing upload certificate. The owner uploaded the AAB in Play Console
(the browser tool cannot upload files over 10 MB). Internal 17 is available to
internal testers (22 Nov 02:44 local) with EN/HE notes; the same bundle was
promoted to Alpha (full rollout) and sent for review: **Changes in review**,
quick checks running. No closed approval/availability or Play installation of 17
is claimed. No tester, country, listing or production-access change.

## Previous checkpoint —21 November 2026, installed launcher icons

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

## Earlier checkpoints and continuing acceptance

Current package **com.menis10tec.chatstamp**, app **4975002762311404414**, developer **menis 10tec /5615073583807067044**. Existing upload key retained. The owner approved both creation declarations and IARC for this record; no additional agreement is pending.

## Current Console result —20 November 2026, code15

**Latest checkpoint, 2026-11-20 — direct sharing 0.2.1 (15):** Exact source
45f27382b64d7e7fa688747eea3a42659e9bb61f passes full smoke, source CI and signed
production/isolated minified QA checks. Actual Android share-sheet raw files,
cold generic ZIP, warm replacement, no-grant recovery, Hebrew six-page guide and
3saved/1verified/0failed save were observed on the owner-selected API36 emulator.
This is synthetic transport acceptance, not an actual WhatsApp/owner export.
Internal15 is available; same AAB promoted to Alpha100% and both submission steps
completed. Final publishing heading **Changes in review**, quick checks running.
Previous active closed14/178countries remains the confirmed baseline. All five
list assignments remain checked, including friends/family; no invitations resent.
Fresh [report](../dist/play/direct-share-0.2.1-15-20261120/README.md) and
[release products](../dist/play/release-0.2.1-15/README.md). Actual WhatsApp,
physical15, fresh Gallery ordering,16KiB execution, minified private discarded bytes
and genuine tester eligibility remain UNVERIFIED. PR1 remains open/unmerged.

## Prior code14 distribution and artwork checkpoint

New app **4975002762311404414 / com.menis10tec.chatstamp**: fresh20November readback shows **Alpha14(0.2.0) ACTIVE**,178country/region entries. Production14 was installed through actual native Google Play on the connected Samsung A30 and opened; installer readback is **com.android.vending**. Its existing device account was added through one new **internal-only** list; original five closed-list assignments remain. The earlier bilingual chatStamp invitation to20unique addresses retains its SENT/exact-recipient verification. Six fresh Hebrew QA14 split posters and a localized feature remain saved in iw-IL. The latest **three store changes are in review**: replacement default icon and support-address-only EN/HE full-description edits. Both per-app support fields separately published as menis10tec@gmail.com without a new binary. Existing banners/screenshots and all other copy are unchanged; the matching Tank Malle logo remains a local-only approval proposal. Earlier today the Dashboard showed1opted-in tester; that count was not refreshed after artwork submission and no qualifying12tester/14day period or production access is claimed.

- Exact signed 0.2.0 (14) AAB: `dist/play/release-0.2.0-14/chatstamp-0.2.0-14.aab`, 50,961,179 bytes, SHA256 `4cd84aa5a6e54bd831cbd0bc3bf138e0f113ad5c8f2f2acfc9c5666b24fe83b5`. Source 9e6c28f11117e8a6ff6531ccab874192c55cc61a. Play accepted/processed it; later different bytes need code 15+.
- Internal 4701429810228968626 shows 14 available to internal testers, released 20 November 03:36 local. Link: https://play.google.com/apps/internaltest/4701429810228968626 . Actual native Play installed14 on the Samsung A30; package/version/installer and launch were read back. The device account joined internal, not qualifying closed testing.
- Alpha 4699420811279917961 uses that same uploaded 14, 100% closed rollout, en-US/iw-IL release notes. Fresh Alpha summary now shows14 ACTIVE,178country/region entries. The latest review contains three store-metadata changes (new default icon and EN/HE support-footer edits), with no new AAB.
- All five lists were freshly read: list1(4), list2(7), Tank Malle – Internal(1), friends(6), family(2), exactly 20 unique addresses. Assignments were preserved. No private address is in Git/evidence. One bilingual invitation sent and reconciled; no resend is needed.
- Actual eligible signed-in closed route: https://play.google.com/apps/testing/com.menis10tec.chatstamp →You are a tester plus download. Store: https://play.google.com/store/apps/details?id=com.menis10tec.chatstamp . The owner's initial download report alone did not identify a track.
- Dashboard:1 opted-in tester,12 continuously opted in for 14 days required, production-access button disabled. Email sends/list membership/installations do not establish this period.
- EN banner/four code9 screenshots and other text remain unchanged; the default icon and literal support-footer address are updated in the latest store continuation. Hebrew now has six1080×1920 split posters from fresh physical QA14 captures and one1024×500 localized feature. All seven new assets have per-asset AI labels because the posters contain the existing AI-created logo and the feature contains a new AI illustration; actual native UI remains untouched. FGS demo remains actual code11. [Current artwork and provenance](../store/play/owner-followup-20261120/store-he/README.md).
- Owner-approved IARC remains Completed; prior readback: ClassInd/USK All ages,ESRB Everyone,PEGI 3,IARC Generic/Russia/South Korea 3+, no descriptors;18+intended audience is separate. Contact meniviner@gmail.com. No new questionnaire or legal acceptance was needed for 14.

[Fresh 14 verification](../dist/play/owner-ux-0.2.0-14-20261120/README.md) in its [dedicated folder](../dist/play/owner-ux-0.2.0-14-20261120/). Earlier [IARC submission](../dist/play/iarc-submission-20261120/README.md) and [new-package setup](../dist/play/new-package-console-20261119/README.md) remain point-in-time history.

## Remaining work

1. Internal15 is available; Alpha15 is submitted/in review. Google review/publication of15 is external. The prior confirmed closed baseline is14. Do not resubmit identical changes or monitor on a recurring loop; resume on a material result or owner's request. Resolve any real finding without weakening artifact policy.
2. Volunteers must join using their assigned Google Account. Existing internal participants must leave internal before joining closed. Record genuine opt-in/opt-out dates, actual use and honest feedback privately. SENT proves submission to Gmail, not delivery or participation.
3. Complete the owner real-export acceptance in [TESTERS.md](TESTERS.md), including own WhatsApp cold/warm shares, same-ZIP duplicates/path stability, Gallery order/Details and private-byte inspection. Preserve [remaining limits](KNOWN_RISKS.md).
4. Request production access only after actual Console eligibility and genuine 12 tester/14 day participation. The observed 1 count does not establish a start/end time for a future qualifying interval. PR #1 stays open/unmerged.

## Superseded old entry

Old **4974511742201615518 /com.menis.chatstamp** cannot be renamed.19 November readback: internal 4700119235354966099 paused/inactive; Alpha 4699842536467818806 pause submitted/in review. Those old states were not refreshed today; effective closed pause is not claimed. Retain old records/assets and never permanently delete the app as a migration shortcut. Sandbox, private grants/history/settings, MediaStore ownership and tester qualification do not automatically transfer. Routine QA uses only com.menis10tec.chatstamp.qa. The owner explicitly requested actual Play installation; the previously absent new production package was installed and retained.
