# Tool usage

- Prefer TokenSave for codebase exploration, symbol lookup, dependency analysis, and repository context when an index is available. Fall back to targeted terminal searches and reads when they are simpler or the index is unavailable.
- Use Context7 for external library documentation and current API details.
- Prefer Playwright for browser automation, frontend testing, and UI verification. Use Computer Use for native desktop interactions that browser automation cannot handle.
- Prefer the GitHub CLI (`gh`) for GitHub operations and CI debugging.
- Use RTK to keep shell output concise. Use Headroom to compress large tool results and logs when useful. Retrieve only what the task needs and reuse results already in context.

<!-- headroom:rtk-instructions -->

## Shell commands with RTK

Prefix shell commands with `rtk`, including each command in a chain or pipeline. Examples include `rtk git status`, `rtk gh run list`, `rtk npm run build`, and `rtk pytest tests/`.

Use `rtk proxy <command>` when you need unfiltered output while tracking usage. Run a raw command when diagnosing RTK itself or when its wrapper prevents you from seeing the output needed for debugging.

<!-- /headroom:rtk-instructions -->
