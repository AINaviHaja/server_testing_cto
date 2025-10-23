#!/usr/bin/env node
import express from "express";
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const app = express();
app.use(express.json({ limit: "256kb" }));

// Fixed working directory: your source code folder
const CODE_DIR = "/home/devops/deploy/CTO/CTO_Inputs";

// POST /chat  { "message": "your prompt here" }
app.post("/chat", (req, res) => {
  let msg = (req.body?.message || "").toString().trim();
  if (!msg) return res.status(400).json({ ok: false, error: "message required" });

  // small guard against very large prompts
  if (msg.length > 8000) msg = msg.slice(0, 8000);

  // write prompt to a temp file to avoid shell arg limits
  const promptFile = path.join(os.tmpdir(), `claude_prompt_${Date.now()}.txt`);
  fs.writeFileSync(promptFile, msg, "utf8");

  const outFile = path.join(os.tmpdir(), `claude_out_${Date.now()}.txt`);

  // Expect script:
  // - cd into CODE_DIR
  // - start `claude`
  // - wait for `> `
  // - send the prompt (from file)
  // - capture the first full reply (until console shows next prompt)
  // - write to outFile, exit
  const expectScript = `
    log_user 0
    set timeout 300
    set codedir "${CODE_DIR}"
    set promptFile "${promptFile}"
    set out "${outFile}"

    spawn bash -lc "cd \\"$codedir\\" && claude"
    expect "> "
    send -- "[exec cat $promptFile]\\r"

    set content ""
    expect {
      -re {(?s)(.*)\\n.*?> $} { set content $expect_out(1,string) }
      timeout { set content $expect_out(buffer) }
    }

    set fh [open $out "w"]
    puts $fh $content
    close $fh

    send -- "/exit\\r"
    expect eof
  `;

  const child = spawn("expect", ["-c", expectScript], { stdio: ["ignore", "pipe", "pipe"] });

  let err = "";
  child.stderr.on("data", d => { err += d.toString(); });
  child.on("close", code => {
    fs.unlink(promptFile, () => {});
    if (code !== 0) return res.status(500).json({ ok: false, error: `expect exited ${code}`, detail: err });
    const text = fs.readFileSync(outFile, "utf8");
    fs.unlink(outFile, () => {});
    return res.json({ ok: true, cwd: CODE_DIR, reply: text.trim() });
  });
});

const PORT = process.env.PORT || 3010; // use 3010 or any port you like
app.listen(PORT, () => console.log(`Claude minimal middleware on :${PORT}, cwd=${CODE_DIR}`));

