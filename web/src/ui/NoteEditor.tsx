import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { registerCloseGuard, trackOperation } from "../desktop/closeGuard";
import { useDesktop } from "../desktop/DesktopShell";
import { useAutoGrow } from "./useAutoGrow";
import type { Tag } from "../library/contracts";
import type { Note, NotesStore, NoteDocument } from "../domain/contracts";
import type { EditorChangeTrace, EditorSourceCapture } from "./RichEditor";
import type { NotesLibrary } from "../library/contracts";
import type {
  SourceAwareNoteUpdate,
  SavedNoteSelection,
} from "../study/sourceContracts";
import {
  canonicalSourceDocument,
  fingerprintSourceDocument,
  verifySourceEdit,
  SourceCodecError,
} from "../study/sourceCodec";
import { SourceCardComposer, SourceCardNotice } from "./SourceCardComposer";
import type { SourceCardOwners } from "./SourceCardComposer";
import type {
  MakeCardResult,
  SourceAnnotation,
} from "../study/sourceContracts";
import type { EditorSourceTarget } from "./RichEditor";
import { RichEditor } from "./RichEditor";
import { message, plainText } from "./model";
import { storageCopy } from "./storageCopy";
import { Dialog } from "./primitives";
import { Menu } from "./Menu";
import {
  Check,
  Clock3,
  Copy,
  Download,
  FileText,
  Link2,
  LockKeyhole,
  Pencil,
  Pin,
  Share2,
  Trash2,
} from "./icons";
import { EditorTooltip } from "./editorFormatting";
import "../styles/note-editor-design.css";
import type { EditorNoteLinks } from "./noteLinkViews";
import { NoteLinksPanel } from "./NoteLinksPanel";
import { encodeNoteReference } from "../links/reference";
import type { NoteLinkCopyFormatter } from "../links/navigation";
import { NoteLinkError } from "../links/contracts";
import { CompactNoteTags } from "./CompactNoteTags";
import { PlannerLinks } from "../sync/Provider";
// design: notes/note-menu
export function NoteEditor({
  note,
  store,
  onSaved,
  onBack,
  onOpenTag,
  activeTag,
  onTrash,
  onExport,
  readOnly = false,
  pinned = false,
  onPin,
  onHistory,
  sourceWriter,
  sourceLibrary,
  source,
  noteLinks,
  formatNoteLink,
  active = true,
}: {
  active?: boolean;
  formatNoteLink?: NoteLinkCopyFormatter;
  noteLinks?: EditorNoteLinks;
  source?: SourceCardOwners & {
    target?: EditorSourceTarget | null;
    onTargetUnavailable?: () => void;
    onOpenCard: (entryId: string) => void;
  };
  sourceWriter?: SourceAwareNoteUpdate;
  sourceLibrary?: NotesLibrary;
  tagCatalog?: Tag[];
  readOnly?: boolean;
  pinned?: boolean;
  onPin?: () => void;
  onHistory?: () => void;
  note: Note;
  store: NotesStore;
  onSaved: (n: Note) => void;
  onBack: () => void;
  onOpenTag?: (tag: string) => void;
  activeTag?: string;
  onTrash: (n: Note) => void;
  onExport: (n: Note) => void;
}) {
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const [linksOpen, setLinksOpen] = useState(false);
  const linksCanClose = useRef<() => boolean>(() => true);
  const linksRequestClose = useRef(() => {});
  const linksReturnFocus = useRef<HTMLElement | null>(null);
  const [linkCopyNotice, setLinkCopyNotice] = useState("");
  const linkCopySequence = useRef(0);
  useEffect(() => {
    const stop = noteLinks?.service.onInvalidate(() => {
      linkCopySequence.current++;
      setLinkCopyNotice("");
    });
    return () => {
      linkCopySequence.current++;
      stop?.();
    };
  }, [note.id, noteLinks?.service]);
  async function copyNoteReference() {
    if (!noteLinks) return;
    const ticket = ++linkCopySequence.current;
    try {
      const ref = await noteLinks.service.reference(note.id);
      const formatted = formatNoteLink?.(ref.target) ?? {
        text: encodeNoteReference(ref.target),
        kind: "local-reference" as const,
      };
      if (ticket !== linkCopySequence.current) return;
      await navigator.clipboard.writeText(formatted.text);
      if (ticket === linkCopySequence.current)
        setLinkCopyNotice(
          formatted.kind === "local-reference"
            ? "Local reference copied"
            : "Link copied",
        );
    } catch (failure) {
      if (ticket === linkCopySequence.current)
        setLinkCopyNotice(
          failure instanceof NoteLinkError &&
            [
              "note_link_reference_too_large",
              "note_link_reference_unencodable",
            ].includes(failure.code)
            ? "This note can’t be copied as a link. You can still open it here."
            : "Couldn’t copy the link. Try again.",
        );
    }
  }
  const [sourceCapture, setSourceCapture] =
      useState<EditorSourceCapture | null>(null),
    [sourceStale, setSourceStale] = useState(false),
    [sourceReselect, setSourceReselect] = useState(false),
    [annotations, setAnnotations] = useState<SourceAnnotation[]>([]),
    [sourceNotice, setSourceNotice] = useState<MakeCardResult | null>(null),
    [sourceError, setSourceError] = useState("");
  const sourceIntent = useRef(false);
  const pendingSourceRestore = useRef<{
    capture: EditorSourceCapture;
    noteId: string;
    service: SourceCardOwners["service"];
  } | null>(null);
  // RichEditor applies editability in its child layout effect. Restore only
  // after the composer is removed in that same committed tree.
  useLayoutEffect(() => {
    const pending = pendingSourceRestore.current;
    if (!pending) return;
    pendingSourceRestore.current = null;
    if (
      !sourceCapture &&
      active &&
      !readOnly &&
      pending.noteId === note.id &&
      pending.service === source?.service &&
      pending.capture.isCurrent()
    )
      pending.capture.restore();
  });
  const sourceTargets = useMemo(
    () => annotations.map((item) => ({ key: item.entryId, ...item })),
    [annotations],
  );
  useEffect(() => {
    if (!source) {
      setAnnotations([]);
      return;
    }
    let active = true,
      sequence = 0;
    const read = () => {
      const request = ++sequence;
      void source.service
        .annotations(note.id)
        .then((value) => {
          if (active && request === sequence) {
            setAnnotations(value);
            setSourceError("");
          }
        })
        .catch(() => {
          if (active && request === sequence)
            setSourceError(
              "Couldn’t load linked passages. Your note was not changed.",
            );
        });
    };
    const stopInvalidation = source.service.onInvalidate(() => {
      sequence++;
      sourceIntent.current = false;
      pendingSourceRestore.current = null;
      if (active)
        flushSync(() => {
          setSourceCapture(null);
          setSourceNotice(null);
          setAnnotations([]);
          setSourceError("");
        });
    });
    const stop = source.service.subscribe(read);
    read();
    return () => {
      active = false;
      sequence++;
      stopInvalidation();
      stop();
    };
  }, [source?.service, note.id]);
  const [draft, setDraft] = useState({
    title: note.title,
    document: note.document,
    tags: note.tags,
  });
  useAutoGrow(titleInput, draft.title);
  const [tagPending, setTagPending] = useState(false);
  const tagPendingRef = useRef(false);
  const tagPendingChanged = useCallback((pending: boolean) => {
    tagPendingRef.current = pending;
    setTagPending(pending);
  }, []);
  const stepBatches = useRef<
      { id: number; before: NoteDocument; steps: readonly unknown[] }[]
    >([]),
    stepNumber = useRef(0),
    traceGap = useRef(false);
  const activeSave = useRef<Promise<void> | null>(null);
  const [replacementOpen, setReplacementOpen] = useState(false),
    [sourceLimit, setSourceLimit] = useState(false);
  const base = useRef(note);
  const latest = useRef(draft);
  const generation = useRef(0);
  const saving = useRef(false);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const copyInFlight = useRef(false);
  const desktop = useDesktop();
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [conflict, setConflict] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [navigationNotice, setNavigationNotice] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const duplicating = useRef(false);
  const leavePending = useRef(false);
  const navigationOwner = useRef<object | null>(null);
  useLayoutEffect(() => {
    const owner = active ? {} : null;
    navigationOwner.current = owner;
    return () => {
      if (navigationOwner.current === owner) navigationOwner.current = null;
    };
  }, [active, note.id]);
  const lastSaveFailed = useRef(false);
  const [duplicateBusy, setDuplicateBusy] = useState(false);
  const [formattingTarget, setFormattingTarget] =
    useState<HTMLDivElement | null>(null);
  const [formatDraftPending, setFormatDraftPending] = useState(false);
  const formatDraftRef = useRef(false);
  const formatDraftChanged = useCallback((pending: boolean) => {
    formatDraftRef.current = pending;
    setFormatDraftPending(pending);
  }, []);
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  useLayoutEffect(
    () =>
      registerCloseGuard(() => {
        if (
          formatDraftRef.current ||
          sourceIntent.current ||
          tagPendingRef.current ||
          dirtyRef.current ||
          saving.current ||
          duplicating.current ||
          copyInFlight.current
        ) {
          setNavigationNotice(
            tagPendingRef.current
              ? "Apply or cancel your tag edit before leaving."
              : "Your latest changes are only in this window. Save or copy your text before leaving.",
          );
          return false;
        }
        return true;
      }),
    [],
  );
  useEffect(() => {
    if (note.revision <= base.current.revision) return;
    if (dirty) {
      setConflict(note);
      setError("A newer saved version is available. Your draft has been kept.");
    } else {
      if (sourceIntent.current) setSourceStale(true);
      base.current = note;
      const next = {
        title: note.title,
        document: note.document,
        tags: note.tags,
      };
      latest.current = next;
      stepBatches.current = [];
      traceGap.current = false;
      setDraft(next);
    }
  }, [note.revision, dirty]);
  function change(patch: Partial<typeof draft>, trace?: EditorChangeTrace) {
    if (readOnly) return;
    if (patch.document) {
      if (trace)
        stepBatches.current.push({
          id: ++stepNumber.current,
          before: structuredClone(trace.before),
          steps: structuredClone(trace.steps),
        });
      else traceGap.current = true;
    }
    const next = { ...latest.current, ...patch };
    latest.current = next;
    generation.current++;
    dirtyRef.current = true;
    lastSaveFailed.current = false;
    setDraft(next);
    setDirty(true);
    if (!conflict) setError("");
  }
  useEffect(() => {
    if (readOnly || !dirty || saving.current || conflict || error) return;
    const timer = setTimeout(() => {
      void save();
    }, 450);
    return () => clearTimeout(timer);
  }, [draft, dirty, retry, conflict, error]);
  function save(replacement = false): Promise<void> {
    if (activeSave.current) return activeSave.current;
    const task = performSave(replacement);
    activeSave.current = task;
    void task.finally(() => {
      if (activeSave.current === task) activeSave.current = null;
    });
    return task;
  }
  async function performSave(replacement = false) {
    if (readOnly) return;
    if (saving.current) return;
    saving.current = true;
    lastSaveFailed.current = false;
    const version = generation.current;
    const snapshot = structuredClone(latest.current),
      savedBase = structuredClone(base.current);
    const batches = [...stepBatches.current],
      lastBatch = batches.at(-1)?.id ?? 0;
    const delayed = setTimeout(() => setBusy(true), 1000);
    try {
      const updated = await trackOperation(async () => {
        if (sourceWriter && !replacement) {
          if (traceGap.current)
            throw new SourceCodecError("source_codec_invalid");
          if (
            batches.length &&
            canonicalSourceDocument(batches[0]!.before).canonicalJSON !==
              canonicalSourceDocument(savedBase.document).canonicalJSON
          )
            throw new SourceCodecError("source_codec_invalid");
          const steps = batches.flatMap((batch) => [...batch.steps]);
          verifySourceEdit(savedBase.document, snapshot.document, steps);
          const [before, after] = await Promise.all([
            fingerprintSourceDocument(savedBase.document),
            fingerprintSourceDocument(snapshot.document),
          ]);
          return sourceWriter(note.id, snapshot, savedBase.revision, {
            baseDigest: before.digest,
            finalDigest: after.digest,
            steps,
          });
        }
        if (replacement) {
          if (!sourceLibrary)
            throw new Error(
              "A verified replacement writer is unavailable. Copy your text before trying again.",
            );
          return sourceLibrary.replaceDocument(
            note.id,
            snapshot,
            savedBase.revision,
          );
        }
        return store.update(note.id, snapshot, savedBase.revision);
      });
      stepBatches.current = stepBatches.current.filter(
        (batch) => batch.id > lastBatch,
      );
      if (replacement) traceGap.current = false;
      setSourceLimit(false);
      base.current = updated;
      onSaved(updated);
      if (version === generation.current) {
        dirtyRef.current = false;
        setDirty(false);
        setNavigationNotice("");
      } else setRetry((v) => v + 1);
    } catch (e) {
      if (typeof e === "object" && e && "current" in e)
        setConflict(e.current as Note);
      setSourceLimit(
        !!e &&
          typeof e === "object" &&
          "code" in e &&
          (e.code === "source_codec_limit" || e.code === "source_limit"),
      );
      lastSaveFailed.current = true;
      setError(message(e));
    } finally {
      clearTimeout(delayed);
      setBusy(false);
      saving.current = false;
    }
  }
  async function flushSavedSelection(
    capture: EditorSourceCapture,
  ): Promise<SavedNoteSelection> {
    if (!sourceWriter || !sourceLibrary || !capture.isCurrent())
      throw new Error(
        "This passage changed. Select it again before adding the card.",
      );
    if (tagPendingRef.current)
      throw new Error("Apply or cancel your tag edit before making a card.");
    if (activeSave.current) await activeSave.current;
    if (!capture.isCurrent())
      throw new Error(
        "This passage changed. Select it again before adding the card.",
      );
    if (dirtyRef.current) await save();
    if (dirtyRef.current || saving.current)
      throw new Error(
        "Couldn’t save the selected note. Your card draft has been kept.",
      );
    const admitted = structuredClone(base.current),
      version = generation.current;
    const [fingerprint, library] = await Promise.all([
      fingerprintSourceDocument(admitted.document),
      sourceLibrary.read(),
    ]);
    if (
      !capture.isCurrent() ||
      version !== generation.current ||
      base.current.revision !== admitted.revision ||
      canonicalSourceDocument(capture.document).canonicalJSON !==
        fingerprint.canonicalJSON
    )
      throw new Error(
        "This passage changed. Select it again before adding the card.",
      );
    if (
      library.mode !== "ready" ||
      library.snapshot.notes.find((value) => value.id === admitted.id)
        ?.revision !== admitted.revision
    )
      throw new Error(
        "The saved note changed. Reload it before making a card.",
      );
    return {
      noteId: admitted.id,
      noteRevision: admitted.revision,
      libraryEpoch: library.snapshot.token.epoch,
      fingerprint,
      passage: capture.selection.passage,
    };
  }
  useEffect(() => {
    if (!dirty && !tagPending && !sourceCapture && !formatDraftPending) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, tagPending, sourceCapture, formatDraftPending]);
  async function settleDraft(): Promise<boolean> {
    if (conflict || lastSaveFailed.current) return false;
    if (activeSave.current) await activeSave.current;
    if (dirtyRef.current && !lastSaveFailed.current) await save();
    return !dirtyRef.current && !saving.current;
  }
  async function leave(action: () => void) {
    if (leavePending.current) return;
    const owner = navigationOwner.current;
    if (!owner) return;
    function blocked() {
      if (
        formatDraftRef.current ||
        sourceIntent.current ||
        tagPendingRef.current ||
        duplicating.current ||
        copyInFlight.current
      ) {
        setNavigationNotice(
          tagPendingRef.current
            ? "Apply or cancel your tag edit before leaving."
            : "Your latest changes are only in this window. Save or copy your text before leaving.",
        );
        return true;
      }
      return false;
    }
    if (blocked()) return;
    if (dirtyRef.current || saving.current) {
      leavePending.current = true;
      try {
        const settled = await settleDraft();
        if (navigationOwner.current !== owner) return;
        if (!settled) {
          setNavigationNotice(
            "Your latest changes are only in this window. Save or copy your text before leaving.",
          );
          return;
        }
      } finally {
        leavePending.current = false;
      }
    }
    if (navigationOwner.current !== owner || blocked()) return;
    action();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${draft.title}\n\n${plainText(draft.document)}`,
      );
      setCopyError("");
    } catch {
      setCopyError("Couldn’t copy text. Select your text and copy it.");
    }
  }
  async function duplicate() {
    if (
      readOnly ||
      leavePending.current ||
      tagPendingRef.current ||
      formatDraftRef.current ||
      duplicating.current
    )
      return;
    duplicating.current = true;
    setDuplicateBusy(true);
    try {
      if ((dirtyRef.current || saving.current) && !(await settleDraft())) return;
      onSaved(
        await store.create({
          ...latest.current,
          title: `${latest.current.title || "Untitled note"} (copy)`,
        }),
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      duplicating.current = false;
      setDuplicateBusy(false);
    }
  }
  async function exportNote() {
    if (
      leavePending.current ||
      tagPendingRef.current ||
      formatDraftRef.current ||
      duplicating.current ||
      copyInFlight.current
    )
      return;
    if ((dirtyRef.current || saving.current) && !(await settleDraft())) return;
    onExport(base.current);
  }
  const actionBlocked = dirty || tagPending || formatDraftPending;
  // design: notes/save-states
  const chrome = (
    <header
      className={`${desktop ? "desktop-editor-actions" : "editor-chrome"} note-editor-header`}
    >
      <nav className="note-header-breadcrumb" aria-label="Note location">
        <FileText size={13} aria-hidden="true" />
        <button onClick={() => leave(onBack)}>
          <span className="legacy-back-label">← Back to notes</span>
          <span aria-hidden="true">All notes</span>
        </button>
        <span aria-hidden="true">/</span>
        <span className="note-header-title">
          {draft.title || "Untitled note"}
        </span>
      </nav>
      <span role="status" className="note-header-status">
        {!error && !busy && !actionBlocked && (
          <Check size={13} aria-hidden="true" />
        )}
        {error
          ? "Couldn’t save"
          : busy
            ? "Saving…"
            : actionBlocked
              ? "Unsaved changes"
              : storageCopy(!!desktop).saved}
      </span>
      {noteLinks && (
        <span className="note-header-action">
          <EditorTooltip label="Links and backlinks">
            <button
              className="note-links-toggle"
              type="button"
              aria-label="Links and backlinks"
              aria-expanded={linksOpen}
              onClick={() => {
                linksReturnFocus.current =
                  document.activeElement as HTMLElement;
                if (linksOpen && !linksCanClose.current()) {
                  setNavigationNotice(
                    "Finish the pending note-link operation before closing this panel.",
                  );
                  return;
                }
                if (linksOpen) linksRequestClose.current();
                else setLinksOpen(true);
              }}
            >
              <Link2 size={15} aria-hidden="true" />
            </button>
          </EditorTooltip>
        </span>
      )}
      {onHistory && (
        <span className="note-header-action">
          <EditorTooltip label="Version history">
            <button
              type="button"
              aria-label="Version history"
              disabled={actionBlocked || readOnly}
              onClick={onHistory}
            >
              <Clock3 size={15} aria-hidden="true" />
            </button>
          </EditorTooltip>
        </span>
      )}
      <span className="note-header-action">
        <EditorTooltip label="Share" syntax="Planned">
          <button type="button" aria-label="Share · Planned" disabled>
            <Share2 size={15} aria-hidden="true" />
          </button>
        </EditorTooltip>
      </span>
      <Menu
        key={note.id}
        label="Note menu"
        actions={[
          {
            label: "Rename",
            icon: <Pencil size={14} aria-hidden="true" />,
            shortcut: "F2",
            disabled: readOnly,
            focusAfterSelect: true,
            onSelect: () => {
              titleInput.current?.focus();
              titleInput.current?.select();
            },
          },
          {
            label: "Duplicate",
            icon: <Copy size={14} aria-hidden="true" />,
            shortcut: `${modifier}D`,
            disabled:
              readOnly || tagPending || formatDraftPending || duplicateBusy,
            onSelect: duplicate,
          },
          ...(noteLinks
            ? [
                {
                  label: formatNoteLink
                    ? "Copy link to note"
                    : "Copy local reference",
                  icon: <Link2 size={14} aria-hidden="true" />,
                  onSelect: () => {
                    void copyNoteReference();
                  },
                },
              ]
            : []),
          ...(onPin
            ? [
                {
                  label: pinned ? "Unpin" : "Pin to top",
                  icon: <Pin size={14} aria-hidden="true" />,
                  disabled: actionBlocked || readOnly,
                  onSelect: onPin,
                },
              ]
            : []),
          {
            label: "Lock note · Planned",
            icon: <LockKeyhole size={14} aria-hidden="true" />,
            disabled: true,
            separatorBefore: true,
            onSelect: () => {},
          },
          {
            label: "Share… · Planned",
            icon: <Share2 size={14} aria-hidden="true" />,
            disabled: true,
            onSelect: () => {},
          },
          ...(onHistory
            ? [
                {
                  label: "Version history",
                  icon: <Clock3 size={14} aria-hidden="true" />,
                  disabled: actionBlocked || readOnly,
                  onSelect: onHistory,
                },
              ]
            : []),
          {
            label: "Export Markdown",
            icon: <Download size={14} aria-hidden="true" />,
            disabled: tagPending || formatDraftPending,
            separatorBefore: true,
            onSelect: () => void exportNote(),
          },
          { label: "Export PDF · Planned", disabled: true, onSelect: () => {} },
          {
            label: "Move to Trash",
            icon: <Trash2 size={14} aria-hidden="true" />,
            danger: true,
            disabled: readOnly,
            separatorBefore: true,
            onSelect: () => leave(() => onTrash(base.current)),
          },
        ]}
      />
    </header>
  );
  return (
    <section
      className="editor-pane"
      onKeyDown={(event) => {
        if (
          !active ||
          readOnly ||
          event.nativeEvent.isComposing ||
          event.defaultPrevented
        )
          return;
        if (event.key === "F2") {
          event.preventDefault();
          titleInput.current?.focus();
          titleInput.current?.select();
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === "d"
        ) {
          event.preventDefault();
          duplicate();
        }
      }}
    >
      {desktop?.toolbar
        ? active
          ? createPortal(chrome, desktop.toolbar)
          : null
        : chrome}
      {navigationNotice && (
        <p className="banner" role="status">
          {navigationNotice}
        </p>
      )}
      {linkCopyNotice && (
        <p role="status" className="banner">
          {linkCopyNotice}
        </p>
      )}
      {linksOpen && noteLinks && (
        <NoteLinksPanel
          canClose={linksCanClose}
          requestClose={linksRequestClose}
          service={noteLinks.service}
          noteId={note.id}
          dirty={dirty || formatDraftPending}
          onOpen={noteLinks.onOpen}
          onClose={() => {
            setLinksOpen(false);
            requestAnimationFrame(() => {
              if (linksReturnFocus.current?.isConnected)
                linksReturnFocus.current.focus();
            });
          }}
        />
      )}
      {copyError && (
        <p className="banner error" role="alert">
          {copyError}
        </p>
      )}
      {note.trashedAt && (
        <p className="banner">
          This note was moved to Trash in another tab. Keep a copy of your draft
          before leaving.
        </p>
      )}
      {error && (
        <div className="banner error" role="alert">
          <strong>
            {conflict
              ? "This note changed in another tab. Your draft is still here."
              : "Your latest changes are only in this window. Keep it open, copy your text, then try again."}
          </strong>
          <p>{error}</p>
          <button onClick={() => void copy()}>Copy text</button>
          {sourceLimit && !conflict && (
            <button onClick={() => setReplacementOpen(true)}>
              Save without passage links
            </button>
          )}
          {conflict ? (
            <>
              <button
                disabled={copyBusy || readOnly || formatDraftPending}
                onClick={async () => {
                  // Source drafts are not in latest.current until they parse.
                  // Recheck the ref as well as disabling the rendered action.
                  if (readOnly || copyInFlight.current || formatDraftRef.current)
                    return;
                  setCopyBusy(true);
                  copyInFlight.current = true;
                  const copiedGeneration = generation.current;
                  try {
                    const copyNote = await store.create({
                      ...latest.current,
                      title: `${latest.current.title || "Untitled note"} (conflict copy)`,
                    });
                    onSaved(copyNote);
                    if (
                      copiedGeneration !== generation.current ||
                      tagPendingRef.current ||
                      formatDraftRef.current
                    ) {
                      setNavigationNotice(
                        "An earlier draft was saved as a copy. Your latest changes are still here.",
                      );
                      return;
                    }
                    dirtyRef.current = false;
                    setDirty(false);
                    onBack();
                  } catch (e) {
                    setError(message(e));
                  } finally {
                    copyInFlight.current = false;
                    setCopyBusy(false);
                  }
                }}
              >
                Save draft as a copy
              </button>
              <button
                disabled={copyBusy || readOnly}
                onClick={() => {
                  setDiscardOpen(true);
                }}
              >
                Use saved version
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                setError("");
                setRetry((v) => v + 1);
              }}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {sourceError && (
        <p role="alert" className="banner error">
          {sourceError}
        </p>
      )}
      {sourceReselect && (
        <p role="status" className="banner">
          Select a passage for your card. Your card draft is kept.
          <button onClick={() => setSourceReselect(false)}>
            Return to card draft
          </button>
        </p>
      )}
      <div className="note-format-target" ref={setFormattingTarget} />
      <div className="editor-page">
        <textarea
          ref={titleInput}
          id={active ? "note-title" : undefined}
          aria-label="Note title"
          className="note-title"
          rows={1}
          placeholder="Untitled note"
          readOnly={readOnly}
          value={draft.title}
          onChange={(e) => change({ title: e.target.value })}
        />
        <CompactNoteTags
          tags={draft.tags}
          activeTag={activeTag}
          savedTags={base.current.tags}
          onOpenTag={onOpenTag ? (tag) => leave(() => onOpenTag(tag)) : undefined}
          readOnly={readOnly}
          onChange={(tags) => change({ tags })}
          onPendingChange={tagPendingChanged}
          onApply={() =>
            titleInput.current
              ?.closest(".editor-page")
              ?.querySelector<HTMLElement>(
                '.notes-editor-body:not([hidden]) [contenteditable="true"], .editor-markdown-surface textarea',
              )
              ?.focus({ preventScroll: true })
          }
        >
          <span aria-hidden="true">·</span>
          <time dateTime={base.current.updatedAt}>
            Edited{" "}
            {new Date(base.current.updatedAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </CompactNoteTags>
        <PlannerLinks noteId={note.id} readOnly={readOnly} />
        <RichEditor
          toolbarTarget={formattingTarget}
          active={active}
          onUnsavedChange={formatDraftChanged}
          noteLinks={noteLinks}
          documentPolicy="notes"
          readOnly={readOnly || (!!sourceCapture && !sourceReselect)}
          sourceControl={
            source
              ? {
                  noteId: note.id,
                  noteRevision: base.current.revision,
                  annotations: sourceTargets,
                  target: source.target,
                  onCapture: (capture) => {
                    if (readOnly) return;
                    pendingSourceRestore.current = null;
                    sourceIntent.current = true;
                    setSourceCapture(capture);
                    setSourceStale(false);
                    setSourceReselect(false);
                  },
                  onInvalidated: () => {
                    if (sourceCapture) setSourceStale(true);
                  },
                  onTargetUnavailable: source.onTargetUnavailable,
                }
              : undefined
          }
          document={draft.document as NoteDocument}
          traceTransactions
          onChange={(document, trace) => change({ document }, trace)}
        />
      </div>
      {source && sourceCapture && (
        <SourceCardComposer
          owners={source}
          capture={sourceCapture}
          stale={sourceStale}
          hidden={sourceReselect}
          flush={flushSavedSelection}
          onReselect={() => setSourceReselect(true)}
          onClose={(restore) => {
            pendingSourceRestore.current = restore
              ? {
                  capture: sourceCapture,
                  noteId: note.id,
                  service: source.service,
                }
              : null;
            sourceIntent.current = false;
            setSourceCapture(null);
            setSourceReselect(false);
          }}
          onAdded={(result) => {
            pendingSourceRestore.current = null;
            sourceIntent.current = false;
            setSourceCapture(null);
            setSourceReselect(false);
            setSourceNotice(result);
          }}
        />
      )}
      {source && sourceNotice && (
        <SourceCardNotice
          key={sourceNotice.receipt.operationId}
          owners={source}
          result={sourceNotice}
          onClose={() => setSourceNotice(null)}
          onOpen={(entryId) => leave(() => source.onOpenCard(entryId))}
        />
      )}
      {replacementOpen && (
        <Dialog
          title="Save and detach passage links?"
          onClose={() => setReplacementOpen(false)}
        >
          <p>
            This edit exceeds passage-link verification limits. Saving a
            replacement will detach linked passages in this note. Your writing
            will be kept; cards remain in Study without a verified passage
            target.
          </p>
          <button onClick={() => setReplacementOpen(false)}>
            Keep editing
          </button>
          <button
            className="primary"
            onClick={() => {
              setReplacementOpen(false);
              void save(true);
            }}
          >
            Save and detach links
          </button>
        </Dialog>
      )}
      {discardOpen && conflict && (
        <Dialog
          title="Discard your unsaved changes?"
          onClose={() => setDiscardOpen(false)}
        >
          <button onClick={() => setDiscardOpen(false)}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              tagPendingRef.current = false;
              setTagPending(false);
              stepBatches.current = [];
              traceGap.current = false;
              base.current = conflict;
              setConflict(null);
              setError("");
              dirtyRef.current = false;
              setDirty(false);
              setDiscardOpen(false);
              onSaved(conflict);
              onBack();
            }}
          >
            Use saved version
          </button>
        </Dialog>
      )}
    </section>
  );
}
