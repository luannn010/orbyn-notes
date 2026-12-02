# Architecture

The web beta implementation is local and has not been released.

Orbyn Notes will follow Orbyn Planner's shape: one web UI (React, Vite and TypeScript) shipped as a web app and as Tauri 2 apps for desktop and phone, on the device core from [orbyn-engine](https://github.com/orbyn-dev/orbyn-engine). Notes are records in their own zones, encrypted on the device before upload and synced through the engine. Each device keeps the whole library and works offline.

Rules that change go in this file with the change.

## Single-browser web beta

### Opt-in ecosystem sync test

`VITE_ECOSYSTEM_SYNC=1` enables the development-only, trusted-account integration
described in [the local sync test contract](../web/docs/ecosystem-sync-test.md).
It is disabled by default and never enrolls an account-free workspace. Notes and
Planner use the same configured Engine account with separate approved devices,
keys and local databases. This does not replace the installed desktop builds.

The library writer atomically stages immutable per-note edit events with local
changes. Only this device's `notes-sync:<device UUID>` and
`notes-links:<device UUID>` zones are uploaded; local library, collections,
history and approval zones stay local. Causal branches preserve concurrent edits
as separate notes. Remote materialization uses local revision fences, and failed
commits retain drafts. Reads do not advance the persisted engine generation.

Notes reads Planner task records without writing task content. Planner reads
encrypted relationship references and a cached note title, and skips note-body
zones. Account-bound links use configured app destinations, never remote URLs.
The stream is append-only and bounded; erase is blocked while enrolled. Device
removal pauses this test instead of continuing under keys a removed device held.
Production key rotation, stream compaction, unlinking and automatic backlink-title
refresh remain deferred. Bearer tokens remain in memory; local grants still allow
offline reopening, and signing in again resumes network sync.

Desktop workspace operations retain their close-guard proxy while sync uses the
original registered store identity. Incoming references can promote a validated
v2 library to v3 in the same transaction that materializes the note and builds its
reference index. Relationship writes share the library's read-only and epoch
fences. Offline relationship retries reuse the committed ID and show the local
chip before upload; network status remains separate. Deleted Planner zones clear
pending key state. Sign-in preserves pending backlink targets and configured app
subpaths; a missing note is reported after a completed pass and retried later.

`web/` contains the React/Vite/TypeScript application. The UI consumes the
`NotesStore`, account and Markdown-transfer interfaces in `src/domain/contracts.ts`,
plus the library and collections interfaces in their owning modules.
Domain, persistence and account behavior are independent of the presentation layer.
The structured document supports paragraphs, headings, lists, task items and links.
Search projects active Note titles, textual content and tags, saved Clips, and
actual Study card directions. Its integration/native qualification remains open.

The engine revision and generated artifact provenance are pinned in
`web/engine-pin.json`. Generated TypeScript contracts and the browser WASM package
use the recorded engine base. The current WASM build adds the reviewed local-zone
purge source patch recorded separately in that pin; it is not presented as part of
the base commit. Engine code retains its MIT/Apache notices.
Authentication uses real OPAQUE and engine device keys; fixtures are test-only.
New accounts use the engine's existing invite and email-verification protocol.
Existing accounts use its sign-in, second-factor and pending-device protocol.

There are no Notes uploads in the default beta build. The opt-in ecosystem test
above is a separate development configuration. One account's whole local library is
held in an engine snapshot sealed with its device keys. IndexedDB holds the sealed
keys and snapshot with a non-extractable WebCrypto HMAC key used to derive the
wrapping secret. Plaintext notes and persistent bearer tokens are not stored in
localStorage, application caches or diagnostics. Reading, changing and committing
the sealed library occurs within one IndexedDB read/write transaction, with
revision checks so competing edits do not silently overwrite each other.

Saved means that the encrypted local write committed. A failed write retains the
visible draft, reports the failure and offers copy/retry. A revision conflict
preserves the saved version and the attempted draft; a conflict copy is a new note.
Other tabs re-read after a committed change. Sign-out broadcasts a local lock and
clears decrypted views; erasing notes is a separate account-scoped action.

