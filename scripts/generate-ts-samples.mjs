#!/usr/bin/env node
// Adds a TypeScript (fetch) x-codeSamples entry to every operation in the OpenAPI specs.
// Usage: node scripts/generate-ts-samples.mjs [spec.json ...]
// With no arguments it processes every .json file in specs/. Files are rewritten in place.
// No dependencies, Node 18+. Safe to re-run: it replaces its own entry and keeps others.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const specsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'specs');
const files = process.argv.length > 2
  ? process.argv.slice(2)
  : readdirSync(specsDir).filter((f) => f.endsWith('.json')).sort().map((f) => join(specsDir, f));

// Operations that need no token even though the spec has a global Bearer requirement:
// an explicit empty security list, the ERD Pro public prefixes, or a sign-in style path.
const PUBLIC_PREFIXES = ['/api/Accounts/', '/api/Schema/'];
const PUBLIC_WORDS = /(login|register|signup|sign-up|forgot|forget|reset-?password|refresh-?token|verify-?email|confirm-?email)/i;
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const LABEL = 'TypeScript (fetch)';

const typeName = (ref) => ref.split('/').pop().split('.').pop();
let spec, schemas, baseUrl;
const isIdent = (k) => /^[A-Za-z_$][\w$]*$/.test(k);

function tsType(schema, used) {
  if (!schema || Object.keys(schema).length === 0) return 'unknown';
  if (schema.$ref) {
    used.add(schema.$ref);
    return typeName(schema.$ref);
  }
  let t;
  if (schema.enum) t = schema.enum.map((v) => JSON.stringify(v)).join(' | ');
  else if (schema.type === 'integer' || schema.type === 'number') t = 'number';
  else if (schema.type === 'string') t = 'string';
  else if (schema.type === 'boolean') t = 'boolean';
  else if (schema.type === 'array') {
    const inner = tsType(schema.items, used);
    t = inner.includes(' ') ? `(${inner})[]` : `${inner}[]`;
  } else if (schema.type === 'object' || schema.properties) {
    const props = Object.entries(schema.properties ?? {}).map(
      ([k, v]) => `${isIdent(k) ? k : JSON.stringify(k)}?: ${tsType(v, used)};`,
    );
    t = props.length ? `{ ${props.join(' ')} }` : 'Record<string, unknown>';
  } else t = 'unknown';
  return schema.nullable ? `${t} | null` : t;
}

function interfaceFor(ref, used) {
  const schema = schemas[ref.split('/').pop()];
  const name = typeName(ref);
  const required = new Set(schema?.required ?? []);
  const lines = Object.entries(schema?.properties ?? {}).map(([k, v]) => {
    const doc = v.description ? `  /** ${v.description.replace(/\*\//g, '').replace(/\s+/g, ' ')} */\n` : '';
    const opt = required.has(k) ? '' : '?';
    return `${doc}  ${isIdent(k) ? k : JSON.stringify(k)}${opt}: ${tsType(v, used)};`;
  });
  return `interface ${name} {\n${lines.join('\n')}\n}`;
}

// Collect interfaces for every schema reachable from `roots`, dependencies first.
function collectInterfaces(rootsUsed) {
  const done = new Map();
  const queue = [...rootsUsed];
  while (queue.length) {
    const ref = queue.shift();
    if (done.has(ref)) continue;
    const used = new Set();
    done.set(ref, interfaceFor(ref, used));
    for (const r of used) if (!done.has(r)) queue.push(r);
  }
  return [...done.values()];
}

