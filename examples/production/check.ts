/** Opens the Production landing here, over HTTPS, and holds it to everything it promises, restarts included. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { examine } from 'visit-conformance/examine';
import { openLocally } from './local.ts';

if (!process.env.TLS_CERT_FILE) {
  // a certificate for this machine alone, which only the copy of this program started here trusts
  const folder = await mkdtemp(join(tmpdir(), 'visit-cert-')); const [TLS_CERT_FILE, TLS_KEY_FILE] = [join(folder, 'cert.pem'), join(folder, 'key.pem')];
  try {
    const made = Bun.spawnSync(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', TLS_KEY_FILE, '-out', TLS_CERT_FILE]);
    if (!made.success) throw new Error(made.stderr.toString());
    process.exitCode = await Bun.spawn([process.execPath, import.meta.path], { env: { ...process.env, TLS_CERT_FILE, TLS_KEY_FILE, NODE_EXTRA_CA_CERTS: TLS_CERT_FILE }, stdout: 'inherit', stderr: 'inherit' }).exited;
  } finally { await rm(folder, { recursive: true }); }
} else {
  const { TLS_CERT_FILE, TLS_KEY_FILE } = process.env as Record<string, string>;
  // a landing each, so that one world's restart isn't another's
  const failed = await Promise.all(['landing', 'landing-at-night'].map(async (w) => {
    const here = await openLocally({ env: { STREAM_SILENCE_SECONDS: '2', TLS_CERT_FILE: TLS_CERT_FILE!, TLS_KEY_FILE: TLS_KEY_FILE! } });
    try {
      const { world, level, reach, results, review } = await examine(here.url, w, { client: here.client, restart: here.restart }); const by = (o: string) => results.filter((r) => r.outcome === o);
      console.log([`${world.name}, ${level}: ${by('passed').length} passed, ${by('failed').length} failed, ${by('not_checked').length} not checked, ${review.length} for a person. It got: ${reach}.`, ...results.filter((r) => r.outcome !== 'passed').map((r) => `  ${r.outcome === 'failed' ? '✗' : '–'} ${r.rule.id}: ${r.note}`)].join('\n'));
      return by('failed').length;
    } finally { await here.stop(); }
  }));
  process.exitCode = failed.some(Boolean) ? 1 : 0;
}