A successful trusted account flow may retain a local-access grant, bound to the
stored account, device and signing public key. This grant lets an already-used
browser reopen its library offline. It is not an HTTP session or evidence of
current server authorization. Network bearer tokens remain in memory, pending
devices receive no local grant, and explicit sign-out removes the grant. Browser
data deletion removes the keys as well as the library; this beta has no synced or
recoverable server copy. Exported Markdown is readable outside the app.

Markdown file reading admits each file separately after the existing 100-file
and 10 MB eligible-batch preflight. Files above 2 MB, unsupported extensions,
read failures and parser or document-structure failures are named in the import
review while valid files remain ready. Nothing is written until the user confirms.
The atomic `parseMarkdown` API is unchanged for other callers; Workspace uses
`readMarkdownFiles` to collect per-file results. Node/depth limits are retained,
and admitted bytes remain charged even after a read or parse failure.

An account-mode local grant rejected as `local_access_invalid` returns to the
existing signed-out entry so password authentication remains available. This
does not delete saved keys or grant access to Notes; a verified session is still
required before opening the store. Other bootstrap failures and local-workspace
failures retain the existing retry screen.

Lock invalidates account-request results and aborts their transport, including
response-body reads. Operations remain serialized until cancellation settles;
aborting a request does not undo any server-side effect.

First-device trust is rooted in the account server. If verification succeeds but
the local commit fails, the browser retains the original sealed signup keys for
password-authenticated recovery. A verification-attempt marker selects those
keys; it is not cryptographic proof that email verification succeeded. Recovery
still requires successful OPAQUE authentication and a trusted server response,
and never replaces an existing local device record. Established-device approval
requires the engine's verified ceremony. A sealed approval checkpoint is committed
before acknowledging its one-use code, so a failed subsequent write can retry.
Approval retries validate the sealed checkpoint in the latest device snapshot
and preserve that snapshot, including later edits and erase epochs. A first
checkpoint write requires the captured device generation and no existing
snapshot. Merging a new approval into existing local data is unsupported by the
current engine interface; this path fails closed without replacing saved data.
Cancelling an approval completes the local lock when the server confirms it is
already expired (`410 approval_expired`); other cancellation failures remain errors.

The production service worker precaches a versioned application-shell allowlist:
HTML, JavaScript, CSS, fonts and WASM. It never caches account/API requests, notes,
sessions or generated exports. New workers wait for old windows to close rather
than replacing a running editor. IndexedDB schema changes require separate
compatibility review; changing the shell cache does not migrate user data.

## Library and local collections

The Notes store optionally supports atomic creation batches of up to ten notes.
Multi-note batches admit at most one million serialized input UTF-16 units;
an individually valid larger note can be created alone. Every entry carries a
stable creation ID and the original library epoch. Exact retries return the
existing notes without another encrypted write; conflicting IDs reject the
whole batch. Existing metadata, link-index and source-anchor maintenance remains
inside the library writer.

Markdown import validates the complete selection before writing, captures its
original epoch and retains creation IDs for retries. It uses chunks of at most
ten notes and one million serialized input units (larger valid notes run alone),
also bounded by existing link-scanner work limits. Stores without the optional
batch capability use sequential creation with the same stable IDs. The review
dialog yields between chunks and keeps Cancel available. Cancellation retains
operation guards until settlement and counts a late committed chunk. An
uncertain result retains the remaining plan and warns that the final batch may
already be saved; retries do not allocate replacement IDs.

Batch cancellation aborts the IndexedDB transaction before commit. Its terminal
event determines whether the batch committed or was cancelled; a late abort
cannot turn a committed write into cancellation. A post-commit notification
failure remains an uncertain result and can be retried with the same creation
IDs and epoch. Other store mutations keep their existing contracts.

The library writer owns `notes-local` and `notes-library-v1` in the same encrypted
snapshot transaction. Its catalog records pins, exact tag names/colors, bounded
immutable note versions and mutation receipts. Renaming or merging tags changes
membership atomically; restoring a version restores its title/document while
retaining current tags and pin state. Trash has explicit restore and empty actions;
the current implementation does not automatically purge notes after 30 days.

