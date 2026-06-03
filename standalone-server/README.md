# Classroom Sync Standalone Server

Run this once per instructor VM (for example from `C:\assets\classroom-sync-server`) and keep it running during class.

## 1. Install

```bash
npm install
```

## 2. Configure

Environment variables:

- `CLASS_ROOT` (default `C:\Users\Student\class`)
- `PORT` (default `3000`)
- `AUTH_MODE` (`none` or `token`, default `none`)
- `TOKEN` (required if `AUTH_MODE=token`)
- `EXTRA_IGNORE` (comma-separated patterns, optional)
- `BIND_HOST` (default `0.0.0.0`)
- `HOST_IP` (optional override for the printed share URL)

## 3. Start

```bash
npm start
```

The server prints private IP URL candidates to share with students.
