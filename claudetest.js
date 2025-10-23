const express = require("express");
const { exec } = require("child_process");
const path = require("path");
const fs = require("fs");

const app = express();
app.use(express.json());

// Absolute path — no __dirname in front of it.
const CLAUDE_FOLDER = "/home/devops/deploy/CTO/CTO_Inputs";
const CLAUDE_PATH = path.join(CLAUDE_FOLDER, "claude");

// Quick health check to avoid curl -X POST during testing
app.get("/health", (req, res) => {
  res.json({ ok: true, pid: process.pid, claudeExists: fs.existsSync(CLAUDE_PATH) });
});

app.post("/chat", (req, res) => {
  const { message } = req.body || {};
  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "Missing 'message' in JSON body" });
  }

  if (!fs.existsSync(CLAUDE_PATH)) {
    return res.status(500).json({ error: `Claude CLI not found at ${CLAUDE_PATH}` });
  }

  // Echo -> Claude CLI
  const safeMsg = message.replace(/"/g, '\\"'); // minimal quoting
  const command = `echo "${safeMsg}" | "${CLAUDE_PATH}"`;

  exec(command, { env: process.env, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      console.error("Claude CLI error:", error, stderr);
      return res.status(500).json({ error: stderr || error.message });
    }
    res.json({ response: stdout.trim() });
  });
});

const PORT = process.env.PORT || 3010; // <— move off 3000
app.listen(PORT, () => {
  console.log(`Claude Chat API running on http://localhost:${PORT}`);
});

