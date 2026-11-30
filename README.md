# HelixBot
#### Collaborative agentic coding

HelixBot enables collaborative agent-driven development through Discord. Sessions can use Anthropic Claude or local models served by Ollama.

## Setup

1. Create `.env` with `DISCORD_TOKEN`, `GUILD_ID`, and `CHANNEL_ID`. `ANTHROPIC_API_KEY` is only needed for Anthropic sessions.
2. Install: `pnpm install`
3. Run: `pnpm dev`

## Using local Ollama models

Start Ollama with its API reachable at `http://127.0.0.1:11314` (or set `OLLAMA_BASE_URL`). Ensure the selected model is installed and that HelixBot can reach the Ollama host. In a session channel, use `/model ollama:<model-name>`; for example `/model ollama:qwen3-coder`. No Anthropic API key is required for that session. Switch back to Claude by selecting a Claude model ID with `/model`.

Ollama agents currently have file-read, file-write, file-list and command execution tools. Command execution runs in the session repository. Treat shared session access as privileged.
