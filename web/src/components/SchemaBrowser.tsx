"use client";

import { useState, useEffect, useCallback } from "react";
import { getEnhancedSchema, type EnhancedTable } from "@/lib/api";

interface SchemaBrowserProps {
  onSelectQuestion: (question: string) => void;
}

export default function SchemaBrowser({ onSelectQuestion }: SchemaBrowserProps) {
  const [tables, setTables] = useState<EnhancedTable[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [expandedTable, setExpandedTable] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSchema = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getEnhancedSchema();
      setTables(data.tables);
    } catch (e) {
      setError(e instanceof Error ? e.message : "스키마 로드 실패");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && tables.length === 0 && !loading) {
      fetchSchema();
    }
  }, [isOpen, tables.length, loading, fetchSchema]);

  const toggleTable = (name: string) => {
    setExpandedTable((prev) => (prev === name ? null : name));
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="text-sm text-blue-600 hover:underline"
      >
        Schema Browser
      </button>
    );
  }

  return (
    <div className="w-full rounded-md border border-gray-200 bg-white">
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
        <h3 className="text-sm font-medium text-gray-700">Schema Browser</h3>
        <button
          onClick={() => setIsOpen(false)}
          className="text-xs text-gray-500 hover:underline"
        >
          Close
        </button>
      </div>

      {loading && (
        <p className="p-4 text-center text-sm text-gray-400">Loading...</p>
      )}

      {error && (
        <p className="p-4 text-center text-sm text-red-500">{error}</p>
      )}

      {!loading && !error && tables.length === 0 && (
        <p className="p-4 text-center text-sm text-gray-400">
          No tables found.
        </p>
      )}

      {tables.length > 0 && (
        <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto">
          {tables.map((t) => (
            <li key={t.table_name}>
              <button
                onClick={() => toggleTable(t.table_name)}
                className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-gray-50"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-gray-800">
                    {t.table_name}
                  </span>
                  {t.description && (
                    <span className="ml-2 text-xs text-gray-500">
                      {t.description}
                    </span>
                  )}
                </div>
                <span className="ml-2 text-xs text-gray-400">
                  {expandedTable === t.table_name ? "\u25B2" : "\u25BC"}
                </span>
              </button>

              {expandedTable === t.table_name && (
                <div className="border-t border-gray-100 bg-gray-50 px-4 py-3">
                  {/* Column descriptions */}
                  {Object.keys(t.columnDescriptions).length > 0 && (
                    <div className="mb-3">
                      <p className="mb-1 text-xs font-medium text-gray-600">
                        Columns
                      </p>
                      <div className="space-y-0.5">
                        {Object.entries(t.columnDescriptions).map(
                          ([col, desc]) => (
                            <div key={col} className="text-xs">
                              <span className="font-mono text-gray-700">
                                {col}
                              </span>
                              <span className="ml-1 text-gray-500">
                                - {desc}
                              </span>
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  {/* Example queries */}
                  {t.examples.length > 0 && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-gray-600">
                        Example Queries
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {t.examples.map((ex, i) => (
                          <button
                            key={i}
                            onClick={() => onSelectQuestion(ex.question)}
                            className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs text-blue-700 hover:bg-blue-100"
                            title={ex.question}
                          >
                            {ex.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {Object.keys(t.columnDescriptions).length === 0 &&
                    t.examples.length === 0 && (
                      <p className="text-xs text-gray-400">
                        No additional info.
                      </p>
                    )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
