#!/usr/bin/env node
import { readAgyActivity, readAgyQuota } from "./index";

async function main() {
  const command = process.argv[2];
  if (command === "--help" || command === "-h") {
    console.log("用法：gemini-usage quota | activity");
    return;
  }
  if (command !== "quota" && command !== "activity") throw new Error("用法：gemini-usage quota | activity");
  const result = command === "quota" ? await readAgyQuota() : readAgyActivity();
  console.log(JSON.stringify(result, null, 2));
}
main().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
