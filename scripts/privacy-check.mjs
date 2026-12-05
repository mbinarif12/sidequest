// Fails if any word from private/blocklist.txt (real student names, course codes… one per line; git-ignored)
// appears in a file that goes to GitHub. With no blocklist (e.g. on GitHub's servers) it does nothing.
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
const list = "private/blocklist.txt";
if (!existsSync(list)) { console.log("privacy check: no private/blocklist.txt, skipped"); process.exit(0); }
const words = readFileSync(list, "utf8").split(/\r?\n/).map(w => w.trim()).filter(w => w && !w.startsWith("#"));
const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split("\n").filter(f => f && !f.startsWith("private/") && !/\.(png|jpg|pdf|xlsx)$/i.test(f));
const hits = [];
for (const f of files) {
  let text; try { text = readFileSync(f, "utf8"); } catch { continue; }
  for (const w of words) { const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"); const m = text.match(re); if (m) hits.push(`${f}: "${m[0]}"`); }
}
if (hits.length) { console.error("✗ privacy check: real names or codes found:\n  " + hits.join("\n  ")); process.exit(1); }
console.log(`✓ privacy check: none of ${words.length} private words in ${files.length} files`);
