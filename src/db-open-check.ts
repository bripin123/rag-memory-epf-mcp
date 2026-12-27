import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';

type Failure = 'invalid_config' | 'refused' | 'timeout' | 'overflow' | 'check_failed' | 'aborted';
export class DbOpenCheckError extends Error {
  constructor(readonly code: Failure, reason = '') {
    const detail = reason.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
    super('db_open_check ' + code + (detail ? ': ' + detail : ''));
    // No untrusted second line or unbounded tool reply.
    this.message = Buffer.from(this.message).subarray(0, 1024).toString().replace(/\uFFFD$/, '');
  }
}

export async function checkDbOpen(path: string, raw: string | undefined, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DbOpenCheckError('aborted');
  if (raw === undefined) return;
  let argv: unknown;
  if (Buffer.byteLength(raw) <= 16384) {
    try { argv = JSON.parse(raw); } catch { /* rejected below */ }
  }
  if (!Array.isArray(argv) || !argv.length ||
      argv.some(s => typeof s !== 'string' || !s.length || s.includes('\0')) ||
      !isAbsolute(argv[0]) || /\.(cmd|bat)$/i.test(argv[0])) throw new DbOpenCheckError('invalid_config');

  const [command, ...args] = argv;
  const env: NodeJS.ProcessEnv = { ...process.env, DB_FILE_PATH: path };
  delete env.RAG_MEMORY_DB_OPEN_CHECK;
  return new Promise<void>((resolve, reject) => {
    const launch = () => spawn(command, [...args, path], {
      env, windowsHide: true, shell: false, stdio: ['ignore','pipe','pipe'],
    });
    let child: ReturnType<typeof launch>;
    try { child = launch(); }
    catch { reject(new DbOpenCheckError('check_failed', 'unable to start database check')); return; }
    let done = false;
    let stderr = Buffer.alloc(0);
    let out = 0;
    const timer = setTimeout(() => finish('timeout'), 20000);
    const abort = () => finish('aborted');
    function finish(code?: Failure) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (code) {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        child.stdout.destroy();
        child.stderr.destroy();
        reject(new DbOpenCheckError(code, stderr.toString()));
      } else {
        if (stderr.length) console.error('db_open_check warning: %s', stderr.toString().replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0, 230));
        resolve();
      }
    }
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', () => finish('check_failed'));
    child.stdout.on('data', (b: Buffer) => { if ((out += b.length) > 4096) finish('overflow'); });
    child.stderr.on('data', (b: Buffer) => {
      if (stderr.length + b.length > 4096) return finish('overflow');
      stderr = Buffer.concat([stderr, b]);
    });
    child.once('close', code => finish(out ? 'check_failed' : code === 0 ? undefined : code === 1 ? 'refused' : 'check_failed'));
  });
}
