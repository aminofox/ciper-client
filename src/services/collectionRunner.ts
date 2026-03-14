import axios from "axios";
import { v4 as uuid } from "uuid";
import { interpolate, type Environment, type GlobalVariables } from "@/types/environment";
import type { Collection, CollectionItem, HttpResponse, KeyValuePair, RequestNode } from "@/types/request";
import { executeSandboxScript } from "@/services/scriptSandbox";

interface RunCollectionInput {
  collection: Collection;
  env: Environment | null;
  globals: GlobalVariables;
  updateHistory: (requestId: string, response: HttpResponse) => void;
}

export interface RunCollectionSummary {
  total: number;
  succeeded: number;
  failed: number;
  testsPassed: number;
  testsFailed: number;
  logs: string[];
}

function toMap(pairs: KeyValuePair[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const pair of pairs) {
    if (pair.enabled && pair.key) map[pair.key] = pair.value;
  }
  return map;
}

function flattenRequests(items: CollectionItem[], out: RequestNode[] = []): RequestNode[] {
  for (const item of items) {
    if (item.type === "request") out.push(item);
    if (item.type === "folder") flattenRequests(item.items, out);
  }
  return out;
}

export async function runCollection(input: RunCollectionInput): Promise<RunCollectionSummary> {
  const requests = flattenRequests(input.collection.items)
    .filter((request) => request.protocol === "http" || request.protocol === "graphql");

  let succeeded = 0;
  let failed = 0;
  let testsPassed = 0;
  let testsFailed = 0;
  const logs: string[] = [];

  for (const request of requests) {
    const localMap = toMap(request.variables);
    const collectionMap = toMap(input.collection.variables);
    const envMap = toMap(input.env?.variables ?? []);
    const globalMap = toMap(input.globals.variables);

    let url = "";
    let method = "GET";
    let headers: Record<string, string> = {};
    let data: unknown = undefined;

    if (request.protocol === "http" && request.http) {
      url = request.http.url;
      method = request.http.method;

      const preResult = executeSandboxScript({
        script: [input.collection.preRequestScript ?? "", request.http.preRequestScript]
          .filter(Boolean)
          .join("\n"),
        request: {
          method,
          url,
          headers: request.http.headers,
          params: request.http.params,
          body: request.http.body.raw ?? "",
          auth: request.http.auth,
        },
        scopes: {
          globals: globalMap,
          environment: envMap,
          collection: collectionMap,
          local: localMap,
        },
      });
      logs.push(...preResult.logs.map((line) => `[${request.name}] ${line}`));

      url = preResult.request.url;
      method = preResult.request.method;

      const params: Record<string, string> = {};
      for (const p of preResult.request.params.filter((p) => p.enabled && p.key)) {
        params[interpolate(p.key, input.env, input.globals, input.collection.variables, request.variables)] =
          interpolate(p.value, input.env, input.globals, input.collection.variables, request.variables);
      }

      headers = {};
      for (const h of preResult.request.headers.filter((h) => h.enabled && h.key)) {
        headers[interpolate(h.key, input.env, input.globals, input.collection.variables, request.variables)] =
          interpolate(h.value, input.env, input.globals, input.collection.variables, request.variables);
      }

      if (request.http.body.type === "json" || request.http.body.type === "raw") {
        data = interpolate(
          preResult.request.body,
          input.env,
          input.globals,
          input.collection.variables,
          request.variables,
        );
      }

      try {
        const res = await axios({
          method,
          url: interpolate(url, input.env, input.globals, input.collection.variables, request.variables),
          params,
          headers,
          data,
          validateStatus: () => true,
          responseType: "text",
          transformResponse: [(d) => d],
        });

        const responseBody = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
        const response: HttpResponse = {
          id: uuid(),
          status: res.status,
          statusText: res.statusText,
          headers: Object.fromEntries(
            Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]),
          ),
          body: responseBody,
          size: new Blob([responseBody]).size,
          duration: 0,
          timestamp: Date.now(),
        };
        input.updateHistory(request.id, response);

        const testResult = executeSandboxScript({
          script: [input.collection.testScript ?? "", request.http.testScript].filter(Boolean).join("\n"),
          request: preResult.request,
          scopes: preResult.scopes,
          response: {
            status: response.status,
            headers: response.headers,
            body: response.body,
          },
        });

        logs.push(...testResult.logs.map((line) => `[${request.name}] ${line}`));
        testsPassed += testResult.tests.filter((test) => test.ok).length;
        testsFailed += testResult.tests.filter((test) => !test.ok).length;
        if (testResult.error) {
          testsFailed += 1;
          logs.push(`[${request.name}] script error: ${testResult.error}`);
        }

        if (response.status >= 200 && response.status < 400) succeeded += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    if (request.protocol === "graphql" && request.graphql) {
      try {
        const response = await axios.post(
          interpolate(
            request.graphql.url,
            input.env,
            input.globals,
            input.collection.variables,
            request.variables,
          ),
          {
            query: request.graphql.query,
            variables: JSON.parse(request.graphql.variables || "{}"),
          },
          {
            headers: { "Content-Type": "application/json" },
            validateStatus: () => true,
            responseType: "text",
            transformResponse: [(d) => d],
          },
        );
        const responseBody = typeof response.data === "string" ? response.data : JSON.stringify(response.data);
        input.updateHistory(request.id, {
          id: uuid(),
          status: response.status,
          statusText: response.statusText,
          headers: {},
          body: responseBody,
          size: new Blob([responseBody]).size,
          duration: 0,
          timestamp: Date.now(),
        });

        if (response.status >= 200 && response.status < 400) succeeded += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
  }

  return {
    total: requests.length,
    succeeded,
    failed,
    testsPassed,
    testsFailed,
    logs,
  };
}
