import { query } from "./connection.js";

export interface TableInfo {
  table_name: string;
  table_type: string;
  table_rows: number | null;
  table_comment: string;
}

export interface ColumnInfo {
  column_name: string;
  ordinal_position: number;
  column_default: string | null;
  is_nullable: string;
  data_type: string;
  column_type: string;
  column_key: string;
  extra: string;
  column_comment: string;
}

export interface RelationInfo {
  constraint_name: string;
  table_name: string;
  column_name: string;
  referenced_table_name: string;
  referenced_column_name: string;
}

export async function getTableList(): Promise<TableInfo[]> {
  const dbName = process.env.DB_NAME;
  if (!dbName) throw new Error("DB_NAME is not configured");

  return query<TableInfo>(
    `SELECT TABLE_NAME as table_name,
            TABLE_TYPE as table_type,
            TABLE_ROWS as table_rows,
            TABLE_COMMENT as table_comment
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = ?
     ORDER BY TABLE_NAME`,
    [dbName],
  );
}

export async function getTableDetail(tableName: string): Promise<ColumnInfo[]> {
  const dbName = process.env.DB_NAME;
  if (!dbName) throw new Error("DB_NAME is not configured");

  return query<ColumnInfo>(
    `SELECT COLUMN_NAME as column_name,
            ORDINAL_POSITION as ordinal_position,
            COLUMN_DEFAULT as column_default,
            IS_NULLABLE as is_nullable,
            DATA_TYPE as data_type,
            COLUMN_TYPE as column_type,
            COLUMN_KEY as column_key,
            EXTRA as extra,
            COLUMN_COMMENT as column_comment
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
     ORDER BY ORDINAL_POSITION`,
    [dbName, tableName],
  );
}

export async function getRelations(): Promise<RelationInfo[]> {
  const dbName = process.env.DB_NAME;
  if (!dbName) throw new Error("DB_NAME is not configured");

  return query<RelationInfo>(
    `SELECT CONSTRAINT_NAME as constraint_name,
            TABLE_NAME as table_name,
            COLUMN_NAME as column_name,
            REFERENCED_TABLE_NAME as referenced_table_name,
            REFERENCED_COLUMN_NAME as referenced_column_name
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = ?
       AND REFERENCED_TABLE_NAME IS NOT NULL
     ORDER BY TABLE_NAME, COLUMN_NAME`,
    [dbName],
  );
}
