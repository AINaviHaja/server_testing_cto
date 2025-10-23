// cto.js (SDK version - no CLI, no TTY issues)
const express = require("express");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
app.use(express.json());

// --- Config ---
const PORT = 3001;
//const MODEL = "claude-3-7-sonnet-2025-02-19"; // pick your preferred model
const MODEL = "claude-3-7-sonnet-20250219"
const MAX_TOKENS = 1024;

// --- Client ---
const API_KEY = process.env.ANTHROPIC_API_KEY || "";
if (!API_KEY) {
  console.warn(
    "[WARN] ANTHROPIC_API_KEY is missing. Set it in your PM2 env or ecosystem.config.js"
  );
}
const anthropic = new Anthropic({ apiKey: API_KEY });

// --- Routes ---

/**
 * POST /chat
 * Body: { "message": "your text here" }
 */
app.post("/chat", async (req, res) => {
  try {
    const message = String(req.body?.message ?? "").trim();
    if (!message) {
      return res.status(400).json({ ok: false, error: "Missing 'message' in request body" });
    }
    if (!API_KEY) {
      return res.status(500).json({ ok: false, error: "Server missing ANTHROPIC_API_KEY" });
    }

    const resp = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      messages: [{ role: "user", content: message }],
    });

    // SDK returns content blocks; join all text blocks
    const text =
      (resp?.content || [])
        .map((b) => (b?.type === "text" ? b.text : ""))
        .join("")
        .trim() || "";

    return res.json({ ok: true, text });
  } catch (err) {
    console.error("Claude API error:", err?.response?.data || err?.message || err);
    return res.status(500).json({
      ok: false,
      error: "Claude API call failed",
      details: String(err?.message || err),
    });
  }
});

/**
 * Simple health check
 */
app.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "cto-backend",
    anthropicKeyLoaded: Boolean(API_KEY),
  });
});

// --- Start ---
app.listen(PORT, () => {
  console.log(`🚀 Claude server (SDK) running at http://localhost:${PORT}`);
});
