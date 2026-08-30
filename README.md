# Classroom Sync

A VS Code extension for live coding sessions. The instructor's machine serves files over HTTP; students pull the files they need with a right-click. The instructor can also push files (lab sheets, instructions, etc.) directly into each student's workspace.

---

## How it works — the two roles

The extension ships as a single `.vsix` and is installed on every VM in the class image. Which role it runs depends on a single environment variable:

| Environment variable | Role |
|---|---|
| `CLASSROOM_SYNC_ROLE=instructor` | Instructor mode |
| *(not set, or anything else)* | Student mode (default) |

Set `CLASSROOM_SYNC_ROLE=instructor` as a **system environment variable** on your instructor VM before class. Student VMs get the extension as-is.

---

## Instructor workflow

### Before class

1. Confirm `CLASSROOM_SYNC_ROLE=instructor` is set in your system environment.
2. Open your course workspace in VS Code.
3. Open **Settings** (`Ctrl+,`) and set:
   - `classroomSync.token` — pick any short passphrase (e.g. `bluewhale42`). You'll share this verbally or in the Teams chat at the start of class.
   - `classroomSync.port` — default is `3000`. Change only if that port is in use.
   - `classroomSync.studentHosts` — list of student VM IPs and ports for push, e.g. `["10.0.0.5:3000", "10.0.0.6:3000"]`. Can be left empty if you don't use push.

### At the start of class

1. VS Code will **auto-start the sync server** when it opens (because the role is `instructor`). The status bar in the bottom-right will show **$(broadcast) Sync: Serving**.
2. Post your IP address and token in the Teams chat, like: `10.0.0.4  token: bluewhale42`. Students will connect using these.
3. If the server ever stops (status bar shows **Sync: Stopped**, yellow background), click it or run **Classroom Sync: Start Instructor Server** from the command palette.

### During class — pushing files to students

When you want to send a file (lab instructions, a PDF, a cheat sheet) to all students:

1. Right-click the file in the Explorer.
2. Choose **Classroom Sync: Push to Students**.
3. The extension sends the file to every host in `classroomSync.studentHosts`. A notification confirms success.

Students receive the file at `<workspace>/incoming/<file-slug>/<filename>` and get a pop-up offering to open it. If you push an updated version of the same file later, the old version is automatically renamed with a timestamp (e.g. `lab1-2026-03-22T14-05.pdf`) and the new file lands at the normal name so students always find it in the same place.

### During class — pushing a folder to students

When you want to hand out a whole directory (a starter project, a lab folder, a solution):

1. Right-click the folder in the Explorer.
2. Choose **Classroom Sync: Push Folder to Students**.
3. The folder is zipped and sent to every host in `classroomSync.studentHosts`.

The folder lands in each student's workspace at the **same relative path it has in yours** — push `labs/lab3` and they get `labs/lab3`.

**A push never overwrites.** If a student already has a directory at that path, their copy is left completely alone and that student is reported as skipped — there is no diffing or merging. The notification tells you the split, e.g. *"Pushed "labs/lab3" to 9 student(s); 3 already had it (skipped)."*

A student who wants your version has to make room for it by renaming or deleting their own directory first, then you push again. (Contrast this with **Sync from Instructor**, which the student initiates and which *does* overwrite — that's the tool for catching up on a folder they already have.)

Only folders inside your workspace can be pushed, and the workspace root itself cannot be pushed.

---

## Student workflow

### At the start of class (one time per workspace)

1. Open the command palette (`Ctrl+Shift+P`) and run **Classroom Sync: Connect to Instructor**.
2. Paste what the instructor posted in Teams. You can paste just an IP (`10.0.0.4`) or a full connection string (`10.0.0.4:3000?token=bluewhale42`). The extension parses it and saves everything to your workspace settings.
3. The status bar shows **$(cloud-download) Sync: Student** — you're ready.

You only need to do this once per workspace. The settings are saved to `.vscode/settings.json`.

### During class — syncing a single file

If you fall behind and the instructor has moved a file forward:

1. Right-click the file in the Explorer.
2. Choose **Sync from Instructor**.
3. A dialog shows what will be overwritten. Confirm to pull the instructor's version.
4. To skip the confirmation in future syncs, choose **Always Allow** once. (You can reset this in settings: `classroomSync.alwaysAllowSync: false`.)

### During class — syncing a whole folder

If you missed several steps and want to catch up on a whole directory:

1. Right-click the folder in the Explorer.
2. Choose **Sync from Instructor**.
3. A dialog shows exactly what will be added, updated, and **deleted** (files in your folder that the instructor doesn't have). Review the list, then confirm.
4. The extension downloads the directory as a zip and extracts it atomically — either everything lands or nothing does.

### During class — browsing instructor files

If you want to pick specific files rather than sync a whole folder:

1. Run **Classroom Sync: Browse Instructor Files** from the command palette (or click the status bar item).
2. A searchable list of all files in the instructor's workspace appears, with last-modified times.
3. Select one or more files and confirm — they are written to the same relative paths in your workspace.

### Receiving pushed files from the instructor

When the instructor pushes a file to you, a notification pops up: *"Instructor pushed a file: incoming/lab1-pdf/lab1.pdf"*. Click **Show File** to open it, or find it in the Explorer under `incoming/`.

When the instructor pushes a **folder**, it appears at the same path they have it at (e.g. `labs/lab3/`) and you get *"Instructor pushed a folder: labs/lab3"* with a **Show Folder** button.

If you already have a folder at that path, the push is silently ignored and **your work is never touched or overwritten**. To take the instructor's copy instead, rename or delete your folder and ask them to push again.

---

## Settings reference

| Setting | Default | Description |
|---|---|---|
| `classroomSync.port` | `3000` | Port the instructor server (and student push listener) binds to |
| `classroomSync.token` | `""` | Shared secret. Every request must include this as the `X-Sync-Token` header |
| `classroomSync.instructorHost` | `""` | *(Student)* Instructor IP or hostname — set by **Connect to Instructor** |
| `classroomSync.studentHosts` | `[]` | *(Instructor)* List of `"ip:port"` strings to push to |
| `classroomSync.alwaysAllowSync` | `false` | Skip confirmation prompts when syncing (per workspace) |

---

## Security note

The shared token is a simple secret passed as an HTTP header. It is **not** encrypted in transit. This is intentional and acceptable because all VMs are on a private Azure network and the extension is for classroom use only. Do not expose the server port to the public internet.

---

## Building and installing

```bash
npm install
npm run compile
npx vsce package   # produces classroom-sync-0.1.0.vsix
```

Install on any machine via **Extensions → … → Install from VSIX…** and select the `.vsix` file.

---

## Development

Open this folder in VS Code. Use the **Run Extension — Instructor** or **Run Extension — Student** launch configuration (`F5`) to start a development host with the appropriate role. Both configs are in `.vscode/launch.json` — no environment setup needed; the `env` block handles it.
