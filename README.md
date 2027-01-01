[![Stand With Ukraine](https://raw.githubusercontent.com/vshymanskyy/StandWithUkraine/main/banner2-direct.svg)](https://vshymanskyy.github.io/StandWithUkraine)
[![Support Ukraine Badge](https://bit.ly/support-ukraine-now)](https://github.com/support-ukraine/support-ukraine)

# <img src="icon.png" alt="" width="40" height="40" align="top"> VS Code Bridge for Claude Code

A VS Code extension and a Claude Code plugin. Claude Code sees what you see in VS Code.

- **Your browser pages:** press **Share with Agent**, and Claude reads, screenshots and clicks the page.
- **Your selection:** text you select in the Markdown Editor, in the Markdown preview, in a SemanticDiff diff or on a shared browser page, and the image in front, reach Claude with your prompt ([microsoft/vscode#271104](https://github.com/microsoft/vscode/issues/271104)).
- **VS Code's tools:** type errors, rename, go to definition and any command, as an MCP server.
- **Chat links:** a file link in Claude Code's chat opens in the editor you chose (fixes [anthropics/claude-code#81482](https://github.com/anthropics/claude-code/issues/81482)).
- **Code in the chat:** the code blocks in Claude Code's chat get your editor's colors (fixes [anthropics/claude-code#64968](https://github.com/anthropics/claude-code/issues/64968)).

You need VS Code 1.142 or later, Node 22.18 or later and Claude Code. [Install](#install) the extension and the plugin, then start `claude` in a folder of the VS Code window.

## Claude uses VS Code's tools

Claude gets these tools as the `vscode-tools` MCP server. Ask for the result, such as "check
this file for type errors", and Claude picks the tool.

| Tool | What it does |
|------|--------------|
| `get_diagnostics` | Type errors and lint findings from the Problems panel, for the workspace or for given files. |
| `rename_symbol` | Renames a symbol across the workspace, with its imports and references, and saves the files. |
| `execute_command` | Runs any VS Code command, such as go to definition, find references, a formatter or a git command. |
| `list_commands` | Lists the commands `execute_command` may run. |
| `open_files` | Opens files in the editor, at a given line. |
| `list_workspaces` | The window's workspace folders. |
| `semantic_search`, `vscode_api_reference` | Copilot's codebase search and VS Code API reference. Needs GitHub Copilot, signed in. |
| `terminal_selection`, `terminal_last_command` | The text selected in the terminal, and the terminal's last command. Needs VS Code chat. |
| `open_browser_page`, `read_page`, `screenshot_page`, `click_element` and other browser tools | Open, read and screenshot pages in VS Code's integrated browser, click, hover, drag and type there, and run Playwright code. Needs `workbench.browser.enableChatTools` on. |
| `open_browser_page_as_user` | Opens a page in a browser tab that uses your saved logins. Needs the `argv.json` line from [Install](#install). |

Claude also knows the steps for sharp page screenshots, page videos and VS Code commands, such as
a diff or a comment box on a pull request line. Ask for the result.

To show Claude a page you have open in the integrated browser, press **Share with Agent** in
the page toolbar. Claude knows which pages you share, so "this page" needs no explanation.

For a site that needs your login, ask Claude to open the page with your logins. The tab opens in the
background. Sign in if the site asks, then press **Share with Agent**. VS Code keeps the login for
the next tab, also after a restart. A site that signs you out when a browser closes asks you again.

![A page in the integrated browser, shared with Claude](docs/screenshots/browser-shared-page.png)

## Claude sees what you have open

Claude can look at an image file (PNG, JPEG, GIF or WebP) you have in front in an editor group,
and knows which one, so "this screenshot" needs no path. The image also shows in Claude Code's
selection chip, as a text file does. Text you select in the Markdown Editor
shows in Claude Code's selection chip, and Claude gets it with your prompt, as it does for a text
editor.

![A Markdown Editor selection in Claude Code's selection chip](docs/screenshots/markdown-selection-chip.png)

Text you select in the Markdown preview reaches Claude the same way, with its lines in the Markdown
file. When the words you select hold formatting, such as a link, Claude gets the whole lines and the
text the preview shows.

Text you select in a [SemanticDiff](https://marketplace.visualstudio.com/items?itemName=semanticdiff.semanticdiff)
diff reaches Claude the same way, in SemanticDiff's own tab or in another extension's editor that
shows its diff. A selection on the left side gives Claude the lines and text of the original version.

A page you share in the integrated browser shows in the chip as an opened file, with its title as the
name, while it is in front. Text you select on it shows as a selection. Claude reads that text only
while [`vscodeBridge.autoApprove`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.autoApprove) is on.

If you don't see your selection, reload the window.

## Chat links open in the editor you chose

A file link in Claude Code's chat opens in the editor VS Code uses for that file type. That is
the Markdown Editor for `.md` when you set it in `workbench.editorAssociations`, or a PDF viewer
from an extension. Without the bridge, Claude Code opens every link in the text editor
([anthropics/claude-code#81482](https://github.com/anthropics/claude-code/issues/81482)).

![A chat link opened in the Markdown Editor](docs/screenshots/chat-link.png)

A link to a line or a heading opens the file at the top.

## Code blocks in the chat have your editor's colors

Claude Code shows the code blocks in its chat as plain text
([anthropics/claude-code#64968](https://github.com/anthropics/claude-code/issues/64968)). With the
bridge, a block that has a language tag, such as `typescript` or `diff`, gets the colors of your
color theme and the grammars of your extensions. It looks as it does in the editor.

![A TypeScript block and a diff block in Claude Code's chat, with colors](docs/screenshots/chat-syntax-highlighting.png)

The colors appear while an answer is still arriving, and they follow a change of your color
theme. To color a language, install an extension for it. After you change
[`vscodeBridge.claudeCode.syntaxHighlighting`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.claudeCode.syntaxHighlighting),
reload the window.

## The Claude Code CLI

You can also run `claude` in a terminal and connect it to VS Code with `/ide`. Claude then has
the tools and sees the images you have in front. The CLI shows your selection in the Markdown Editor, the
Markdown preview or a SemanticDiff diff, as it does for a text editor. Chat links do not apply, since they belong to the extension's chat
panel. `/ide` needs Claude Code's VS Code extension installed.

![A Markdown Editor selection shown in the Claude Code CLI](docs/screenshots/cli-selection.png)

## Settings

![The extension's settings in the Settings editor](docs/screenshots/settings.png)

| Setting | Default | Effect |
|---------|---------|--------|
| [`vscodeBridge.enabled`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.enabled) | `true` | Serves the window's tools. Set it to `false` in a workspace's settings to turn the bridge off there. |
| [`vscodeBridge.executeCommand.allow`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.executeCommand.allow) | `["*"]` | Command IDs `execute_command` may run. `*` matches any run of characters. Only your user settings set it, not a workspace's. |
| [`vscodeBridge.executeCommand.deny`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.executeCommand.deny) | `[]` | Command IDs it must never run. Deny wins over allow. Only your user settings set it, not a workspace's. |
| [`vscodeBridge.autoApprove`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.autoApprove) | `true` | Skips the browser confirmation dialog. |
| [`vscodeBridge.markdownEditor.selection`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.markdownEditor.selection) | `true` | Sends the selection in the Markdown Editor, in the Markdown preview, in SemanticDiff diffs and on shared browser pages, and the image in front, to Claude. After you turn it on, reload the window. |
| [`vscodeBridge.claudeCode.chatLinks`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.claudeCode.chatLinks) | `true` | Opens chat links in the editor you chose. A change takes effect without a reload. |
| [`vscodeBridge.claudeCode.syntaxHighlighting`](vscode://klaster1.vscode-bridge-for-claude-code/settings?id=vscodeBridge.claudeCode.syntaxHighlighting) | `true` | Colors the code blocks in Claude Code's chat with your color theme. After you change it, reload the window. |

To keep Claude from closing the window, for example:

```jsonc
"vscodeBridge.executeCommand.deny": ["workbench.action.quit", "workbench.action.closeWindow"]
```

## Install

The bridge has two parts: a VS Code extension, and a Claude Code plugin that connects Claude Code
to it. You need VS Code 1.142 or later, Node 22.18 or later, and Claude Code. The bridge is not on
the Marketplace.

### From a release

1. Download the `.vsix` file from the repo's Releases page.
2. Install it: run `code --install-extension <file>`, or use **Install from VSIX...** in the
   Extensions view.
3. Reload each open VS Code window with **Developer: Reload Window**.
4. Install the Claude Code plugin:

   ```sh
   claude plugin install vscode-bridge --marketplace Klaster1/vscode-bridge-for-claude-code
   ```

   In a Claude Code session, run `/plugin marketplace add Klaster1/vscode-bridge-for-claude-code`,
   then `/plugin install vscode-bridge@vscode-bridge`.
5. Run **Preferences: Configure Runtime Arguments**, add this line to `argv.json` and restart
   VS Code. It lets Claude use the browser without a confirmation dialog, and open
   pages with your saved logins.

   ```jsonc
   "enable-proposed-api": ["klaster1.vscode-bridge-for-claude-code"]
   ```

To update, install the new `.vsix` and reload the VS Code windows. Then update the plugin and
start a new Claude Code session:

```sh
claude plugin marketplace update vscode-bridge
claude plugin update vscode-bridge@vscode-bridge
```

### From a clone

You also need the `code` command on your PATH. With Claude Code, start `claude` in the clone and
ask it to install the bridge. Its `install-vscode-bridge-for-claude-code` skill runs the setup
script and makes the settings edits. It asks you before it changes each file.

Without the skill, run this in the clone:

```sh
npm run setup
```

The script builds the extension, installs it into VS Code and installs the Claude Code plugin from
the clone. It then prints the steps left to you. The plugin runs from the clone, so a change there
takes effect in the next Claude Code session.

To update, run `git pull` and `npm run setup`, then reload the VS Code windows.

### Check

Start `claude` in the window's first workspace folder or a folder below it. `/mcp` lists
`plugin:vscode-bridge:vscode-tools` as connected, and the **VS Code Bridge for Claude Code**
output channel logs each call. After a window reload, run `/mcp` and reconnect the server.

![vscode-tools connected in /mcp](docs/screenshots/mcp-connected.png)

### Uninstall

Uninstall the extension in the Extensions view. Then remove the plugin:

```sh
claude plugin uninstall vscode-bridge@vscode-bridge
claude plugin marketplace remove vscode-bridge
```
