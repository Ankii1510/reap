/** Quotes a value for a POSIX shell so that it is read back as exactly one word with the same text. */
export function shellQuote(value: string): string {
  if (value !== '' && /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) && !value.startsWith('-')) return value;
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export interface Command {
  command: string;
  note: string;
  altCommand?: string;
  altNote?: string;
}

export function removeFileCommand(path: string): Command {
  return { command: `git rm -- ${shellQuote(path)}`, note: 'Removes the file from the working tree and the index. Review the file and run your tests first.' };
}

export function vulnerableDependencyCommand(name: string): Command {
  return {
    command: `npm uninstall ${shellQuote(name)}`,
    note: 'Removes the package. Use this if nothing needs it any more.',
    altCommand: `npm install ${shellQuote(`${name}@latest`)}`,
    altNote: 'Or update it to the latest release, which may carry a fix.',
  };
}

export function oversizedFileCommand(path: string): Command {
  return { command: `wc -l ${shellQuote(path)}`, note: 'Prints the current line count. Splitting a large file by responsibility is a manual job.' };
}

export function commentCommand(path: string, line: number): Command {
  return { command: `git blame -L ${line},${line} -- ${shellQuote(path)}`, note: 'Shows who wrote the comment and when, so you can ask them or decide to delete it.' };
}
