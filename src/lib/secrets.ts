import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export function getLocalEnvPath() {
  return process.env.WRITING_ENV_FILE || resolve(/*turbopackIgnore: true*/ process.cwd(), ".env.local");
}

export async function saveApiKeyToLocalEnv(apiKeyRef: string, apiKey?: string) {
  if (!apiKey) return;
  const envPath = getLocalEnvPath();
  const existing = await readFile(envPath, "utf8").catch(() => "");
  const next = upsertEnvValue(existing, apiKeyRef, apiKey);

  await mkdir(dirname(envPath), { recursive: true });
  await writeFile(envPath, next, "utf8");
  process.env[apiKeyRef] = apiKey;
}

export type SecretPreview = {
  saved: boolean;
  keyRef: string;
  preview?: string;
};

export async function getSavedSecretPreview(apiKeyRef: string): Promise<SecretPreview> {
  const apiKey = process.env[apiKeyRef] ?? (await readEnvValue(apiKeyRef));
  return getSecretPreview(apiKeyRef, apiKey);
}

export function getSecretPreview(apiKeyRef: string, apiKey = process.env[apiKeyRef]): SecretPreview {
  return {
    saved: Boolean(apiKey),
    keyRef: apiKeyRef,
    ...(apiKey ? { preview: maskSecret(apiKey) } : {}),
  };
}

export function upsertEnvValue(content: string, key: string, value: string) {
  const line = `${key}=${formatEnvValue(value)}`;
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const index = lines.findIndex((item) => item.startsWith(`${key}=`));

  if (index >= 0) {
    lines[index] = line;
    return ensureTrailingNewline(lines.join("\n"));
  }

  const base = content.trimEnd();
  return `${base ? `${base}\n` : ""}${line}\n`;
}

function formatEnvValue(value: string) {
  if (/^[A-Za-z0-9._~+/=-]+$/.test(value)) return value;
  return JSON.stringify(value);
}

function ensureTrailingNewline(value: string) {
  return value.endsWith("\n") ? value : `${value}\n`;
}

async function readEnvValue(key: string) {
  const content = await readFile(getLocalEnvPath(), "utf8").catch(() => "");
  const line = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .find((item) => item.startsWith(`${key}=`));
  if (!line) return undefined;
  return parseEnvValue(line.slice(key.length + 1));
}

function parseEnvValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function maskSecret(value: string) {
  const suffix = value.slice(-4);
  const prefix = value.startsWith("sk-") ? "sk-" : "";
  return suffix ? `${prefix}...${suffix}` : `${prefix}...`;
}
