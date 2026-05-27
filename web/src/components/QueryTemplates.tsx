"use client";

import { useState, useEffect, useCallback } from "react";

interface Template {
  id: string;
  name: string;
  question: string;
}

const STORAGE_KEY = "text2sql-templates";

function loadTemplates(): Template[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveTemplates(templates: Template[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
}

interface QueryTemplatesProps {
  onSelect: (question: string) => void;
  currentQuestion?: string;
}

export default function QueryTemplates({ onSelect, currentQuestion }: QueryTemplatesProps) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [newName, setNewName] = useState("");

  const refresh = useCallback(() => {
    setTemplates(loadTemplates());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  const handleSave = () => {
    if (!newName.trim() || !currentQuestion?.trim()) return;
    const updated = [
      ...loadTemplates(),
      { id: Date.now().toString(36), name: newName.trim(), question: currentQuestion.trim() },
    ];
    saveTemplates(updated);
    setTemplates(updated);
    setNewName("");
  };

  const handleDelete = (id: string) => {
    const updated = loadTemplates().filter((t) => t.id !== id);
    saveTemplates(updated);
    setTemplates(updated);
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="text-sm text-blue-600 hover:underline"
      >
        Templates ({templates.length})
      </button>
    );
  }

  return (
    <div className="w-full rounded-md border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
        <h3 className="text-sm font-medium text-gray-700">Query Templates</h3>
        <button onClick={() => setIsOpen(false)} className="text-xs text-gray-500 hover:underline">
          Close
        </button>
      </div>

      {currentQuestion?.trim() && (
        <div className="flex gap-2 border-b border-gray-100 px-4 py-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Template name"
            className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-500 focus:outline-none"
          />
          <button
            onClick={handleSave}
            disabled={!newName.trim()}
            className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Save
          </button>
        </div>
      )}

      {templates.length === 0 ? (
        <p className="p-4 text-center text-sm text-gray-400">No templates saved.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-gray-100 overflow-y-auto">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center justify-between px-4 py-2 text-sm hover:bg-gray-50">
              <button
                onClick={() => onSelect(t.question)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="font-medium text-gray-700">{t.name}</p>
                <p className="truncate text-xs text-gray-400">{t.question}</p>
              </button>
              <button
                onClick={() => handleDelete(t.id)}
                className="ml-3 shrink-0 text-xs text-red-400 hover:text-red-600"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
