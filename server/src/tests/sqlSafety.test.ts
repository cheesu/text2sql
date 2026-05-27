import { describe, it, expect } from "vitest";
import { validateSQL } from "../middleware/sqlSafety.js";

describe("SQL Safety Validator", () => {
  describe("valid SELECT queries", () => {
    it("should pass a normal SELECT with LIMIT", () => {
      const result = validateSQL("SELECT * FROM users LIMIT 10");
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe("SELECT * FROM users LIMIT 10");
      expect(result.errors).toHaveLength(0);
    });

    it("should pass a JOIN query with LIMIT", () => {
      const result = validateSQL(
        "SELECT u.name, o.total FROM users u JOIN orders o ON u.id = o.user_id LIMIT 10"
      );
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe(
        "SELECT u.name, o.total FROM users u JOIN orders o ON u.id = o.user_id LIMIT 10"
      );
      expect(result.errors).toHaveLength(0);
    });

    it("should pass UNION SELECT with LIMIT", () => {
      const result = validateSQL(
        "SELECT id FROM a UNION SELECT id FROM b LIMIT 10"
      );
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe(
        "SELECT id FROM a UNION SELECT id FROM b LIMIT 10"
      );
      expect(result.errors).toHaveLength(0);
    });
  });

  describe("forbidden keyword blocking", () => {
    it("should block INSERT", () => {
      const result = validateSQL("INSERT INTO users VALUES (1, 'test')");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block UPDATE", () => {
      const result = validateSQL("UPDATE users SET name = 'test' WHERE id = 1");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block DELETE", () => {
      const result = validateSQL("DELETE FROM users WHERE id = 1");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block DROP", () => {
      const result = validateSQL("DROP TABLE users");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block ALTER", () => {
      const result = validateSQL("ALTER TABLE users ADD COLUMN age INT");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block TRUNCATE", () => {
      const result = validateSQL("TRUNCATE TABLE users");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block CREATE", () => {
      const result = validateSQL("CREATE TABLE test (id INT)");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block GRANT", () => {
      const result = validateSQL("GRANT ALL ON users TO admin");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });

    it("should block REVOKE", () => {
      const result = validateSQL("REVOKE ALL ON users FROM admin");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Only SELECT queries are allowed");
    });
  });

  describe("LIMIT auto-append", () => {
    it("should auto-append LIMIT 200 when missing", () => {
      const result = validateSQL("SELECT * FROM users");
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe("SELECT * FROM users LIMIT 200");
      expect(result.errors).toHaveLength(0);
    });

    it("should not modify existing LIMIT", () => {
      const result = validateSQL("SELECT * FROM users LIMIT 50");
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe("SELECT * FROM users LIMIT 50");
    });
  });

  describe("multi-statement blocking", () => {
    it("should block multi-statement queries", () => {
      const result = validateSQL("SELECT 1; DROP TABLE users");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Multi-statement");
    });
  });

  describe("comment handling", () => {
    it("should ignore forbidden keywords inside comments", () => {
      const result = validateSQL(
        "SELECT /* deleted items */ name FROM users LIMIT 10"
      );
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe("SELECT   name FROM users LIMIT 10");
      expect(result.errors).toHaveLength(0);
    });

    it("should ignore forbidden keywords in single-line comments", () => {
      const result = validateSQL(
        "SELECT name FROM users -- DELETE this later\nLIMIT 10"
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe("word boundary checks", () => {
    it("should not false-positive on column names containing keywords", () => {
      const result = validateSQL("SELECT created_at, updated_at FROM logs LIMIT 10");
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe("edge cases", () => {
    it("should reject empty query", () => {
      const result = validateSQL("");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Empty query");
    });

    it("should reject whitespace-only query", () => {
      const result = validateSQL("   \n\t  ");
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain("Empty query");
    });

    it("should handle trailing semicolon in valid query", () => {
      const result = validateSQL("SELECT * FROM users LIMIT 10;");
      expect(result.valid).toBe(true);
      expect(result.sanitizedSql).toBe("SELECT * FROM users LIMIT 10");
    });

    it("should not expose sensitive info in error messages", () => {
      const result = validateSQL("DROP TABLE secret_passwords");
      for (const error of result.errors) {
        expect(error).not.toContain("secret_passwords");
      }
    });
  });
});
