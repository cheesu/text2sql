export interface ValidationResult {
  valid: boolean;
  sanitizedSql: string;
  errors: string[];
}

const FORBIDDEN_KEYWORDS = [
  "INSERT",
  "UPDATE",
  "DELETE",
  "DROP",
  "ALTER",
  "TRUNCATE",
  "CREATE",
  "GRANT",
  "REVOKE",
] as const;

const DEFAULT_LIMIT = 200;

function removeComments(sql: string): string {
  // Remove block comments (/* ... */)
  let result = sql.replace(/\/\*[\s\S]*?\*\//g, " ");
  // Remove single-line comments (-- ...)
  result = result.replace(/--[^\n]*/g, " ");
  return result;
}

function containsForbiddenKeyword(sql: string): string[] {
  const upper = sql.toUpperCase();
  const found: string[] = [];

  for (const keyword of FORBIDDEN_KEYWORDS) {
    const regex = new RegExp(`\\b${keyword}\\b`, "i");
    if (regex.test(upper)) {
      found.push(keyword);
    }
  }

  return found;
}

function isMultiStatement(sql: string): boolean {
  // Remove string literals to avoid false positives from semicolons inside strings
  const withoutStrings = sql
    .replace(/'[^']*'/g, "''")
    .replace(/"[^"]*"/g, '""');

  // Split by semicolons and check for multiple non-empty statements
  const statements = withoutStrings
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return statements.length > 1;
}

function hasLimit(sql: string): boolean {
  return /\bLIMIT\s+\d+/i.test(sql);
}

function appendLimit(sql: string, limit: number): string {
  return `${sql} LIMIT ${limit}`;
}

export function validateSQL(sql: string): ValidationResult {
  const errors: string[] = [];

  // Step 1: Trim whitespace
  let processed = sql.trim();

  if (processed.length === 0) {
    return { valid: false, sanitizedSql: "", errors: ["Empty query"] };
  }

  // Step 2: Remove comments
  processed = removeComments(processed).trim();

  // Step 3: Check multi-statement (before further processing)
  if (isMultiStatement(processed)) {
    return {
      valid: false,
      sanitizedSql: "",
      errors: ["Multi-statement queries are not allowed"],
    };
  }

  // Step 4: Must start with SELECT
  if (!/^\s*SELECT\b/i.test(processed)) {
    return {
      valid: false,
      sanitizedSql: "",
      errors: ["Only SELECT queries are allowed"],
    };
  }

  // Step 5: Check forbidden keywords (on comment-stripped SQL)
  const forbidden = containsForbiddenKeyword(processed);
  if (forbidden.length > 0) {
    return {
      valid: false,
      sanitizedSql: "",
      errors: [
        `Forbidden keyword(s) detected: ${forbidden.join(", ")}`,
      ],
    };
  }

  // Step 6: Remove trailing semicolon if present
  processed = processed.replace(/;\s*$/, "").trim();

  // Step 7: Append LIMIT if missing
  if (!hasLimit(processed)) {
    processed = appendLimit(processed, DEFAULT_LIMIT);
  }

  return {
    valid: true,
    sanitizedSql: processed,
    errors: [],
  };
}
