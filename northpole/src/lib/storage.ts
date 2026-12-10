"use client";

import { EMPTY_NOTEBOOK, notebookSchema, type Notebook } from "./notebook.ts";

/**
 * The notebook lives only in this browser's localStorage, never on our
 * server. It is cleared automatically after 30 days, or by the parent.
 */
const KEY = "npc_notebook";
const MAX_AGE_MS = 30 * 86_400_000;

export function loadNotebook(): Notebook | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { savedAt, notebook } = JSON.parse(raw) as { savedAt?: number; notebook?: unknown };
    if (!savedAt || Date.now() - savedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    const parsed = notebookSchema.safeParse(notebook);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A draft for the form: whatever was saved, even if incomplete. */
export function loadDraft(): Notebook {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_NOTEBOOK;
    const { notebook } = JSON.parse(raw) as { notebook?: Partial<Notebook> };
    return { ...EMPTY_NOTEBOOK, ...(notebook ?? {}) };
  } catch {
    return EMPTY_NOTEBOOK;
  }
}

export function saveNotebook(notebook: Notebook): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), notebook }));
  } catch {
    // Private mode or storage full: the call screen will ask again.
  }
}

export function clearNotebook(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
