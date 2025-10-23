const express = require("express");
const { exec } = require("child_process");
const path = require("path");

const app = express();
app.use(express.json());

// Absolute path to Claude CLI binary
const CLAUDE_PATH = "/root/.nvm/versions/node/v20.19.0/bin/claude";

// Working directory (where you want to run the command)
const WORK_DIR = "/home/devops/deploy/CTO/CTO_Inputs/";

/**
 * POST /chat
 * Body: { "message": "your text here" }
 */
app.post("/chat", (req, res) => {
  const { message } = req.body;

  if (!message) {
    return res.status(400).json({ error: "Missing 'message' in request body" });
  }

  // Escape double quotes in message
  const safeMessage = message.replace(/"/g, '\\"');

  // Build command (use stdin via echo + pipe)
  const cmd = `cd ${WORK_DIR} && echo "${safeMessage}" | ${CLAUDE_PATH}`;

  // Execute command with Claude CLI
  exec(
    cmd,
    {
      env: {
        ...process.env,
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, // Pass API key
      },
      maxBuffer: 10 * 1024 * 1024, // Increase buffer for long responses
    },
    (error, stdout, stderr) => {
      if (error) {
        console.error("❌ Claude CLI error:", stderr || error.message);
        return res.status(500).json({
          error: "Claude CLI failed",
          details: stderr || error.message,
        });
      }

      res.json({
        success: true,
        response: stdout.trim(),
      });
    }
  );
});

// Start Express server
const PORT = 3001;
app.listen(PORT, () => {
  console.log(`🚀 Claude server running at http://localhost:${PORT}`);
});
