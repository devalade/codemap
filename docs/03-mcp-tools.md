# MCP Tool Definitions

Transport: **stdio** (default) or **Streamable HTTP** on `127.0.0.1`. Server name: `codemap`, version from package.

## Workspace resolution

All tools accept optional `workspace` (absolute path to repo root). Fallback order:

1. Tool argument `workspace`
2. Env `CODEMAP_WORKSPACE`
3. Nearest `.codemap/index.db` walking up from `cwd`

## Tool catalog

### `get_task_context` (primary)

Retrieve ranked context for a natural-language task.

**Input:**

```json
{
  "type": "object",
  "required": ["task"],
  "properties": {
    "task": { "type": "string", "description": "What the agent is trying to do" },
    "workspace": { "type": "string" },
    "max_files": { "type": "integer", "default": 12, "maximum": 50 },
    "max_symbols": { "type": "integer", "default": 30, "maximum": 100 },
    "include_snippets": { "type": "boolean", "default": true },
    "max_snippet_lines": { "type": "integer", "default": 40 },
    "token_budget": { "type": "integer", "description": "Soft limit for estimated response tokens" }
  }
}
```

**Output:**

```json
{
  "task": "string",
  "workspace": { "root": "string", "status": "idle|indexing|stale|error", "graphVersion": 0 },
  "files": [{ "path": "string", "score": 0.0, "reason": "string", "snippet": "string?" }],
  "symbols": [{ "qualifiedName": "string", "kind": "string", "file": "string", "score": 0.0, "reason": "string" }],
  "patterns": [{ "title": "string", "description": "string", "file": "string" }],
  "graph": { "nodes": [], "edges": [], "truncated": false },
  "warnings": [{ "code": "string", "message": "string", "files": ["string"] }],
  "meta": { "indexAgeMs": 0, "estimatedTokens": 0 }
}
```

---

### `search_code`

Lexical + optional semantic (Phase 3) search over symbols and file paths.

```json
{
  "required": ["query"],
  "properties": {
    "query": { "type": "string" },
    "workspace": { "type": "string" },
    "kinds": { "type": "array", "items": { "type": "string" } },
    "limit": { "type": "integer", "default": 20 }
  }
}
```

Returns: `{ "hits": [{ "symbolId", "qualifiedName", "file", "score", "match" }] }`

---

### `get_symbol`

```json
{
  "required": ["name"],
  "properties": {
    "name": { "type": "string", "description": "Simple or qualified symbol name" },
    "workspace": { "type": "string" },
    "file": { "type": "string", "description": "Disambiguate by file path" }
  }
}
```

Returns: full symbol record, definition span, optional cached summary.

---

### `get_references`

```json
{
  "required": ["symbol"],
  "properties": {
    "symbol": { "type": "string", "description": "qualifiedName or symbolId" },
    "workspace": { "type": "string" },
    "limit": { "type": "integer", "default": 50 }
  }
}
```

---

### `get_definition`

Jump to definition for symbol or file:line position.

```json
{
  "properties": {
    "symbol": { "type": "string" },
    "file": { "type": "string" },
    "line": { "type": "integer" },
    "column": { "type": "integer" },
    "workspace": { "type": "string" }
  }
}
```

One of `symbol` or (`file` + `line`) required.

---

### `get_call_hierarchy`

```json
{
  "required": ["symbol"],
  "properties": {
    "symbol": { "type": "string" },
    "direction": { "enum": ["incoming", "outgoing", "both"], "default": "both" },
    "depth": { "type": "integer", "default": 3, "maximum": 6 },
    "workspace": { "type": "string" }
  }
}
```

Returns tree: `{ "root": "...", "children": [...] }`

---

### `get_related_files`

```json
{
  "required": ["path"],
  "properties": {
    "path": { "type": "string" },
    "depth": { "type": "integer", "default": 2 },
    "direction": { "enum": ["dependencies", "dependents", "both"], "default": "both" },
    "workspace": { "type": "string" }
  }
}
```

---

### `find_implementation`

For interface/type name, list implementing symbols.

```json
{
  "required": ["symbol"],
  "properties": {
    "symbol": { "type": "string" },
    "workspace": { "type": "string" },
    "limit": { "type": "integer", "default": 25 }
  }
}
```

---

### `find_dependents`

Symbols or files that depend on target.

```json
{
  "required": ["symbol"],
  "properties": {
    "symbol": { "type": "string" },
    "depth": { "type": "integer", "default": 3 },
    "workspace": { "type": "string" }
  }
}
```

---

### `codemap_status` (operational)

```json
{
  "properties": {
    "workspace": { "type": "string" }
  }
}
```

Returns indexing progress, queue depth, adapter health—no codebase content.

---

### `refresh_index` (optional explicit)

```json
{
  "properties": {
    "workspace": { "type": "string" },
    "paths": { "type": "array", "items": { "type": "string" } },
    "wait": { "type": "boolean", "default": false }
  }
}
```

## Error contract

```json
{
  "isError": true,
  "content": [{ "type": "text", "text": "CODEMAP_NOT_INDEXED: run codemap index" }]
}
```

| Code | Meaning |
|------|---------|
| `WORKSPACE_NOT_FOUND` | No registry entry |
| `NOT_INDEXED` | DB missing or empty |
| `STALE_INDEX` | Success with warnings |
| `SYMBOL_NOT_FOUND` | No match |
| `AMBIGUOUS_SYMBOL` | Multiple matches; list candidates |

## MCP server registration (example)

```typescript
server.registerTool('get_task_context', {
  description: 'Primary context retrieval for a coding task. Returns files, symbols, graph slice, and warnings.',
  inputSchema: taskContextInputSchema,
}, handleGetTaskContext);
```

## Agent usage guidance (tool descriptions)

Embed in MCP `description` fields:

- Prefer **`get_task_context`** at task start instead of reading directories.
- Use **`get_definition` / `get_references`** for precise navigation after context pack.
- Do not request `include_snippets: true` if symbol list alone suffices—saves tokens.

## Rate and size limits

- Max response payload: **512 KB** (truncate with `truncated: true`)
- Max concurrent tool calls per workspace: **8**
- `get_task_context` max once per 2s per identical task hash (dedupe cache 30s)
