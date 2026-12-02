import { createRoot } from "react-dom/client";
import { useState } from "react";
import { NewNote } from "../../src/ui/NewNote";
import { NoteEditor } from "../../src/ui/NoteEditor";
import type { Note, NotesStore } from "../../src/domain/contracts";
import "../../src/styles/app.css";
const note: Note = {
  id: "n1",
  title: "Short",
  document: { type: "doc", content: [{ type: "paragraph" }] },
  tags: [],
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  revision: 1,
  trashedAt: null,
};
const store = {
  update: async () => note,
  create: async () => note,
  subscribe: () => () => {},
} as unknown as NotesStore;
function Fixture() {
  const [mounted, setMounted] = useState(true);
  const isNew = new URLSearchParams(location.search).has("new");
  return (
    <>
      <button onClick={() => setMounted(false)}>Unmount</button>
      <div id="container" style={{ width: 560 }}>
        {mounted &&
          (isNew ? (
            <NewNote
              store={store}
              initialTags={[]}
              onSaved={() => {}}
              onBack={() => {}}
            />
          ) : (
            <NoteEditor
              note={note}
              store={store}
              onSaved={() => {}}
              onBack={() => {}}
              onTrash={() => {}}
              onExport={() => {}}
            />
          ))}
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
