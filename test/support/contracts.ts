import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import addFormats from 'ajv-formats';
import Ajv2020 from 'ajv/dist/2020';

const directory = join(import.meta.dir, '..', '..', 'contracts');
const files = (await readdir(directory)).filter((file) =>
  file.endsWith('.schema.json'),
);
const schemas = await Promise.all(
  files.map((file) => Bun.file(join(directory, file)).json()),
);
const ajv = new Ajv2020({ schemas, allErrors: true, strict: false });
addFormats(ajv);

export function contractErrors(schemaFile: string, message: unknown) {
  const validate = ajv.getSchema(schemaFile);
  if (!validate) throw new Error(`Unknown contract: ${schemaFile}`);
  validate(message);
  return validate.errors ?? [];
}
