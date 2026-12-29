// Read a single map from a Convex export without connecting to a deployment.
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { keyIn } from '../src/addresses.js';
import { encodeLevel, unpackLevel } from '../src/format.js';

const [archive, address, output, version = 'draft'] = process.argv.slice(2);
if (!archive || !address || !output || !['draft', 'published'].includes(version)) {
  throw new Error('Usage: node scripts/recover-map.js backup.zip page-or-link output.moe [draft|published]');
}

async function findRow(table, matches) {
  const child = spawn('unzip', ['-p', resolve(archive), `${table}/documents.jsonl`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  let found;
  for await (const line of createInterface({ input: child.stdout })) {
    if (found || !line) continue;
    const row = JSON.parse(line);
    if (matches(row)) found = row;
  }
  if (await done !== 0) throw new Error(`Cannot read ${table} from this backup.`);
  if (!found) throw new Error(`No matching row in ${table}.`);
  return found;
}

const page = address.split(/[?#]/)[0].split('/').filter(Boolean).at(-1), key = keyIn(page);
const map = await findRow('maps', row => row.page === page || key && row.addressKey === key);
const body = version === 'published' ? (map.live ?? map.lastPublished)?.body : map.draft;
if (!body) throw new Error('This level was not published in the backup.');
const { data } = await findRow('bodies', row => row._id === body);
const level = unpackLevel(Buffer.from(data.$bytes, 'base64'));
await writeFile(output, await encodeLevel(level), { flag: 'wx', mode: 0o600 });
console.log(`Saved ${version} of “${level.name}” to ${output}.`);
