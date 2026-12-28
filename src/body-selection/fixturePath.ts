import { join, resolve } from "node:path";

// Catalog fixtures use the same slash-rooted asset paths as the Linux server.
// A drive-rooted path on Windows is equivalent only on the current drive.
export function fixturePath(folder: string, name: string): string {
  const file = join(folder, name);
  if (process.platform !== "win32") return file;
  const rooted = file.replace(/^[A-Za-z]:/, "").replaceAll("\\", "/");
  if (resolve(rooted) !== resolve(file)) throw new Error("Set TEMP to the test drive");
  return rooted;
}
