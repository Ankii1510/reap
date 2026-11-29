import { KiroCliContainerEngine, KiroCliHostEngine } from './engine/kiroCli';
import { OpenAiCompatEngine } from './engine/openaiCompat';
import { NoModelEngine, type ModelEngine } from './engine/types';
import { runPipeline } from './pipeline/pipeline';
import { sampleAutopsy } from './pipeline/sample';
import { DockerRunner } from './sandbox/docker';
import { createApp } from './server/app';
import { loadConfig } from './server/config';
import { RateLimiter } from './server/rateLimit';
import { makeRedactor } from './server/redact';
import { RitualStore } from './server/store';

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  console.error(`Configuration error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

const runner = new DockerRunner();
const engine: ModelEngine = config.noModel
  ? new NoModelEngine()
  : config.llm
  ? new OpenAiCompatEngine(config.llm)
  : config.kiroApiKey
    ? new KiroCliContainerEngine(runner, config.kiroApiKey)
    : new KiroCliHostEngine();

const store = new RitualStore({
  ttlMs: 60 * 60_000,
  maxEvents: 2000,
  redact: makeRedactor([config.secret, config.kiroApiKey ?? '', config.llm?.apiKey ?? '', config.githubToken ?? '']),
});
setInterval(() => store.sweep(), 5 * 60_000).unref();

const app = createApp({
  secret: config.secret,
  store,
  limiter: new RateLimiter(config.ratePerHour, 60 * 60_000),
  sampleLimiter: new RateLimiter(30, 60 * 60_000),
  maxConcurrent: config.maxConcurrent,
  start: (ritual, emit) =>
    runPipeline({
      runner,
      engine,
      url: ritual.url,
      emit,
      githubToken: config.githubToken,
      ...(ritual.sample ? { autopsy: sampleAutopsy(runner, emit) } : {}),
    }),
  log: (m) => console.error(m),
});

app.listen(config.port, config.host, () => {
  console.log(`Necromancer worker listening on ${config.host}:${config.port} (engine: ${engine.name})`);
});

const stop = (): void => {
  app.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
