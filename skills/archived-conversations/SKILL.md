---
name: archived-conversations
description: >-
  Manage unarchived, archived, and trashed Antigravity conversations inside
  Antigravity's native UI sidecar panel (`sidecar://archived-conversations/panel/`)
  or via the CLI, calling the native product.v1.ConversationService API to list,
  group by project or exact day, filter by date range, batch archive/unarchive,
  stage items in a recoverable Trash, and perform user-confirmed permanent deletion.
---

# Archived Conversations Plugin

Use this skill whenever the user wants to open the **归档对话** management panel
inside Antigravity, or manage archived conversations and Trash via CLI.

## 1. Native In-Antigravity UI Panel (Primary)

This plugin ships an Antigravity UI Sidecar at `sidecars/panel/sidecar.json`
(`sidecar-id`: `archived-conversations/panel`, entrypoint:
`SIDECAR_UI_ENTRYPOINT_AUX_PANE`).

- The panel runs exclusively inside Antigravity's Auxiliary Pane (never opens an
  external browser), automatically inherits `ANTIGRAVITY_LS_ADDRESS` and
  `ANTIGRAVITY_CSRF_TOKEN`, and syncs Antigravity's native theme via
  `/preload.js`.
- Users can open it directly from Antigravity's pane **`+` menu → 归档对话**, OR
  by clicking the native pill link in chat:

  ```markdown
  [归档对话](sidecar://archived-conversations/panel/)
  ```

- When the user asks to open the archived conversations UI, emit the pill link
  `[归档对话](sidecar://archived-conversations/panel/)` (only when the plugin
  and sidecar are enabled and running). Do NOT open an external browser.

## 2. Companion CLI Commands (Optional)

All CLI commands share the exact same native `ConversationService` client and
`${PLUGIN_DATA}` Trash storage as the UI panel:

```sh
# List unarchived, archived, and Trash conversations (grouped by project or day)
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs list
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs list --tab unarchived --group time --from 2026-12-01 --to 2026-12-18
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs list --json

# Archive / unarchive via native UpdateConversation (supports batch)
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs archive <conversationId...>
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs unarchive <conversationId...>

# Stage into Trash / restore from Trash
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs trash <conversationId...>
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs restore <entryId...>

# Permanently delete via native DeleteConversation (REQUIRES explicit user confirmation)
node ~/.gemini/config/plugins/archived-conversations/bin/cli.mjs purge --confirm <entryId...>
```

## Safety Boundaries

1. **Always obtain explicit user confirmation before `purge --confirm`.**
   Before running `purge --confirm` via CLI, present every target's title,
   `entryId`, `conversationId`, project, and timestamp, explain that native
   `DeleteConversation` is permanent and irreversible, and wait for explicit
   user consent.
2. **Active & current conversation protection.** Conversations in
   `RUN_STATE_RUNNING`, `RUN_STATE_CANCELLING`, or equal to the active
   conversation ID are blocked from `trash` and `purge`.
3. **Top-level conversations only.** Hidden subagent conversations are excluded.
