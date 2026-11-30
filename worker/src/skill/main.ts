import { main, Usage } from './cli';

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    if (err instanceof Usage) {
      console.error(`Error: ${err.message}\n\nRun with --help for usage.`);
      process.exit(2);
    }
    console.error(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