The reader retains the known optional tag-management fields `pinned` (boolean)
and `order` (nonnegative safe integer), plus `tag-pin` and `tag-reorder` receipts.
Only reorder receipts receive the bounded allowance for all catalog tag IDs;
other unknown fields, actions and invalid values still fail closed. Opening an
existing library does not rewrite its encrypted snapshot.

The account-scoped `CollectionsStore` owns `notes-collections-v1/workspace`. Study,
the sealed Journal envelope and Clips share its epoch/revision CAS and one writer.
Collection schema3 supports anchored Study sources alongside legacy sources;
schema2 introduced Clips. Strict schema1 or schema2 validation precedes pure
read normalization; the first successful write persists schema3. A read alone
does not rewrite an existing record. Unknown versions, wrong authenticated
record types and corrupt payloads fail closed. The size cap adds exactly
the empty Clips field's UTF8 overhead to the schema1 cap, preserving readability
for valid legacy payloads at that boundary. Writes still reject capacity overflow,
including growth in a revision's serialized digits, without changing storage.

Study persists decks, Basic/Reversed/Cloze entries, derived cards, review events
and preferences. Its current scheduler is versioned `orbyn-interval-v1`. Grades
and Undo use durable event identities and revision checks. Daily admission uses
the stored local timezone and day-start boundary. CSV transfer handles the
rendered front/back text and tags as independent rows. Import creates new Basic
cards; original card types, scheduling history and source anchors are not
restored. CSV is not a complete Study backup or Anki history transfer.

Cloze validation, card content and search share one incremental marker scanner.
Markers use `{{id}}` or `{{id::answer}}`, with 1–100 ASCII letters, digits,
underscores or hyphens in the ID. Inline answers are literal until the first
`}}` and must equal the saved blank answer; malformed or unmatched braces remain
prose. Unknown, duplicate or missing blanks are rejected. Streaming consumers
reserve before scanning or comparing at most 4096 UTF-16 units per operation.
CSV diagnostics count CR, LF and CRLF as physical line endings, including inside
quoted fields, while preserving the quoted field contents.

The Study settings form borrows that same account-lifetime Collections owner.
An explicit Save patches only edited preference keys under epoch/revision checks;
conflicts retain raw edits and require a deliberate reload before retry. An
unconfirmed save is checked by reading the actual saved values, without replaying
the write. Dirty forms guard local navigation and native close. Owner closure,
account lock and epoch replacement clear their draft and pending continuations.
Caps apply to the next normal queue and do not replace a held queue or its captured
answer time. Due repetitions of already admitted cards and explicit Study more can
exceed the caps. The day-start hour changes derived daily grouping, leaving review
timestamps, schedules, stored timezone and algorithm unchanged. Visibility changes
follow a committed snapshot. The Undo toast uses a separate monotonic presentation
clock, paused by hover, focus, hidden documents or covering UI; expiry changes no
review event or Undo authority. Reminder delivery and connected Study services
remain incomplete.

Review motion retains only scoped card/entry IDs and revision scalars. Outgoing
text is resolved from the current authorized snapshot, and an edit, removal or
scope change retires the phase. Reveal timestamps and confirmed review history
advance through their existing domain actions; visual completion never writes
either. Grading is admitted only after the answer has finished entering. The
toast's separate exit phase does not create a second dwell clock or an Undo
deadline.

Study subscribes to internal lock, genuine owner-close and observed epoch events
before its first read. These callbacks synchronously clear private projections
and retire pending read/commit generations. Recovery explicitly asks the parent
to open a fresh owner under the existing navigation guards, rather than retrying
a closed handle. Another owner's erase can commit before this owner reads the
new epoch; synchronous clearing is guaranteed at local observation, not at an
unobserved remote commit. Cold-loader tickets belong to that same owner lifetime.

Study source creation uses the existing library snapshot writer to commit the
entry, derived cards, source anchor and retry receipt atomically, with both
library and Collections revision checks. Library metadata schema2 adds anchors
and separate bounded source receipts; strict schema1 migration adds exactly the
two empty fields' serialized overhead to its size cap. No fourth zone or
IndexedDB schema change is introduced. Anchor creation lineage survives receipt
pruning, and its current mapped revision is separate from its creation revision.

