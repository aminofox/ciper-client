import type { StoredProfileSnapshot } from "@/types/auth";
import type { Collection } from "@/types/request";
import type { Environment, GlobalVariables } from "@/types/environment";

interface DriveFile {
  id: string;
  name: string;
}

// ── Low-level Drive helpers ──────────────────────────────────────────────────

/** List all files inside the appDataFolder. */
async function listAppDataFiles(accessToken: string): Promise<DriveFile[]> {
  const response = await fetch(
    "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,name)&pageSize=1000",
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || "Failed to list Drive appDataFolder.");
  }
  return (data.files as DriveFile[]) ?? [];
}

/** Download raw text content of a Drive file. */
async function downloadDriveFile(accessToken: string, fileId: string): Promise<string> {
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to download Drive file ${fileId}: ${text}`);
  }
  return response.text();
}

/** Create a new file or update an existing file's content in appDataFolder. */
async function upsertDriveFile(
  accessToken: string,
  filename: string,
  content: string,
  existingFileId?: string,
): Promise<void> {
  const boundary = `pclient-${Date.now().toString(36)}`;
  const metadataJson = existingFileId
    ? JSON.stringify({ name: filename, mimeType: "application/json" })
    : JSON.stringify({ name: filename, parents: ["appDataFolder"], mimeType: "application/json" });

  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    metadataJson,
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    content,
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";

  const response = await fetch(url, {
    method: existingFileId ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Drive upsert "${filename}" failed: ${text}`);
  }
}

// ── Profile sync (unchanged) ─────────────────────────────────────────────────

export async function loadProfileFromDrive(accessToken: string): Promise<StoredProfileSnapshot | null> {
  const allFiles = await listAppDataFiles(accessToken);
  const file = allFiles.find((f) => f.name === "profile.json");
  if (!file) return null;

  const text = await downloadDriveFile(accessToken, file.id);
  return JSON.parse(text) as StoredProfileSnapshot;
}

export async function syncProfileToDrive(accessToken: string, profile: StoredProfileSnapshot): Promise<void> {
  const allFiles = await listAppDataFiles(accessToken);
  const existing = allFiles.find((f) => f.name === "profile.json");
  await upsertDriveFile(accessToken, "profile.json", JSON.stringify(profile), existing?.id);
}

// ── Collections sync ─────────────────────────────────────────────────────────

/** Push all local collections to Drive (one file each: coll_{id}.json). */
export async function syncCollectionsToDrive(
  accessToken: string,
  collections: Collection[],
): Promise<void> {
  const allFiles = await listAppDataFiles(accessToken);
  for (const col of collections) {
    const filename = `coll_${col.id}.json`;
    const existingFile = allFiles.find((f) => f.name === filename);
    await upsertDriveFile(accessToken, filename, JSON.stringify(col), existingFile?.id);
  }
}

/** Pull all collection files from Drive. Returns an array of parsed Collections. */
export async function pullCollectionsFromDrive(accessToken: string): Promise<Collection[]> {
  const allFiles = await listAppDataFiles(accessToken);
  const collFiles = allFiles.filter((f) => f.name.startsWith("coll_") && f.name.endsWith(".json"));

  const results: Collection[] = [];
  await Promise.all(
    collFiles.map(async (file) => {
      try {
        const text = await downloadDriveFile(accessToken, file.id);
        results.push(JSON.parse(text) as Collection);
      } catch {
        // Skip malformed files
      }
    }),
  );
  return results;
}

// ── Environments sync ────────────────────────────────────────────────────────

/** Strip secret variable values before uploading to Drive. */
function sanitizeEnvironment(env: Environment): Environment {
  return {
    ...env,
    variables: env.variables.map((v) => (v.secret ? { ...v, value: "" } : v)),
  };
}

function sanitizeGlobals(globals: GlobalVariables): GlobalVariables {
  return {
    ...globals,
    variables: globals.variables.map((v) => (v.secret ? { ...v, value: "" } : v)),
  };
}

/** Push all local environments + globals to Drive (secrets stripped to ""). */
export async function syncEnvironmentsToDrive(
  accessToken: string,
  environments: Environment[],
  globals: GlobalVariables,
): Promise<void> {
  const allFiles = await listAppDataFiles(accessToken);
  for (const env of environments) {
    const filename = `env_${env.id}.json`;
    const existingFile = allFiles.find((f) => f.name === filename);
    await upsertDriveFile(accessToken, filename, JSON.stringify(sanitizeEnvironment(env)), existingFile?.id);
  }
  const globalsFile = allFiles.find((f) => f.name === "globals.json");
  await upsertDriveFile(accessToken, "globals.json", JSON.stringify(sanitizeGlobals(globals)), globalsFile?.id);
}

export interface PulledEnvironments {
  environments: Environment[];
  globals: GlobalVariables | null;
}

/** Pull all environment files + globals from Drive (secret values are empty – caller fills them from keychain). */
export async function pullEnvironmentsFromDrive(accessToken: string): Promise<PulledEnvironments> {
  const allFiles = await listAppDataFiles(accessToken);
  const envFiles = allFiles.filter((f) => f.name.startsWith("env_") && f.name.endsWith(".json"));

  const environments: Environment[] = [];
  await Promise.all(
    envFiles.map(async (file) => {
      try {
        const text = await downloadDriveFile(accessToken, file.id);
        environments.push(JSON.parse(text) as Environment);
      } catch {
        // Skip malformed files
      }
    }),
  );

  let globals: GlobalVariables | null = null;
  const globalsFile = allFiles.find((f) => f.name === "globals.json");
  if (globalsFile) {
    try {
      const text = await downloadDriveFile(accessToken, globalsFile.id);
      globals = JSON.parse(text) as GlobalVariables;
    } catch {
      // Ignore
    }
  }

  return { environments, globals };
}
