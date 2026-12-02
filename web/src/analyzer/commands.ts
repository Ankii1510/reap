import type { Ecosystem } from './deps';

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

export function vulnerableDependencyCommand(name: string, ecosystem: Ecosystem = 'npm'): Command {
  const n = shellQuote(name);
  const remove = 'Removes the package. Use this if nothing needs it any more.';
  const update = 'Or update it to the latest release, which may carry a fix.';
  switch (ecosystem) {
    case 'PyPI':
      return { command: `pip uninstall ${n}`, note: remove, altCommand: `pip install --upgrade ${n}`, altNote: update };
    case 'crates.io':
      return { command: `cargo remove ${n}`, note: remove, altCommand: `cargo update -p ${n}`, altNote: update };
    case 'Go':
      return { command: `go get ${shellQuote(`${name}@none`)}`, note: 'Removes the requirement from go.mod. Use this if nothing needs it any more.', altCommand: `go get -u ${n}`, altNote: update };
    case 'RubyGems':
      return { command: `bundle remove ${n}`, note: remove, altCommand: `bundle update ${n}`, altNote: update };
    case 'Packagist':
      return { command: `composer remove ${n}`, note: remove, altCommand: `composer update ${n}`, altNote: update };
    case 'Maven': {
      const [group, artifact] = name.split(':');
      return {
        command: `mvn dependency:tree ${shellQuote(`-Dincludes=${name}`)}`,
        note: `Shows what brings ${group}:${artifact} in. Then raise its version in pom.xml, or remove it.`,
        altCommand: `mvn versions:use-latest-versions ${shellQuote(`-Dincludes=${name}`)}`,
        altNote: 'Or let the versions plugin raise it to the latest release.',
      };
    }
    default:
      return { command: `npm uninstall ${n}`, note: remove, altCommand: `npm install ${shellQuote(`${name}@latest`)}`, altNote: update };
  }
}

export function oversizedFileCommand(path: string): Command {
  return { command: `wc -l ${shellQuote(path)}`, note: 'Prints the current line count. Splitting a large file by responsibility is a manual job.' };
}

export function commentCommand(path: string, line: number): Command {
  return { command: `git blame -L ${line},${line} -- ${shellQuote(path)}`, note: 'Shows who wrote the comment and when, so you can ask them or decide to delete it.' };
}