The editor supplies actual ProseMirror steps from an acknowledged saved base.
The writer replays and verifies those steps against the exact saved and final
documents before mapping attached passages. Supported surrounding edits and
formatting retain attachment; replacing selected content, including identical
text, detaches it. Unproved document or history replacements also detach it.
There is no quote-search fallback. Proof and combined anchor-mapping work have
explicit bounds; exceeding them requires an explicit replacement decision.
That confirmed recovery uses `NotesLibrary.replaceDocument`, which invalidates
attached sources even when the final document bytes are unchanged. It is a
distinct writer operation; ordinary metadata saves cannot stand in for it.
Source resolution reads the authenticated note, library and Collections state
together and rechecks freshness before the target editor validates and highlights
the passage. Unavailable and legacy sources cannot claim a verified highlight.
Create Undo has a separate stable retry identity and the original five-second
admission deadline; changed cards, schedules or anchors reject Undo. The source
UI and remaining design-frame qualification are still being verified locally.

Journal uses a separate passphrase and non-extractable AES256-GCM key derived with
PBKDF2-SHA256, 600000 iterations. Fresh IVs and account/collection-epoch associated
data bind each envelope. General Notes search, history and Markdown export do not
include Journal plaintext. The vault removes its plaintext projection before
awaiting lock encryption and checks overdue absence on return as well as on timer
delivery. Unsaved body, habit-form and link-form intent can be retained in paired
encrypted recovery within that window; reopening requires real passphrase proof.
No browser restart recovery of these uncommitted forms is promised. JavaScript
strings cannot be guaranteed to have been physically erased from process memory.
Exports are deliberate readable files with manual-recovery limits.

Habit streak details are derived inside the unlocked Journal view from real civil
completion dates. A checked selected day ends its run there; an unchecked day may
retain the consecutive run ending exactly one day earlier. Creation and archival
bounds apply, and a missing or undone date breaks the run. UTC calendar ordinals
avoid daylight-saving arithmetic; no streak is persisted or shared with Study's
day-start preference. Descriptions identify the actual through-date. Count feedback
retains only outgoing numeric scalars within the unlocked subtree and disappears
synchronously when that private owner closes.

The calendar shades absolute completed counts: zero, one or two, three, and four
or more. It retains exact historical completed/eligible totals. The last legend
label becomes `4+` only when a displayed actual count exceeds four. Feedback uses
the vault's protected draft, including a retained draft after a failed write;
durable Saved status still requires the existing encrypted commit acknowledgement.

Clips stores validated HTTP(S) links and optional actual pasted text. It does not
fetch a page as part of local Save link. Duplicate comparison uses a separate
canonical URL; the validated original URL is retained. Read/read-later/archive
flags are independent. Prepared mutation input is captured before asynchronous
work and fingerprinted, with stable operation identities retained for explicit
unknown-result reconciliation. Durable bounded receipts distinguish changed and
no-op operations. A receipt-only no-op increments the collections revision while
leaving the clip revision unchanged. Create Undo requires the original unmodified
clip and expires five seconds after atomic admission, without restarting on replay.
Clips export includes complete JSON, readable items and recovery guidance.

Each store captures the account lock generation. Same-identity reauthentication,
sign-out, closure and collection epoch changes revoke old asynchronous work.
Views clear held drafts and generated downloads on invalidation. A previously
prepared operation is never silently adopted into a new collection epoch.

Whole-workspace erase validates the existing owned records and captures their
revisions before purging exactly the three content zone owners. The producer
purge removes their keys and cached uploads as well as current records. Fresh
keys, empty replacement records and new epochs commit atomically in the same
IndexedDB transaction. Account/device identity, trust/protection, the separate
approval checkpoint and unrelated zones remain. Failure preserves the previous
snapshot. Replacement stamps retain the required round-trip clock watermark
under the producer's normal future-stamp policy; the generic bare purge API has
only a live-instance clock guarantee. External exports and other copies are not
wiped by local erase.

## Windows shell and remaining scope

