"use client";

import { useState, useEffect, useCallback } from "react";

export interface HistoryEntry {
  id: string;
  question: string;
  sql: string;
  timestamp: number;
}

const STORAGE_KEY = "text2sql-history";
const MAX_ENTRIES = 50;

function loadHistory(): HistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
}

interface QueryHistoryProps {
  onRerun: (question: string, sql: string) => void;
}

export function addHistoryEntry(question: string, sql: string): void {
  const entries = loadHistory();
  entries.unshift({
    id: Date.now().toString(36),
    question,
    sql,
    timestamp: Date.now(),
  });
  saveHistory(entries);
}

export default function QueryHistory({ onRerun }: QueryHistoryProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  const refresh = useCallback(() => {
    setEntries(loadHistory());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  const handleClear = () => {
    localStorage.removeItem(STORAGE_KEY);
    setEntries([]);
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="text-sm text-blue-600 hover:underline"
      >
        History ({entries.length})
      </button>
    );
  }

  return (
    <div className="w-full rounded-md border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
        <h3 className="text-sm font-medium text-gray-700">Query History</h3>
        <div className="flex gap-2">
          {entries.length > 0 && (
            <button onClick={handleClear} className="text-xs text-red-500 hover:underline">
              Clear
            </button>
          )}
          <button onClick={() => setIsOpen(false)} className="text-xs text-gray-500 hover:underline">
            Close
          </button>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="p-4 text-center text-sm text-gray-400">No history yet.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-gray-100 overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between px-4 py-2 text-sm hover:bg-gray-50">
              <div className="min-w-0 flex-1">
                <p className="truncate text-gray-700">{entry.question}</p>
                <p className="truncate text-xs text-gray-400 font-mono">{entry.sql}</p>
              </div>
              <button
                onClick={() => onRerun(entry.question, entry.sql)}
                className="ml-3 shrink-0 rounded bg-blue-50 px-2 py-1 text-xs text-blue-600 hover:bg-blue-100"
              >
                Rerun
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
