import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function sharpPackages({ platform, arch }) {
  const target = `${platform}-${arch}`;
  const names = ["sharp", `@img/sharp-${target}`];
  if (platform === "darwin") names.push(`@img/sharp-libvips-${target}`);
  return names;
}

export function validateSharp(root, target, packages) {
  for (const name of sharpPackages(target)) {
    const key = `node_modules/${name}`;
    const locked = packages[key];
    if (!locked?.version) throw new Error(`Missing ${key} in package-lock.json`);
    const manifest = path.join(root, key, "package.json");
    const installed = JSON.parse(fs.readFileSync(manifest, "utf8"));
    if (installed.name !== name || installed.version !== locked.version ||
        (name !== "sharp" && (!installed.os?.includes(target.platform) || !installed.cpu?.includes(target.arch)))) {
      throw new Error(`Expected ${name}@${locked.version} for ${target.platform}-${target.arch} in ${manifest}`);
    }
  }
}

// npm ci 只在临时目录中执行，保留宿主的构建工具和原生模块。
export function withRuntimeDependencies(project, target, copy, host = process) {
  if (target.platform !== "darwin" || (host.platform === target.platform && host.arch === target.arch)) {
    return copy(project);
  }
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "tauri-runtime-"));
  try {
    for (const file of ["package.json", "package-lock.json"]) {
      fs.copyFileSync(path.join(project, file), path.join(stage, file));
    }
    const result = spawnSync("npm", ["ci", "--ignore-scripts", "--omit=dev", "--include=optional",
      `--os=${target.platform}`, `--cpu=${target.arch}`, "--no-audit", "--no-fund"], {
      cwd: stage, stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`npm ci failed for ${target.platform}-${target.arch}`);
    return copy(stage);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 });
  }
}

// 由目标 sidecar 执行。即使资源目录在仓库下，也禁止传递依赖从上层 node_modules 补齐。
async function convert(platform, arch) {
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const { registerHooks } = require("node:module");
  assert.equal(process.platform, platform);
  assert.equal(process.arch, arch);
  const root = fs.realpathSync("node_modules") + path.sep;
  assert.equal(root, fs.realpathSync(".") + path.sep + "node_modules" + path.sep);
  registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (!result.url.startsWith("node:")) {
        const file = fs.realpathSync(fileURLToPath(result.url));
        assert.ok(file.startsWith(root), `Dependency outside runtime: ${file}`);
      }
      return result;
    },
  });
  const sharp = require("sharp");
  const binding = path.join(root, "@img", `sharp-${platform}-${arch}`) + path.sep;
  assert.ok(Object.keys(require.cache).some(file => file.startsWith(binding) && file.endsWith(".node")), binding);
  const png = await sharp({ create: { width: 8, height: 6, channels: 3, background: "red" } }).png().toBuffer();
  const jpeg = await sharp(png).resize(4, 3).jpeg().toBuffer();
  const info = await sharp(jpeg).metadata();
  assert.deepEqual([info.format, info.width, info.height], ["jpeg", 4, 3]);
  console.log(`Sharp ${platform}-${arch} PNG -> JPEG OK`);
}

export function smokeSharp(server, sidecar, { platform, arch }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(NODE_|DYLD_|LD_PRELOAD|LD_LIBRARY_PATH)/i.test(key)));
  const result = spawnSync(path.resolve(sidecar), ["--no-global-search-paths", "--input-type=commonjs", "-e",
    `(${convert.toString()})(...process.argv.slice(1)).catch(error => { console.error(error); process.exitCode = 1; })`,
    // Rosetta 翻译 x64 二进制 + 冷启动 Sharp 原生模块可能超过 30s（macOS x64 CI 上
    // 偶发 ETIMEDOUT，arm64/Windows 不受影响）。这是正确性校验而非性能门槛，放宽到
    // 120s 不影响校验强度，只是不把慢 runner 误判成产物损坏。
    platform, arch], { cwd: server, env, encoding: "utf8", timeout: 120000 });
  if (result.error) throw result.error;
  if (result.status !== 0 || !result.stdout.includes(`Sharp ${platform}-${arch} PNG -> JPEG OK`)) {
    throw new Error(`Sharp sidecar smoke failed (${platform}-${arch}): ${result.stderr || result.stdout}`);
  }
  console.log(result.stdout.trim());
}
