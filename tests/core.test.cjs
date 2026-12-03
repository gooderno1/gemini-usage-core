const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parseAgyQuota, parseAgyTurnUsage, readAgyActivity } = require("../dist/src");
const fixture = require("../fixtures/quota.json");

test("保留窗口身份、零值、未知值与重置时间", () => {
  const groups = parseAgyQuota(fixture).groups;
  assert.deepEqual(groups.map(g => g.name), ["Gemini Models", "Claude and GPT models"]);
  assert.deepEqual(groups.flatMap(g => g.buckets.map(b => b.remainingPercent)), [18, 0, null, null]);
  assert.equal(groups[0].buckets[0].resetAt, "2026-12-03T06:30:00.000Z");
  assert.equal(groups[1].buckets[0].resetAt, null);
  assert.throws(() => parseAgyQuota({ status: "ERROR" }));
  assert.throws(() => parseAgyQuota({ status: "SUCCESS", command: { data: { groups: [{}] } } }));
});

test("只解析终态，缺失计数保留未知，轮次键由调用方提供", () => {
  const receipt = { status: "SUCCESS", conversation_id: "session-A", response: "fixture",
    usage: { total_tokens: 30, input_tokens: 21, output_tokens: 9, thinking_tokens: 5, cache_read_tokens: 13 } };
  const expected = {source:"agy", conversationId:"session-A", turnKey:"turn-A", total:30, input:21, output:9, thinking:5, cacheRead:13};
  assert.deepEqual(parseAgyTurnUsage(receipt, "turn-A"), expected);
  assert.deepEqual(parseAgyTurnUsage({ event:"result", result:receipt }, "turn-A"), expected);
  assert.equal(parseAgyTurnUsage({ event:"step_update", ...receipt }, "turn-A"), null);
  assert.equal(parseAgyTurnUsage({ ...receipt, usage:{} }, "turn-A"), null);
  assert.equal(parseAgyTurnUsage({ ...receipt, status:"ERROR" }, "turn-A"), null);
  assert.throws(() => parseAgyTurnUsage(receipt, ""));
});

test("以只读方式查询最近的活动并过滤正文和非本地工作区", () => {
  const dir = mkdtempSync(join(tmpdir(), "gemini-core-"));
  try {
    const path = join(dir, "fixture.db");
    const db = new DatabaseSync(path);
    db.exec("CREATE TABLE conversation_summaries(conversation_id TEXT, parent_conversation_id TEXT, workspace_uris TEXT, last_modified_time TEXT, preview TEXT)");
    const insert = db.prepare("INSERT INTO conversation_summaries VALUES(?, ?, ?, ?, ?)");
    insert.run("one", null, "[]", "2026-12-02 12:00:00+00:00", "private");
    insert.run("two", "one", JSON.stringify(["file:///example", "https://example.com"]), "2026-12-03 12:00:00.1234567+08:00", "private");
    db.close();
    assert.deepEqual(readAgyActivity({databasePath:path, limit:1}), [{source:"agy", conversationId:"two", parentConversationId:"one", updatedAt:"2026-12-03T04:00:00.123Z", workspaceUris:["file:///example"]}]);
    assert.throws(() => readAgyActivity({databasePath:path, limit:0}));
    assert.throws(() => readAgyActivity({databasePath:join(dir,"missing.db")}));
  } finally { rmSync(dir, {recursive:true, force:true}); }
});
