# CodeMap MCP - Local Context Engine for AI Coding Agents

You are a senior software architect and staff engineer.

I want to build a product called **CodeMap MCP**.

## Vision

CodeMap is not a coding agent.

CodeMap is a local context engine that helps AI coding agents such as Claude Code, Codex CLI, OpenCode, Cursor, and other MCP-compatible tools understand large codebases while minimizing token consumption.

The goal is to avoid sending entire repositories to LLMs.

Instead of repeatedly reading hundreds of files, the agent should query a local knowledge graph and retrieve only the most relevant context for the current task.

## Problem

Today's coding agents frequently:

* Read entire files
* Read the same files multiple times
* Waste tokens understanding project structure
* Spend time discovering dependencies
* Lose context between tasks

This becomes expensive and slow on medium and large repositories.

## Proposed Solution

CodeMap continuously indexes a repository and stores structured metadata in a local database.

The repository remains the source of truth.

CodeMap never modifies source code.

CodeMap only observes, indexes, and serves context.

AI agents continue to edit files normally.

When files change, CodeMap updates its index automatically.

## Core Architecture

Repository
↓
Language Adapters
↓
CodeMap Indexer
↓
SQLite / libSQL
↓
MCP Server
↓
Claude Code / Codex / OpenCode

## Design Principles

* Local-first
* Fast
* Language-agnostic
* Minimal token usage
* Incremental indexing
* Repository is source of truth
* Agent edits code
* CodeMap only indexes code

## Technical Requirements

### Indexing

CodeMap must extract:

* Files
* Symbols
* Functions
* Methods
* Classes
* Interfaces
* Types
* Imports
* Exports
* References
* Dependencies
* Call graph
* Workspace graph

### Storage

Use SQLite or libSQL initially.

Store:

* Files
* Symbols
* Relationships
* References
* Dependency graph
* Cached AI summaries

### Language Support

Do not rely exclusively on Tree-sitter.

Prefer native language tooling when available:

TypeScript:

* TypeScript Compiler API

Python:

* Pyright

Go:

* gopls / go/packages

Rust:

* rust-analyzer

Java:

* jdtls

C#:

* Roslyn

Create a common abstraction layer so all language-specific analyzers produce a normalized schema.

### Normalized Schema

Every language should produce:

* Symbol
* Definition
* Reference
* Import
* Export
* Call Relationship
* Dependency Relationship

regardless of implementation language.

## MCP Integration

Expose tools such as:

search_code(query)

get_symbol(name)

get_references(symbol)

get_definition(symbol)

get_call_hierarchy(symbol)

get_related_files(path)

get_task_context(task)

find_implementation(interface)

find_dependents(symbol)

The primary tool should be:

get_task_context(task)

Example:

Task:
"Add password reset"

CodeMap should return:

* Relevant files
* Related symbols
* Dependency graph
* Existing implementation patterns
* Warnings about impacted modules

## Incremental Updates

CodeMap must monitor file changes.

When a file changes:

1. Re-analyze only affected files.
2. Update symbol graph.
3. Update references.
4. Update dependency graph.
5. Update cached summaries if needed.

Avoid full re-indexing whenever possible.

## AI Summaries

Do not generate summaries for every symbol upfront.

Use lazy generation:

* Generate summaries only when requested.
* Cache results.
* Recompute only when content changes.

Store:

* Summary
* Generated timestamp
* Content hash

## Future Features

* Semantic search
* Embeddings
* Architectural maps
* Cross-repository context
* Git history awareness
* Change impact analysis
* Agent memory
* Team knowledge graph

## Deliverables

Design:

1. High-level architecture
2. Database schema
3. MCP tool definitions
4. Language adapter architecture
5. Incremental indexing strategy
6. Dependency graph implementation
7. Task-context retrieval algorithm
8. API design
9. CLI design
10. MVP roadmap

Focus on building a production-grade foundation rather than a prototype.
