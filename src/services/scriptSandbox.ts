import type { AuthConfig, KeyValuePair } from "@/types/request";

export interface ScriptRequestDraft {
  method: string;
  url: string;
  headers: KeyValuePair[];
  params: KeyValuePair[];
  body: string;
  auth: AuthConfig;
}

export interface ScriptResponseDraft {
  status: number;
  headers: Record<string, string>;
  body: string;
}

interface ScopedMaps {
  globals: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  local: Record<string, string>;
}

export interface ScriptExecutionInput {
  script: string;
  request: ScriptRequestDraft;
  scopes: ScopedMaps;
  response?: ScriptResponseDraft;
}

export interface ScriptTestResult {
  name: string;
  ok: boolean;
  error?: string;
}

export interface ScriptExecutionOutput {
  request: ScriptRequestDraft;
  scopes: ScopedMaps;
  logs: string[];
  tests: ScriptTestResult[];
  error?: string;
}

function stringifyLog(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getScopeApi(scope: Record<string, string>) {
  return {
    get(key: string) {
      return scope[key];
    },
    set(key: string, value: string) {
      scope[key] = value;
    },
  };
}

function cloneRequest(request: ScriptRequestDraft): ScriptRequestDraft {
  return {
    method: request.method,
    url: request.url,
    headers: structuredClone(request.headers),
    params: structuredClone(request.params),
    body: request.body,
    auth: structuredClone(request.auth),
  };
}

export function executeSandboxScript(input: ScriptExecutionInput): ScriptExecutionOutput {
  const logs: string[] = [];
  const tests: ScriptTestResult[] = [];

  const request = cloneRequest(input.request);
  const scopes: ScopedMaps = {
    globals: { ...input.scopes.globals },
    environment: { ...input.scopes.environment },
    collection: { ...input.scopes.collection },
    local: { ...input.scopes.local },
  };

  const customConsole = {
    log: (...args: unknown[]) => logs.push(args.map(stringifyLog).join(" ")),
    warn: (...args: unknown[]) => logs.push(`[warn] ${args.map(stringifyLog).join(" ")}`),
    error: (...args: unknown[]) => logs.push(`[error] ${args.map(stringifyLog).join(" ")}`),
  };

  const pm = {
    globals: getScopeApi(scopes.globals),
    environment: getScopeApi(scopes.environment),
    collectionVariables: getScopeApi(scopes.collection),
    variables: getScopeApi(scopes.local),
    request: {
      setMethod(method: string) {
        request.method = method;
      },
      setUrl(url: string) {
        request.url = url;
      },
      setBody(body: string) {
        request.body = body;
      },
      setHeader(key: string, value: string) {
        const existing = request.headers.find((h) => h.key === key);
        if (existing) {
          existing.value = value;
          existing.enabled = true;
        } else {
          request.headers.push({ id: crypto.randomUUID(), key, value, enabled: true });
        }
      },
      setParam(key: string, value: string) {
        const existing = request.params.find((p) => p.key === key);
        if (existing) {
          existing.value = value;
          existing.enabled = true;
        } else {
          request.params.push({ id: crypto.randomUUID(), key, value, enabled: true });
        }
      },
    },
    response: input.response
      ? {
          code: input.response.status,
          status: String(input.response.status),
          json() {
            return JSON.parse(input.response!.body);
          },
          text() {
            return input.response!.body;
          },
          to: {
            have: {
              status(expected: number) {
                if (input.response!.status !== expected) {
                  throw new Error(`Expected status ${expected}, got ${input.response!.status}`);
                }
              },
            },
          },
        }
      : undefined,
    test(name: string, assertion: () => void) {
      try {
        assertion();
        tests.push({ name, ok: true });
      } catch (error) {
        tests.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    },
  };

  try {
    const fn = new Function("pm", "console", input.script);
    fn(pm, customConsole);
    return { request, scopes, logs, tests };
  } catch (error) {
    return {
      request,
      scopes,
      logs,
      tests,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
