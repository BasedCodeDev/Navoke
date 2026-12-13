# Store run and artifact paths relative to the project

Accepted for Navoke's local project store.

## Context

Moving a project or opening a Windows project on Linux invalidates absolute
paths in the run and artifact records. Matching a filename alone can associate
a record with the wrong file.

## Decision

Store project-owned run and artifact paths with a leading `./` and forward
slashes. Resolve them against the current project root at the storage boundary
so runtime callers continue to receive native absolute paths.

Recover legacy absolute paths using run identity and known storage layouts.
Check real paths to prevent a symlink from redirecting recovery outside the
project. Keep unresolved records intact so a later open can retry recovery.

## Consequences

A moved project can reuse its history without rewriting every path on each
move. Recovery requires filesystem checks and cannot restore missing files.
External files, saved workflow inputs and arbitrary plugin metadata remain
outside this portability guarantee.
