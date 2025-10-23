// index.js
// Claude Review API with detailed logging of each operation.

const express = require("express");
const { exec } = require("child_process");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

/* ===== Config (adjust if needed) ===== */
const PORT = process.env.PORT || 3010; // avoid nginx collision on 3000
const CLAUDE_PATH = "/root/.nvm/versions/node/v20.19.0/bin/claude"; // your CLI path
const SRC_FOLDER = "/home/devops/deploy/CTO/CTO_Inputs"; // your source folder

// Which file types to include in review (add/remove as needed)
const ALLOWED_EXTS = [".js", ".ts", ".json", ".cs", ".jsx", ".tsx", ".yml", ".yaml"];

// Folders to skip for speed/safety
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", ".turbo", "coverage"]);

// Max chars per file (to avoid token overflow)
const PER_FILE_CHAR_LIMIT = 4000;

// Max total chars aggregated (hard ceiling for a single run)
const TOTAL_CHAR_LIMIT = 200000; // ~200k chars

/* ===== Helpers ===== */
function shouldSkipDir(dirName) {
  return SKIP_DIRS.has(dirName);
}

function hasAllowedExt(filename) {
  const lower = filename.toLowerCase();
  return ALLOWED_EXTS.some(ext => lower.endsWith(ext));
}

function getAllFilesRecursive(rootDir) {
  const results = [];
  function walk(current) {
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (e) {
      console.error("[WARN] Cannot read directory:", current, e.message);
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!shouldSkipDir(entry.name)) {
          walk(fullPath);
        } else {
          console.log(`[SkipDir] ${fullPath}`);
        }
      } else {
        if (hasAllowedExt(entry.name)) {
          results.push(fullPath);
        } else {
          // Uncomment to see every skipped file:
          // console.log(`[SkipExt] ${fullPath}`);
        }
      }
    }
  }
  walk(rootDir);
  return results;
}

/* ===== Routes ===== */

// Health check
app.get("/health", (req, res) => {
  const claudeExists = fs.existsSync(CLAUDE_PATH);
  res.json({
    ok: true,
    port: PORT,
    srcFolder: SRC_FOLDER,
    claudePath: CLAUDE_PATH,
    claudeExists,
    pid: process.pid
  });
});

// Main: gather code and request recommendations
app.post("/recommend", (req, res) => {
  const { instruction, folder } = req.body || {};
  const root = folder && typeof folder === "string" ? folder : SRC_FOLDER;
  const prompt =
    instruction ||
    "Review this codebase and suggest concrete, actionable improvements (security, performance, reliability, code quality). Output as bullet points grouped by file and by category.";

  console.log("==================================================");
  console.log("==== Claude Operation Start ======================");
  console.log("Time:", new Date().toISOString());
  console.log("Root folder:", root);
  console.log("Instruction:", prompt);

  // Collect files
  const files = getAllFilesRecursive(root);
  console.log("Files found:", files.length);
  if (files.length === 0) {
    console.log("No files found to analyze.");
  } else {
    console.log("First few files:", files.slice(0, 10));
  }

  // Read files (with per-file limit + total limit)
  let totalChars = 0;
  let content = "";
  for (const file of files) {
    if (totalChars >= TOTAL_CHAR_LIMIT) {
      console.log(`[TOTAL_LIMIT] Stopping aggregation at ~${TOTAL_CHAR_LIMIT} chars`);
      break;
    }
    try {
      let data = fs.readFileSync(file, "utf8");
      const originalLen = data.length;

      // Truncate individual large files
      if (data.length > PER_FILE_CHAR_LIMIT) {
        console.log(`[Truncated] ${file} (${originalLen} chars -> ${PER_FILE_CHAR_LIMIT})`);
        data = data.slice(0, PER_FILE_CHAR_LIMIT) + "\n... [truncated]";
      } else {
        console.log(`[Read] ${file} (${originalLen} chars)`);
      }

      const chunk = `\n\n=== FILE: ${file} ===\n${data}`;
      // If adding this chunk will exceed TOTAL_CHAR_LIMIT, trim it
      if (totalChars + chunk.length > TOTAL_CHAR_LIMIT) {
        const allowed = TOTAL_CHAR_LIMIT - totalChars;
        content += chunk.slice(0, Math.max(0, allowed)) + "\n... [global truncated]";
        totalChars = TOTAL_CHAR_LIMIT;
        console.log(`[GLOBAL_TRUNCATED] Reached total char limit ~${TOTAL_CHAR_LIMIT}`);
        break;
      } else {
        content += chunk;
        totalChars += chunk.length;
      }
    } catch (e) {
      console.error("[ERROR] Reading file failed:", file, e.message);
    }
  }

  // Build final input for Claude
  const input =
    `${prompt}\n\n` +
    `Context: You are reviewing a mixed project containing UI, API and n8n workflows.\n` +
    `Please point to specific files/lines if possible and suggest concrete code changes.\n` +
    `Here are the project files and contents (truncated as needed):\n` +
    content;

  // Use JSON.stringify to safely escape the input for echo
  const command = `echo ${JSON.stringify(input)} | "${CLAUDE_PATH}"`;

  console.log("---- Executing Claude CLI ----");
  // Print only a preview of the command (to avoid dumping entire content)
  const cmdPreview = command.length > 300 ? command.slice(0, 300) + " ...[truncated]" : command;
  console.log("Command preview:", cmdPreview);

  exec(
    command,
    { env: process.env, maxBuffer: 100 * 1024 * 1024 }, // larger buffer just in case
    (error, stdout, stderr) => {
      console.log("---- Claude CLI Finished ----");
      if (error) {
        console.error("Claude CLI error:", error.message);
        if (stderr) console.error("Stderr:", stderr);
        console.log("==== Claude Operation Complete (ERROR) ====");
        return res.status(500).json({ error: stderr || error.message });
      }

      // Log output preview to console
      const outPreview = stdout ? stdout.slice(0, 1000) : "";
      console.log("Claude output (first 1000 chars):\n", outPreview);
      if (stdout && stdout.length > 1000) console.log("...[output truncated]");
      console.log("==== Claude Operation Complete (OK) ====");

      // Return full output to client
      res.json({
        recommendations: (stdout || "").trim(),
        meta: {
          filesAnalyzed: files.length,
          totalCharsAggregated: totalChars,
          perFileCharLimit: PER_FILE_CHAR_LIMIT,
          totalCharLimit: TOTAL_CHAR_LIMIT
        }
      });
    }
  );
});

/* ===== Start server ===== */
app.listen(PORT, () => {
  console.log(`Claude Review API running on http://localhost:${PORT}`);
});