function functionName(method, path, operationId) {
  if (operationId) return operationId.charAt(0).toLowerCase() + operationId.slice(1);
  const parts = path.split('/').filter(Boolean).map((p) => p.replace(/[{}]/g, ''));
  return method + parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

function jsonContent(obj) {
  return obj?.content?.['application/json'] ?? obj?.content?.['text/json'] ?? Object.values(obj?.content ?? {})[0];
}

function firstExample(content) {
  if (!content) return undefined;
  if (content.example !== undefined) return content.example;
  const ex = Object.values(content.examples ?? {})[0];
  return ex?.value;
}

function buildSample(path, method, op) {
  const used = new Set();
  const fn = functionName(method, path, op.operationId);
  const isPublic =
    (Array.isArray(op.security) && op.security.length === 0) ||
    PUBLIC_PREFIXES.some((p) => path.startsWith(p)) ||
    PUBLIC_WORDS.test(path);
  const secured = !isPublic && ((op.security ?? spec.security ?? []).length > 0);

  const pathParams = (op.parameters ?? []).filter((p) => p.in === 'path');
  const queryParams = (op.parameters ?? []).filter((p) => p.in === 'query');
  const bodyContent = jsonContent(op.requestBody);
  const bodyType = bodyContent ? tsType(bodyContent.schema, used) : null;

  const okCode = Object.keys(op.responses ?? {}).find((c) => c.startsWith('2'));
  const okContent = okCode ? jsonContent(op.responses[okCode]) : undefined;
  const returnsBody = okCode && okCode !== '204' && okContent;
  const resType = returnsBody ? tsType(okContent.schema, used) : 'void';

  const args = [];
  for (const p of pathParams) args.push(`${p.name}: ${tsType(p.schema, used)}`);
  for (const p of queryParams) args.push(`${p.name}${p.required ? '' : '?'}: ${tsType(p.schema, used)}`);
  if (bodyType) args.push(`body: ${bodyType}`);
  if (secured) args.push('token: string');

  let urlPath = path.replace(/\{(\w+)\}/g, '${$1}');
  let url = '`${BASE_URL}' + urlPath + '`';
  let queryCode = '';
  if (queryParams.length) {
    queryCode =
      '  const query = new URLSearchParams();\n' +
      queryParams
        .map((p) => `  if (${p.name} !== undefined) query.set('${p.name}', String(${p.name}));`)
        .join('\n') +
      '\n';
    url = '`${BASE_URL}' + urlPath + '?${query}`';
  }

  const headers = [];
  if (bodyType) headers.push("'Content-Type': 'application/json'");
  if (secured) headers.push('Authorization: `Bearer ${token}`');
  const init = [`method: '${method.toUpperCase()}'`];
  if (headers.length) init.push(`headers: { ${headers.join(', ')} }`);
  if (bodyType) init.push('body: JSON.stringify(body)');

  const body = [
    `${queryCode}  const res = await fetch(${url}, {\n    ${init.join(',\n    ')},\n  });`,
    "  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);",
    ...(returnsBody ? [`  return (await res.json()) as ${resType};`] : []),
  ].join('\n');

  const refs = collectInterfaces(used);
  const callArgs = [];
  for (const p of pathParams) callArgs.push(p.schema?.type === 'integer' ? '1' : `'${p.name}'`);
  for (const p of queryParams) if (p.required) callArgs.push(`'${p.name}'`);
  const example = firstExample(bodyContent);
  if (bodyType) callArgs.push(example !== undefined ? JSON.stringify(example, null, 2).replace(/\n/g, '\n') : '{}');
  if (secured) callArgs.push("'<your-jwt>'");

  const source = [
    `// ${method.toUpperCase()} ${path}`,
    ...(refs.length ? [refs.join('\n\n'), ''] : []),
    `const BASE_URL = '${baseUrl}';`,
    '',
    `async function ${fn}(${args.join(', ')}): Promise<${resType}> {`,
    body,
    '}',
    '',
    returnsBody
      ? `// Usage\nconst result = await ${fn}(${callArgs.join(', ')});\nconsole.log(result);`
      : `// Usage\nawait ${fn}(${callArgs.join(', ')});`,
  ].join('\n');

  return { lang: 'typescript', label: LABEL, source };
}

for (const file of files) {
  spec = JSON.parse(readFileSync(file, 'utf8'));
  schemas = spec.components?.schemas ?? {};
  baseUrl = (spec.servers?.[0]?.url ?? 'https://YOUR-API-HOST').replace(/\/$/, '');
  let count = 0;
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!op) continue;
      const sample = buildSample(path, method, op);
      const others = (op['x-codeSamples'] ?? []).filter((s) => s.label !== LABEL);
      op['x-codeSamples'] = [...others, sample];
      count++;
    }
  }
  writeFileSync(file, JSON.stringify(spec, null, 2) + '\n');
  console.log(`Added TypeScript samples to ${count} operations in ${file}`);
}
