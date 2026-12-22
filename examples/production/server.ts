/**
 * The Ferry Landing at the Production level: kept in a file, with an issuer for whoever runs it. Everything comes
 * from the environment. For HTTPS, set
 * TLS_CERT_FILE and TLS_KEY_FILE, or put something that does it in front, and its address in PUBLIC_URL.
 */
import { Host } from '../../src/host.ts';
import { serve } from '../../src/http.ts';
import { trust } from '../../src/oauth.ts';
import { SqliteStore } from '../../src/store.ts';
import { ferryLanding, nightLanding } from '../text-world/game.ts';

const need = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} isn't set`); })();
const day = ferryLanding().world; const kept = { ruleCard: { ...day.ruleCard, retention: 'record' } }; const store = new SqliteStore(need('DATA_FILE'));
const host = new Host([ferryLanding({ world: kept }), nightLanding({ world: kept })], {
  store, secrets: need('HOST_SECRETS').split(','), log: console.error, retention: { visitSeconds: 86_400, auditSeconds: 30 * 86_400, backupSeconds: 0 },
  about: { level: 'production', operator: process.env.OPERATOR ?? 'The visit examples', securityContactUrl: process.env.SECURITY_CONTACT_URL ?? 'mailto:security@host.example', timeouts: { callSeconds: 10, streamSilenceSeconds: Number(process.env.STREAM_SILENCE_SECONDS ?? 20) } },
  ...(process.env.TRACE_LOG ? { onSpan: (s) => console.log(JSON.stringify(s)) } : {}),
});
const { TLS_CERT_FILE, TLS_KEY_FILE } = process.env; const tls = TLS_CERT_FILE && TLS_KEY_FILE ? { cert: await Bun.file(TLS_CERT_FILE).text(), key: await Bun.file(TLS_KEY_FILE).text() } : undefined;
const s = serve(host, { tls, port: Number(process.env.PORT ?? 4100), hostname: process.env.HOST, publicUrl: process.env.PUBLIC_URL, clientAddressHeader: process.env.CLIENT_ADDRESS_HEADER, oauth: trust({ issuer: need('ISSUER'), jwksUrl: need('JWKS_URL') }) });
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await s.stop(); store.close(); process.exit(0); });
console.log(`The Ferry Landing is open at ${s.url}`);
