import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// The project must not name the old vendor or a real account domain. The
// words are assembled from fragments so this guard itself does not contain
// the forbidden strings.
const banned = ["union" + "tech", "getdeepin" + ".org", "UT" + "00" + "49" + "91"];

const root = path.resolve(import.meta.dirname, "..");
const files = [
  "README.md",
  "AGENTS.md",
  "package.json",
  "LICENSE",
  ...fs.readdirSync(path.join(root, "src")).map((name) => `src/${name}`),
  ...fs.readdirSync(path.join(root, "test")).map((name) => `test/${name}`),
];

test("the project contains no old vendor name or real account domain", () => {
  for (const file of files) {
    const full = path.join(root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, "utf8").toLowerCase();
    for (const word of banned) {
      assert.equal(
        text.includes(word.toLowerCase()),
        false,
        `${file} contains a forbidden string`,
      );
    }
  }
});
