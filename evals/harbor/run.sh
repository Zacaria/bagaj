#!/bin/bash
# Runs Bagaj tasks in one harness.
#   [N=parallel] [K=attempts] [SKILL=dir] ./run.sh <agent> <job-name> [task ...]
#   agent: claude-code | codex | copilot-cli | gemini-cli
# Builds nothing: run ./build-image.sh first (it bakes the current worker/ into bagaj-eval:latest).
# Credentials come from this host's logins and are only passed as environment to the trial:
#   claude-code  ~/.claude/.credentials.json (subscription OAuth token)
#   codex        ~/.codex/auth.json (ChatGPT login)
#   copilot-cli  gh auth token (GitHub account with Copilot)
#   gemini-cli   GEMINI_API_KEY, else the key `gemini` saved in the keyring (needs the desktop session bus)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
agent=$1 job=$2
shift 2
tasks=("$@")
if [ ${#tasks[@]} -eq 0 ]; then
  tasks=(create-voice write-post feedback-new-version channel-feedback excerpts-off support-procedure skill-cleanup skill-state)
  case "$agent" in claude-code|codex) tasks+=(agent-by-name);; esac
fi
extra=()
case "$agent" in
  claude-code)
    CLAUDE_CODE_OAUTH_TOKEN=$(python3 -I -c 'import json,os;print(json.load(open(os.path.expanduser("~/.claude/.credentials.json")))["claudeAiOauth"]["accessToken"])')
    export CLAUDE_CODE_OAUTH_TOKEN CLAUDE_FORCE_OAUTH=1
    extra=(-m "${MODEL:-anthropic/claude-sonnet-5-6}")
    ;;
  codex)
    export CODEX_FORCE_AUTH_JSON=1
    # apps off: the ChatGPT login would otherwise load the account's real connectors (its real Bagaj too).
    extra=(-m "${MODEL:-openai/gpt-6.1-terra}" --ak 'config={"features":{"apps":false}}')
    ;;
  copilot-cli)
    COPILOT_GITHUB_TOKEN=$(gh auth token)
    export COPILOT_GITHUB_TOKEN
    [ -n "${MODEL:-}" ] && extra=(-m "$MODEL")
    ;;
  gemini-cli)
    # API key saved by `gemini` (« Use Gemini API Key ») in the desktop keyring; Google login no longer works for individuals.
    if [ -z "${GEMINI_API_KEY:-}" ]; then
      GEMINI_API_KEY=$(secret-tool lookup service gemini-cli-api-key account default-api-key |
        python3 -I -c 'import json,sys;print(json.load(sys.stdin)["token"]["accessToken"])')
    fi
    export GEMINI_API_KEY
    extra=(-m "${MODEL:-gemini/gemini-3.8-flash}")
    ;;
esac
# SKILL=<dir>: also install that skill in the harness (the « skill shipped with the plugin » carrier).
[ -n "${SKILL:-}" ] && extra+=(--skill "$SKILL")
paths=(-p "$here/tasks")
for t in "${tasks[@]}"; do paths+=(-i "$t"); done
cd "$here"
exec sg docker -c "$(printf '%q ' harbor run "${paths[@]}" -a "$agent" "${extra[@]}" -o "$here/jobs" --job-name "$job" -n "${N:-1}" -k "${K:-1}" --force-build -y)"
