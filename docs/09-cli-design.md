# CLI Design

Binary: `codemap` (Node shebang or compiled `codemap` from `pkg`).

Global flags: `--config <path>`, `--json`, `--verbose`, `-q`.

## Command tree

```
codemap
├── init [path]              # create .codemap config stub
├── index [path]             # scan workspace
├── watch [path]             # index + filesystem watch (foreground daemon)
├── status [path]            # index health
├── search <query>           # lexical symbol search
├── symbol <name>            # show symbol details
├── refs <name>              # list references
├── context <task>           # print get_task_context (debug/agent preview)
├── graph
│   ├── deps <file>          # file dependency tree
│   └── calls <symbol>       # call hierarchy
├── mcp                      # start MCP stdio server
├── daemon                   # background indexer + socket IPC
├── doctor [path]            # validate DB, adapters, repair
└── workspace
    ├── list
    ├── add <path>
    └── remove <path>
```

## Command specifications

### `codemap init [path]`

Creates:

- `.codemap/config.toml` (optional overrides)
- registers workspace in `~/.codemap/workspaces.json`

```bash
codemap init .
# Wrote .codemap/config.toml
# Registered workspace /Users/dev/myapp
```

### `codemap index [path]`

| Flag | Description |
|------|-------------|
| `--full` | Ignore hashes, re-index all |
| `--paths <glob>` | Partial index |
| `--no-watch` | One-shot (default) |
| `--parallel <n>` | Adapter concurrency |

Exit codes: `0` success, `1` partial errors, `2` fatal.

```bash
codemap index . --full
codemap index . --paths 'src/auth/**'
```

### `codemap watch [path]`

Runs indexer loop + file watcher. Used when not using system daemon.

```bash
codemap watch . --debounce 150
```

### `codemap status [path]`

Human table or `--json` for scripts.

```
Workspace:  /Users/dev/myapp
Status:     idle (graph v42)
Files:      1,204 indexed / 1,210 total (6 pending, 0 errors)
Queue:      0 jobs
Last index: 2026-06-04T10:22:01Z
Adapters:   typescript@1.0.0 (ok), python@0.9.0 (ok)
```

### `codemap context <task>`

Primary debugging command for context quality.

```bash
codemap context "Add password reset" --max-files 15 --json
```

Output matches MCP `get_task_context` schema.

### `codemap search <query>`

```bash
codemap search "resetPassword" --kind function --limit 10
```

### `codemap mcp`

Starts MCP server on stdio. IDE config snippet:

```json
{
  "mcpServers": {
    "codemap": {
      "command": "codemap",
      "args": ["mcp"],
      "env": { "CODEMAP_WORKSPACE": "${workspaceFolder}" }
    }
  }
}
```

### `codemap daemon`

| Subcommand | Description |
|------------|-------------|
| `start` | Fork to background, write pid file |
| `stop` | SIGTERM graceful shutdown |
| `restart` | |
| `status` | Running / not |

Socket: `~/.codemap/daemon.sock` (JSON-RPC, newline-delimited)

| RPC method | Description |
|------------|-------------|
| `ping` | Health check |
| `daemon.status` | Running workspaces + registry |
| `daemon.shutdown` | Graceful stop |
| `workspace.add` | Register path + start watch |
| `workspace.remove` | Stop watch + unregister |
| `workspace.list` | Registry entries |
| `workspace.status` | Index stats for one root |
| `workspace.index` | Trigger full/partial scan |

Registry file: `~/.codemap/workspaces.json`

```bash
codemap daemon start ./app-a
codemap workspace add ./app-b
codemap daemon status --json
```

### `codemap doctor [path]`

Checks:

- Schema version vs binary
- Orphan edges
- Adapter binaries on PATH
- Corrupt FTS

| Flag | Action |
|------|--------|
| `--repair` | Rebuild FTS, prune orphans |
| `--rebuild` | Full re-index |

```bash
codemap doctor . --repair
```

## Config file (`.codemap/config.toml`)

```toml
[workspace]
name = "myapp"

[index]
debounce_ms = 150
max_closure_files = 64

[adapters]
enabled = ["typescript", "python"]
typescript.project = "./tsconfig.json"

[context]
default_max_files = 12
default_token_budget = 8000

# Summaries are agent-written via MCP (set_symbol_summary), not CLI-generated.
```

## Global config (`~/.codemap/config.toml`)

```toml
[daemon]
socket = "~/.codemap/daemon.sock"
log_level = "info"

[telemetry]
enabled = false
```

## Output formats

| Flag | Format |
|------|--------|
| default | ANSI tables, spinner on TTY |
| `--json` | machine-readable |
| `--jsonl` | streaming events for `index` progress |

## CI usage

```yaml
- run: npm install -g @codemap/cli
- run: codemap index . --json > index-report.json
- run: codemap doctor . --json
```

Fail build if `filesError > 0` threshold exceeded (configurable).

## Environment variables

| Variable | Purpose |
|----------|---------|
| `CODEMAP_WORKSPACE` | Default repo root |
| `CODEMAP_CONFIG` | Config file path |
| `CODEMAP_DB` | Override DB path |
| `CODEMAP_LOG` | `debug` \| `info` \| `warn` |
| `CODEMAP_DAEMON_SOCKET` | IPC path |

## UX principles

- **Progress always visible** on long `index` (files/sec, ETA).
- **Actionable errors** ("Pyright not found: pip install pyright").
- **Idempotent** commands safe to rerun in scripts.
