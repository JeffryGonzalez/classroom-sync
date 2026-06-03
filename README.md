# Classroom Sync

Classroom Sync is a VS Code extension for students to pull instructor code from a standalone server.

## Architecture

- **Standalone server** (`standalone-server/`) runs independently of VS Code on the instructor machine.
- **VS Code extension** is always a client (no instructor/student mode switching).
- Sync is **pull-only** from instructor to student.

## Student workflow

1. Run **Classroom Sync: Connect to Instructor** and enter instructor IP/port (optionally with token query).
2. Right-click file/folder and run **Sync from Instructor**.
3. Run **Classroom Sync: Browse Instructor Content** to discover new directories/files and choose what to pull.
4. Right-click a file and run **Compare with Instructor** to open a VS Code diff view.

## Path behavior

All sync paths are resolved against `classroomSync.classRoot` (default `C:\Users\Student\class`), not the currently opened workspace folder. This allows students to open any nested subdirectory while keeping sync paths consistent.

## Extension settings

| Setting | Default | Description |
|---|---|---|
| `classroomSync.classRoot` | `C:\Users\Student\class` | Base directory for all relative sync paths |
| `classroomSync.instructorHost` | `""` | Instructor server host/IP |
| `classroomSync.port` | `3000` | Instructor server port |
| `classroomSync.authMode` | `"none"` | `none` or `token` |
| `classroomSync.token` | `""` | Token value used only when `authMode=token` |
| `classroomSync.alwaysAllowSync` | `false` | Skip sync confirmations |

## Standalone instructor server

See `standalone-server/README.md`.

The server:

- serves files from configured `CLASS_ROOT`
- exposes `/manifest`, `/files/*`, and `/dir/*`
- respects `.gitignore` plus built-in and optional `EXTRA_IGNORE` patterns
- prints private IP URL candidates at startup (or `HOST_IP` override)

## Build extension

```bash
npm install
npm run compile
```