The local Windows build embeds the web UI and WASM in a Tauri2 shell. Use without
an account opens an isolated encrypted workspace under a non-email device-record
key; it creates no server account, token or trust grant. Its existing wrapping and
snapshot format is unchanged. Browser, desktop and signed-in libraries are not
copied or merged. Native startup skips service-worker registration; web caching
keeps its existing behavior. The packaged local build has no backend endpoint.

New note opens an in-memory draft. The first meaningful text or starter creates a
note under a caller-generated UUID. Retrying an identical revision1 create returns
the existing note; different content or a later revision fails instead of being
adopted. Subsequent writes use normal revision checks. Initial empty/tag-only
drafts never enter the library or Trash. Starter hints are presentation only.
An admitted workspace module change retires the temporary new-note editor.
Untouched drafts require no write; committed notes remain in the library.
Pending writes and unsaved changes still block navigation through the existing
close guard before the editor can be retired.
Undo on an already committed starter clears the same note using CAS; it does not
silently delete its record. Reference: artifact b66f1d8, frames new-note,
new-note-states, new-note-starter and new-note-phone.

Quick note is a separate account-scoped plaintext editor with the same encrypted
store, failure recovery and one draft UUID. Ctrl+Shift+N (Command+Shift+N on macOS)
is registered natively; browser builds explicitly offer an in-browser fallback.
Main close hides its window after save admission, while Quick close destroys its
capture after admission. Successful hide releases renderer freezes. Menu/tray
Quit seals capture creation and waits for nonce-bound approval from both windows;
denial or timeout releases freezes. Owner transitions take a native lease while
Quick is closed. Per-window events target the intended window. Windows webview
creation runs off synchronous event/command callbacks to avoid WebView2 deadlock.

Open in Notes sends a note ID, owner scope and UUID token, never note text. Main
fetches the note and admits navigation through Study/current-draft guards before
clearing covering UI and acknowledging. Renderer and native sides correlate every
result, timeout and late callback with that request. Only the current saved
revision can be handed off; copying a failed draft permits closure, not handoff
of an older revision. Reference: artifact b66f1d8, quick-note/quick-note-states.

Native export uses a save dialog and opaque one-use destination grants. The
renderer does not receive paths; binary ZIP payloads use the same bounded write
and cancellation/freshness checks. Validated HTTP(S) links open in the OS browser;
external native navigation and arbitrary new windows remain denied. See
[Windows boundaries and build instructions](windows.md). Local builds are not a
public release or completed release qualification.

Still incomplete: cross-device sync, attachments, Planner linking, per-note
protected locks, browser extension capture/extraction, reader highlights,
clip-to-note bridge, full Study source-selection qualification, FSRS/Anki transfer,
agent integrations, public sharing, other native platforms and billing. These
integrations remain explicitly Planned; fixtures do not count as working services.


## Sidebar width

Wide browser and native layouts (at least 900px) share a live sidebar resize
separator. Width is 180–420px, default 224px, stored under `notes.sidebar-width`
in device-local storage; storage denial keeps an in-memory preference usable.
Narrow drawers remain 224px and have no resize rail. Hiding/showing the wide
sidebar retains its width. Pointer capture is retired on cancellation, lost
capture, blur, disable and unmount without changing document/body styles.
The separator supports 16px Left/Right steps; double-click or Enter resets 224px.
This is a layout preference and does not navigate, save content or remount actors.
The design source is revision 95bd47e899600c0f038a7d4622a40cfc61d063e2,
Notes `sidebar-dragging` and Components `window-title-row`.


## Native title-row surfaces

The native 42px caption row contains sidebar visibility, guarded Back/Forward,
workspace breadcrumb, centered Notes identity, Menu and native caption controls.
Editor actions remain in a separate row. The sidebar can be pinned open or used
as a hover/focus rail; Settings uses the same navigation surface with a single-row
search field. Session-local history retains navigation IDs/filter state, never documents or
cross-account history, and does not remount editor actors. Existing Study, note-save and privacy guards own admission.
Reference: approved Planner-style desktop adaptation and Notes artifact b66f1d8;
existing layout-desktop/layout-narrow behavior is retained.


## Sidebar account header

