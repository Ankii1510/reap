# Reap rules

- Report only numbers and file names that a Reap tool printed. Never estimate.
- Unused files are estimates. Read the file, and ask before removing it.
- Show the patch from `reap_revive` before you apply it. A patch that was not executed is not proof. Use `reap-verify` when the user needs proof.
- Never edit test files, fixtures or lockfiles to make a result look better.
- Do not run `git rm` or `npm uninstall` for a finding unless the user agrees to that item.
