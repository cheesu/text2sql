"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { getSuggestions, type Suggestion } from "@/lib/api";

interface QueryInputProps {
  onSubmit: (question: string) => void;
  onRunDirect: (question: string) => void;
  isLoading: boolean;
  isRunningDirect: boolean;
}

export default function QueryInput({
  onSubmit,
  onRunDirect,
  isLoading,
  isRunningDirect,
}: Readonly<QueryInputProps>) {
  const [question, setQuestion] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [filtered, setFiltered] = useState<Suggestion[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getSuggestions()
      .then(setSuggestions)
      .catch(() => {});
  }, []);

  const updateFiltered = useCallback(
    (value: string) => {
      if (!value.trim() || suggestions.length === 0) {
        setFiltered([]);
        setShowDropdown(false);
        return;
      }
      // Match on last word of input
      const words = value.split(/\s+/);
      const lastWord = words.at(-1);
      if (!lastWord || lastWord.length < 1) {
        setFiltered([]);
        setShowDropdown(false);
        return;
      }
      const matches = suggestions.filter((s) =>
        s.text.toLowerCase().includes(lastWord.toLowerCase()),
      );
      setFiltered(matches.slice(0, 8));
      setShowDropdown(matches.length > 0);
      setSelectedIdx(-1);
    },
    [suggestions],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuestion(value);
    updateFiltered(value);
  };

  const applySuggestion = (suggestion: Suggestion) => {
    const words = question.split(/\s+/);
    words[words.length - 1] = suggestion.text;
    const next = words.join(" ") + " ";
    setQuestion(next);
    setShowDropdown(false);
    setFiltered([]);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown || filtered.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((prev) => (prev < filtered.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((prev) => (prev > 0 ? prev - 1 : filtered.length - 1));
    } else if (e.key === "Enter" && selectedIdx >= 0) {
      e.preventDefault();
      applySuggestion(filtered[selectedIdx]);
    } else if (e.key === "Escape") {
      setShowDropdown(false);
    }
  };

  const handleSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    setShowDropdown(false);
    onSubmit(trimmed);
  };

  const handleDirectRun = () => {
    const trimmed = question.trim();
    if (!trimmed) return;
    setShowDropdown(false);
    onRunDirect(trimmed);
  };

  // Close dropdown on click outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        inputRef.current &&
        !inputRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <form onSubmit={handleSubmit} className="relative w-full">
      <label
        htmlFor="query-input"
        className="mb-1 block text-sm font-medium text-gray-700"
      >
        자연어 질문
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            id="query-input"
            type="text"
            value={question}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => updateFiltered(question)}
            placeholder="예: 최근 7일간 가입한 사용자 수를 알려줘"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            disabled={isLoading}
            autoComplete="off"
          />
          {showDropdown && filtered.length > 0 && (
            <div
              ref={dropdownRef}
              className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg"
            >
              {filtered.map((s, i) => (
                <button
                  key={`${s.text}-${s.target}`}
                  type="button"
                  onClick={() => applySuggestion(s)}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm ${
                    i === selectedIdx
                      ? "bg-blue-50 text-blue-700"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <span>{s.text}</span>
                  <span className="ml-2 text-xs text-gray-400">
                    {s.type === "table" ? "table" : "column"}: {s.target}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="submit"
          disabled={isLoading || !question.trim()}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading && !isRunningDirect ? "생성 중..." : "SQL 생성"}
        </button>
        <button
          type="button"
          onClick={handleDirectRun}
          disabled={isLoading || !question.trim()}
          className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isRunningDirect ? "바로 실행 중..." : "바로 실행"}
        </button>
      </div>
    </form>
  );
}
