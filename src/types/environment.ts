export interface EnvironmentVariable {
  id: string;
  key: string;
  value: string;
  secret: boolean;
  enabled: boolean;
  description?: string;
}

export interface Environment {
  id: string;
  name: string;
  variables: EnvironmentVariable[];
  createdAt: number;
  updatedAt: number;
}

export interface GlobalVariables {
  variables: EnvironmentVariable[];
  updatedAt: number;
}

interface ScopedVariable {
  key: string;
  value: string;
  enabled: boolean;
}

/** Resolve a template string like "{{baseUrl}}/users" with scoped vars.
 * Precedence: globals -> environment -> collection -> local.
 */
export function interpolate(
  template: string,
  env: Environment | null,
  globals: GlobalVariables,
  collectionVariables: ScopedVariable[] = [],
  localVariables: ScopedVariable[] = [],
): string {
  const vars: Record<string, string> = {};
  // globals first (lowest precedence)
  for (const v of globals.variables) {
    if (v.enabled) vars[v.key] = v.value;
  }
  // active environment overrides globals
  if (env) {
    for (const v of env.variables) {
      if (v.enabled) vars[v.key] = v.value;
    }
  }
  // collection overrides environment
  for (const v of collectionVariables) {
    if (v.enabled) vars[v.key] = v.value;
  }
  // request-local overrides collection
  for (const v of localVariables) {
    if (v.enabled) vars[v.key] = v.value;
  }
  return template.replace(/\{\{([^}]+)\}\}/g, (_, key: string) => {
    return vars[key.trim()] ?? `{{${key}}}`;
  });
}
