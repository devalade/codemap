#!/usr/bin/env python3
"""Extract symbols and imports from a Python file (stdlib ast)."""
import ast
import json
import sys
from pathlib import Path


def qualified_name(node: ast.AST, parts: list[str]) -> str:
    if isinstance(node, ast.ClassDef):
        return ".".join(parts + [node.name])
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return ".".join(parts + [node.name])
    return ".".join(parts)


def visit(node: ast.AST, parts: list[str], symbols: list, imports: list, rel_path: str) -> None:
    if isinstance(node, ast.Import):
        for alias in node.names:
            imports.append({"module": alias.name, "line": node.lineno, "col": node.col_offset})
    elif isinstance(node, ast.ImportFrom):
        mod = node.module or ""
        imports.append({"module": mod, "line": node.lineno, "col": node.col_offset, "from": True})

    if isinstance(node, ast.ClassDef):
        symbols.append({
            "kind": "class",
            "name": node.name,
            "qualifiedName": qualified_name(node, parts),
            "startLine": node.lineno,
            "startCol": node.col_offset,
            "endLine": node.end_lineno or node.lineno,
            "endCol": node.end_col_offset or 0,
            "startByte": 0,
        })
        for child in node.body:
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                visit(child, parts + [node.name], symbols, imports, rel_path)
    elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and not parts:
        symbols.append({
            "kind": "function",
            "name": node.name,
            "qualifiedName": node.name,
            "startLine": node.lineno,
            "startCol": node.col_offset,
            "endLine": node.end_lineno or node.lineno,
            "endCol": node.end_col_offset or 0,
            "startByte": 0,
        })


def main() -> None:
    if len(sys.argv) < 3:
        print(json.dumps({"error": "usage: extract.py <root> <rel_path>"}))
        sys.exit(1)
    root = Path(sys.argv[1])
    rel = sys.argv[2]
    path = root / rel
    try:
        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(path))
    except Exception as e:
        print(json.dumps({"error": str(e), "filePath": rel}))
        sys.exit(0)

    symbols: list = []
    imports: list = []
    for node in tree.body:
        visit(node, [], symbols, imports, rel)

    print(json.dumps({"filePath": rel, "symbols": symbols, "imports": imports}))


if __name__ == "__main__":
    main()
