import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, vi } from "vitest";
// @ts-expect-error Standalone packaging scripts are excluded by allowJs: false.
import { sharpPackages, smokeSharp, validateSharp, withRuntimeDependencies } from "../scripts/tauri-sharp.mjs";

vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});
vi.mock("node:os", async (original) => {
  const actual = await original<typeof import("node:os")>();
  return { ...actual, default: { ...actual, tmpdir: () => process.cwd() } };
});

const packages = JSON.parse(fs.readFileSync("package-lock.json", "utf8")).packages;
const intel = { platform: "darwin", arch: "x64" };

test.each([
  ["win32", "x64", ["sharp", "@img/sharp-win32-x64"]],
  ["darwin", "arm64", ["sharp", "@img/sharp-darwin-arm64", "@img/sharp-libvips-darwin-arm64"]],
  ["darwin", "x64", ["sharp", "@img/sharp-darwin-x64", "@img/sharp-libvips-darwin-x64"]],
] as const)("Sharp platform dependencies for %s-%s", (platform, arch, expected) => {
  expect(sharpPackages({ platform, arch })).toEqual(expected);
  for (const name of expected) expect(packages[`node_modules/${name}`].version).toBeTruthy();
});

test("Intel cross-install uses a disposable locked tree and cleans up on copy failure", () => {
  vi.mocked(spawnSync).mockReturnValueOnce({ status: 0 } as ReturnType<typeof spawnSync>);
  let stage = "";
  expect(() => withRuntimeDependencies(process.cwd(), intel, (dir: string) => {
    stage = dir;
    expect(dir).not.toBe(process.cwd());
    expect(fs.readdirSync(dir).sort()).toEqual(["package-lock.json", "package.json"]);
    expect(spawnSync).toHaveBeenLastCalledWith("npm", expect.arrayContaining([
      "ci", "--ignore-scripts", "--omit=dev", "--include=optional", "--os=darwin", "--cpu=x64",
    ]), expect.objectContaining({ cwd: dir }));
    throw new Error("copy failed");
  }, { platform: "darwin", arch: "arm64" })).toThrow("copy failed");
  expect(fs.existsSync(stage)).toBe(false);
});

test.runIf(["win32", "darwin"].includes(process.platform))("copied sidecar converts images and rejects parent dependencies", () => {
  const root = fs.mkdtempSync(path.resolve(".sharp-test-"));
  const sidecar = path.join(root, path.basename(process.execPath));
  const modules = path.join(root, "node_modules");
  try {
    fs.copyFileSync(process.execPath, sidecar);
    for (const name of [...sharpPackages(process), ...Object.keys(packages["node_modules/sharp"].dependencies)]) {
      fs.cpSync(path.resolve("node_modules", name), path.join(modules, name), { recursive: true });
    }
    validateSharp(root, process, packages);
    smokeSharp(root, sidecar, process);
    fs.rmSync(path.join(modules, "@img", "colour"), { recursive: true });
    expect(() => smokeSharp(root, sidecar, process)).toThrow(/Dependency outside runtime.*colour/);
    fs.rmSync(path.join(modules, "@img", `sharp-${process.platform}-${process.arch}`), { recursive: true });
    expect(() => validateSharp(root, process, packages)).toThrow(/ENOENT/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
  }
}, 30000);