The sidebar shows the actual account email beside a 24px initial avatar, followed
by the existing New note action. The initial uses the first Unicode grapheme of
the email; it is decorative and the full email remains accessible when visually
ellipsized. There is no profile photo, account menu or invented display name.
The single 29px row and 28px create button follow Notes `layout-desktop` from
design revision f610ced1da443b04699137333c1309925092fffa (Notes blob unchanged
from 95bd47e). Avatar C1 is #3b82f6 in Light and #60a5fa in Dark/Dim. Beta and
Local only remain explicit in the sidebar footer.

Every New note entry point shares one synchronous in-flight gate and tracked
write. Failure preserves the current route. A successful current-owner result
is deduplicated into the library, then navigation guards are checked again before
opening it. If new work blocks navigation, the created note remains in the
library with a truthful notice; it is not automatically opened later. Account,
store, unmount and observed epoch invalidations retire result/focus tickets.


## Sidebar selection presentation

Notes sidebar rows use 29px boxes with 1px gaps. A single pointer-inert,
aria-hidden highlight follows the actual admitted route row, using checked
untransformed layout offsets rather than a row index or the pressed button's
scaled rectangle. Same-layout selection moves 200ms; label color changes 150ms.
Reduced motion jumps the highlight while retaining the label-color fade.
Geometry/order/width/scroll/show changes settle immediately.

Workspace registers concrete buttons with content-free route keys or opaque
catalog IDs/current-only symbols. The controller retains DOM handles and scalar
geometry only. Owner invalidation synchronously hides and latches the controller,
clears handles/previous geometry and retires callbacks before projection clearing.
Only a successful current-owner library/list read admits a fresh ref generation;
a generic rerender cannot revive the old target. Ordinary same-scope reads do not
reset movement. ResizeObserver initial delivery does not cancel an unchanged move.
No route admission depends on motion completion and no heading/label snapshot is
cloned. Current-heading opacity remains a separately owned qualification gap.
Design revision f610ced1da443b04699137333c1309925092fffa: Notes `layout-desktop`
and Motion `sidenav` (Notes/Motion blobs unchanged from 95bd47e).


## Current route headings

Notes, Study, Journal, Clips and Tags share a content-free heading cue issued
only after a changed visible route is admitted by existing navigation guards.
The cue crosses CollectionsHost as presentation metadata; actual owners register
the current h1. A single CSS opacity animation lasts 150ms with no travel, both
in normal and reduced motion. It does not clone text, remount actors or delay
navigation. Initial load, same-row actions and ordinary content/count updates
stay static. Real cover/leave retires a cue; hidden actors cannot replay it later.

Current owner reads admit each route's presentation latch. Owner/epoch/account
invalidation synchronously cancels and clears registered effects before private
projection clearing. Admission rotates DOM registration separately from cue scope,
so a legitimate cold-route request after invalidation survives its fresh read.
CSS completion stays at opacity 1 without event/timer-driven route or focus work.

Journal's actual public locked/setup title may consume the entry cue, with
credential fields untouched. Unlocking does not replay it on the protected title.
Study consumes its existing 150ms content fade rather than adding a nested fade.
Search 240/170ms surface motion, review/Done, errors, Settings sections and the
absent native caption title remain separate contracts. The source is design
revision f610ced1da443b04699137333c1309925092fffa, Motion `sidenav`, Notes
`layout-desktop` and `lock`.


## Notes library toolbar geometry

The Notes list/grid/filter/Trash header uses a dedicated scoped toolbar. View
choices form a 28px segmented group with 24px buttons; the real sort select is a
single 28px control; Import Markdown/New note and Empty Trash use 30px controls.
The sort select retains its accessible name and existing CAS/disable behavior.
Explicit centered cross-axis alignment prevents a stacked form label from
stretching every action to the tallest control. Header title/count are inline;
the current h1 node and heading-motion ref are retained. Narrow/long-title layouts
wrap the actual actions without a fixed total header height. Import Markdown is
an existing beta action retained alongside the source main-toolbar controls.
All CSS is scoped to Notes library classes; other action groups, dialogs and the
native caption/editor toolbar retain their own geometry. Design reference:
f610ced1da443b04699137333c1309925092fffa, Notes `library-list`, `library-grid`
and `empty-library` (blob 706a8d07e5ccfb77850f4a490ab38e0c90a31a04).

