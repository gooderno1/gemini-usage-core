import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}
function label(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
function timestamp(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return null;
  const time = Date.parse(value.replace(" ", "T"));
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function parseAgyQuota(value: unknown, sampledAt = new Date()) {
  const envelope = record(value);
  const groups = record(record(envelope.command).data).groups;
  if (envelope.status !== "SUCCESS" || !Array.isArray(groups)) throw new Error("agy 额度数据格式不可用。");
  return {
    source: "agy" as const,
    sampledAt: sampledAt.toISOString(),
    groups: groups.map(item => {
      const group = record(item);
      if (!Array.isArray(group.buckets)) throw new Error("agy 额度窗口格式不可用。");
      return { name: label(group.name), buckets: group.buckets.map(item => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("agy 额度窗口格式不可用。");
        const bucket = record(item);
        const fraction = bucket.remaining_fraction;
        return { id: label(bucket.id), name: label(bucket.name), window: label(bucket.window),
          remainingPercent: typeof fraction === "number" && fraction >= 0 && fraction <= 1 ? fraction * 100 : null,
          resetAt: timestamp(bucket.reset_time) };
      }) };
    })
  };
}

export async function readAgyQuota(options: { executable?: string } = {}) {
  const installed = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "agy", "bin", "agy.exe");
  const executable = options.executable ?? (process.platform === "win32" && existsSync(installed) ? installed : "agy");
  let stdout: string;
  try {
    ({ stdout } = await execute(executable, ["usage", "--json"], { encoding: "utf8", timeout: 25000,
      maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" } }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("未找到 agy CLI。");
    throw new Error("agy 额度查询失败，请检查 CLI 登录和网络连接。");
  }
  let value: unknown;
  try { value = JSON.parse(stdout); } catch { throw new Error("agy 额度命令未返回 JSON。"); }
  return parseAgyQuota(value);
}

function tokens(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function parseAgyTurnUsage(value: unknown, turnKey: string) {
  if (!label(turnKey)) throw new Error("需要提供稳定的轮次键。");
  const envelope = record(value);
  const result = envelope.event === "result" ? record(envelope.result) : envelope;
  if (envelope.event !== undefined && envelope.event !== "result") return null;
  const counts = record(result.usage);
  const conversationId = label(result.conversation_id);
  const total = tokens(counts.total_tokens);
  if (result.status !== "SUCCESS" || !conversationId || total === null) return null;
  return { source: "agy" as const, conversationId, turnKey, total, input: tokens(counts.input_tokens),
    output: tokens(counts.output_tokens), cacheRead: tokens(counts.cache_read_tokens), thinking: tokens(counts.thinking_tokens) };
}

export function readAgyActivity(options: { databasePath?: string; limit?: number } = {}) {
  const limit = options.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) throw new RangeError("读取条数应为 1 至 10000。");
  const databasePath = options.databasePath ?? join(homedir(), ".gemini", "antigravity-cli", "conversation_summaries.db");
  const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
  let database: InstanceType<typeof DatabaseSync> | undefined;
  try {
    database = new DatabaseSync(databasePath, { readOnly: true });
    const rows = database.prepare(`SELECT conversation_id, parent_conversation_id, workspace_uris, last_modified_time
      FROM conversation_summaries WHERE conversation_id IS NOT NULL AND conversation_id <> ''
      ORDER BY julianday(last_modified_time) DESC, conversation_id LIMIT ?`).all(limit);
    return rows.map(row => {
      let uris: unknown;
      try { uris = JSON.parse(String(row.workspace_uris)); } catch { uris = []; }
      return { source: "agy" as const, conversationId: String(row.conversation_id),
        parentConversationId: label(row.parent_conversation_id), updatedAt: timestamp(row.last_modified_time),
        workspaceUris: Array.isArray(uris) ? uris.filter((uri): uri is string => typeof uri === "string" && /^file:\/\//i.test(uri)) : [] };
    });
  } catch { throw new Error("无法读取 agy 会话摘要，请检查本机数据库及 CLI 版本。"); }
  finally { database?.close(); }
}
