/** Writes bindings/mcp/tools.json, the tools as made from the message model. The check fails if it is out of date. */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tools } from '../src/tools.ts';

export const file = 'bindings/mcp/tools.json';
export const written = `${JSON.stringify({ tools }, null, 2)}\n`;
if (import.meta.main) writeFileSync(join(resolve(import.meta.dir, '..'), file), written);
