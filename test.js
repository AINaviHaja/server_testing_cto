const express = require("express");
const { exec } = require("child_process");
const path = require("path");

const app = express();
app.use(express.json());

// Absolute path to Claude CLI binary
const CLAUDE_PATH = "/root/.nvm/versions/node/v20.19.0/bin/claude";

// Working directory
const WORK_DIR = "/home/devops/deploy/CTO/CTO_Inputs/";

// Escape for single-quoted shell strings:  '  ->  '"'"'
function shSingleQuote(str) {
  return `'${String(str).replace(/'/g, `'\"'\"'`)}'`;
}

/**
 * POST /chat
 * Body: { "message": "your text here" }
 */
app.post("/chat", (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: "Missing 'message' in request body" });

  // Build a PTY-wrapped command. We avoid echo (which can mangle newlines);
  // use printf %s to pass raw content. We pass -p and --output-format text to skip TUI.
  // Important: everything inside script -c must be single-quoted, so we single-quote the
  // whole snippet and escape any single quotes inside message with shSingleQuote().
  const quoted = shSingleQuote(message);
  const inner = `cd ${WORK_DIR} && printf %s ${quoted} | ${CLAUDE_PATH} -p --output-format text`;

  const cmd = `script -qfec ${shSingleQuote(inner)} /dev/null`;

  exec(
    cmd,
    {
      env: {
        ...process.env,
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, // must be set in PM2 env
      },
      maxBuffer: 10 * 1024 * 1024,
    },
    (error, stdout, stderr) => {
      if (error) {
        console.error("❌ Claude CLI error:", stderr || error.message);
        return res.status(500).json({ error: "Claude CLI failed", details: stderr || error.message });
      }
      res.json({ success: true, response: stdout.trim() });
    }
  );
});

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`🚀 Claude server running at http://localhost:${PORT}`);
});
