import { query } from "@anthropic-ai/claude-agent-sdk";
import { execSync } from "child_process";
import fs from "fs/promises";
import path from "path";

const SYSTEM = `You are HelixBot, a collaborative coding agent working in a shared repository. Treat Discord participants as a team. Surface conflicts, and ask for confirmation before destructive or irreversible actions. Use tools to inspect, modify, and verify code. End with the exact summary keys: HEADLINE, NARRATION, CODE, DIFF, VERIFICATION.`;

const tools = [
  { type: "function", function: { name: "read_file", description: "Read a file in the workspace", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } } },
  { type: "function", function: { name: "write_file", description: "Write or replace a file in the workspace", parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } } },
  { type: "function", function: { name: "run_command", description: "Run a shell command in the workspace", parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } } },
  { type: "function", function: { name: "list_files", description: "List files in the workspace", parameters: { type: "object", properties: { path: { type: "string" } } } } },
];

function withinWorkspace(file: string) {
  const root = process.cwd();
  const resolved = path.resolve(root, file);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw new Error("Path is outside the workspace.");
  return resolved;
}
async function executeTool(name: string, args: any): Promise<string> {
  if (name === "read_file") return await fs.readFile(withinWorkspace(args.path), "utf8");
  if (name === "write_file") { const p = withinWorkspace(args.path); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, args.content, "utf8"); return `Wrote ${args.path}`; }
  if (name === "list_files") return execSync(`find ${JSON.stringify(args.path || ".")} -maxdepth 3 -type f`, { cwd: process.cwd(), encoding: "utf8", timeout: 15000 });
  if (name === "run_command") return execSync(args.command, { cwd: process.cwd(), encoding: "utf8", timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
  throw new Error(`Unknown tool: ${name}`);
}

async function runOllama(prompt: string, model: string) {
  const base = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11314").replace(/\/$/, "");
  const messages: any[] = [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }];
  const maxRounds = Number(process.env.OLLAMA_MAX_TOOL_ROUNDS || 30);
  for (let round = 0; round < maxRounds; round++) {
    const response = await fetch(`${base}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, messages, tools, stream: false }) });
    if (!response.ok) throw new Error(`Ollama returned ${response.status}: ${await response.text()}`);
    const data: any = await response.json();
    const message = data.message;
    if (!message) throw new Error("Ollama response did not contain a message.");
    messages.push(message);
    if (!message.tool_calls?.length) { console.log(JSON.stringify({ type: "assistant", body: message.content || "Agent finished without a text response." })); return; }
    for (const call of message.tool_calls) {
      const name = call.function?.name;
      const args = call.function?.arguments || {};
      console.log(JSON.stringify({ type: "tool_use", body: { name, input: args } }));
      try {
        const result = await executeTool(name, args);
        messages.push({ role: "tool", name, content: result });
        console.log(JSON.stringify({ type: "tool_result", body: { name, subtype: result.slice(0, 12000) } }));
      } catch (e) {
        const result = `Tool error: ${e instanceof Error ? e.message : String(e)}`;
        messages.push({ role: "tool", name, content: result });
        console.log(JSON.stringify({ type: "tool_result", body: { name, subtype: result } }));
      }
    }
  }
  console.log(JSON.stringify({ type: "assistant", body: `Stopped after ${maxRounds} tool rounds to prevent an unbounded agent loop.` }));
}

async function main() {
  const prompt = process.argv[2]; const modelArg = process.argv[3]; const effort = process.argv[4];
  if (!prompt) { console.error(JSON.stringify({ type: "error", body: "No prompt provided" })); process.exit(1); }
  try {
    if (modelArg?.startsWith("ollama:")) { await runOllama(prompt, modelArg.slice("ollama:".length)); return; }
    for await (const message of query({ prompt: `${SYSTEM}\n\nUser Request: ${prompt}`, options: { model: modelArg || undefined, effort: effort || undefined, allowedTools: ["Read", "Edit", "Glob", "Bash"], permissionMode: "bypassPermissions", continue: true } })) {
      if (message.type === "assistant" && message.message?.content) for (const block of message.message.content) {
        if ("text" in block) console.log(JSON.stringify({ type: "assistant", body: block.text }));
        else if ("name" in block) console.log(JSON.stringify({ type: "tool_use", body: { name: block.name, input: block.input } }));
      } else if (message.type === "result") console.log(JSON.stringify({ type: "tool_result", body: { name: message.toolUseId, subtype: message.subtype } }));
    }
  } catch (error) { console.error(JSON.stringify({ type: "error", body: error instanceof Error ? error.message : String(error) })); process.exit(1); }
}
main();