## Shared formatting and Markdown source controls

Markdown import rejects images with the source filename instead of discarding
their URLs. Paragraph exports use readable soft breaks where Markdown preserves
them; literal edge/consecutive newlines remain entities to retain their text.
The shared label/source escaping contract is unchanged.

This Markdown projection reports underline formatting, adjacent same-kind list
boundaries, collapsed empty paragraphs and line breaks inside inline code as losses.
Direct export rejects them with
an explicit reason. Authorized Notes bundles include readable Markdown, report
these losses in README.txt and retain the exact documents in notes.json for
manual recovery. A single empty document or empty task remains exportable.
Loss detection runs during the existing render traversal; output admission counts
soft-break indentation and retains the existing work limits.

`EditorFormatting` owns formatting popovers and a transient Markdown source draft;
`markdownSource` converts only supported structured content and preserves the note's
already-admitted references. Unsupported content is rejected rather than flattened.
External link destinations must survive the actual Markdown parser exactly before
source mode is admitted. Destinations the parser normalizes remain in Rich view;
unrelated source edits must never change an existing link target.
Source editing is disabled by default. Enabling it requires an explicit
`sourceEditing: true` and an `onUnsavedChange` callback: the application surface
must bind that callback to its navigation/save guards before exposing source mode.
The component's native-close guard does not replace the owning route's admission.
RichEditor admits source editing only for Notes with an owning unsaved callback.
Saved-note and New Note owners include raw Markdown and tag drafts in their
navigation, close and destructive-action guards. Journal and unowned editors
retain Rich view only; presentation preferences stay device-local.

## Account-free sample workspace

Account entry remains the default. Its explicit sample action mounts a lazy,
separate host and unmounts the account/store lifecycle. Sample Notes, Journal,
Study practice and Clips use disposable React state, with no account identity,
real store, protected Journal vault or article-fetch adapter. This is an
interactive demonstration, not an account-free persistent library or beta
qualification fixture. Edits survive module navigation and reset on exit/reload.
Appearance changes are temporary and restore the prior root attributes on exit.
Settings exposes the seven existing sections without opening an account or a
protected store. Sample editor and appearance preferences stay in memory, and
the previous editor CSS properties are restored on exit. Study, Journal locking,
and data export are unavailable in the sample.

## Compact tag editing

The `library-tag-pills`, `library-tag-pills-filtered` and
`library-tag-pills-narrow` frames (Orbyn Design revision `8644e10d`) show
individual hashtags in the desktop note picker and below the note title.
Activating a saved pill uses the guarded workspace tag filter and focuses the
library heading. The picker row has separate controls for opening, pinning,
and filtering. An unsaved new note displays its tags without navigation.

Add tags and Edit tags open the existing comma-separated inline field in saved
notes and normal New Note creation. A newly typed comma
followed by a space confirms complete tags and keeps focus ready for the next.
Tab applies the unfinished tag and focuses the writing area; Enter and blur also
apply through the existing revision-checked save. Escape discards unfinished text
while retaining already confirmed tags. Mid-list edits before an unchanged suffix
remain a full-list draft until explicitly applied, preserving untouched tags.
Pending edits, including deleting every tag, participate in close and navigation
guards. Read-only and concurrently changed tag lists reject edits.
Quoted fields preserve existing comma/quote/case/Unicode identities. Legacy tag
names containing line breaks remain untouched and require a rename through Tags,
because HTML single-line fields would otherwise strip those characters. Quick
note keeps its existing capture controls. The encrypted tag schema is unchanged.

### Streaming search normalization

Search compares NFC followed by default full case folding across contiguous text
nodes and transport chunks. An unfinished normalization cluster is retained until
a safe boundary or field end; semantic atoms flush it before separating matches.
Small finalized spans share bounded transform batches, which also flush at field
and semantic endings before their results are returned.
Highlight offsets refer to the original UTF-16 source, including composed or
reordered sequences.

Normalization retains the existing indivisible-work limit. A degenerate cluster
that cannot fit the 4096-unit conservative scalar reservation fails the search
operation explicitly before its carry is joined or normalized. It is not truncated
or reported as a complete non-match, and stored notes remain unchanged.
