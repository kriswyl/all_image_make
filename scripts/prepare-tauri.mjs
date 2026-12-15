import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { smokeSharp, validateSharp, withRuntimeDependencies } from "./tauri-sharp.mjs";

const projectDir = process.cwd();
const serverSource = path.join(projectDir, "dist", "server");
const serverTarget = path.join(projectDir, "src-tauri", "resources", "server");
const binaryDir = path.join(projectDir, "src-tauri", "binaries");
const packageJsonPath = path.join(projectDir, "package.json");
const packageLockPath = path.join(projectDir, "package-lock.json");
/**
 * Windows 上刚写完的一百多兆文件常常还在被 Defender 扫，这时候删除会间歇性 EPERM
 * （报 `EPERM, Permission denied` 然后整个打包失败，重跑一次又好了）。
 * Node 的 rmSync 在 Windows 上会对 EPERM/EBUSY 重试，但默认次数是 0，得自己补。
 */
function removeTree(target) {
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
}

const targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE || "x86_64-pc-windows-msvc";
// externalBin 的命名规则：Windows 带 .exe 后缀，macOS/Linux 无后缀
const binarySuffix = process.platform === "win32" ? ".exe" : "";
const nodeTarget = path.join(binaryDir, `node-${targetTriple}${binarySuffix}`);

/** `x86_64-apple-darwin` → { arch: "x64", platform: "darwin" } */
function nodePlatformForTriple(triple) {
  const [archPart, ...rest] = triple.split("-");
  const vendorOs = rest.join("-");
  const arch = archPart === "x86_64" ? "x64" : archPart === "aarch64" ? "arm64" : archPart;
  const platform = vendorOs.includes("darwin")
    ? "darwin"
    : vendorOs.includes("windows")
      ? "win32"
      : vendorOs.includes("linux")
        ? "linux"
        : null;
  return { arch, platform };
}

const wanted = nodePlatformForTriple(targetTriple);
if (targetTriple.startsWith("universal-")) {
  throw new Error(
    "universal-apple-darwin 需要把两种架构的 node 用 lipo 合成，当前脚本没实现；请分别打 aarch64 / x86_64 两个包。",
  );
}
if (!wanted.platform) throw new Error(`看不懂的目标三元：${targetTriple}`);

/**
 * 依赖包里带 `os` / `cpu` 字段的，是平台相关的原生模块（`@napi-rs/canvas-darwin-arm64` 这种）。
 * 交叉编译时宿主装的是**宿主架构**那一份，直接拷进目标包会变成「arm64 的 .node 塞进 Intel 包」，
 * 运行到那一步就 `invalid ELF/Mach-O` 崩。
 * Windows 包一直是全跳过这些可选依赖也跑得好好的，所以这里按目标平台/架构过滤最安全。
 */
function packageSupportsTarget(packageDir) {
  const metaPath = path.join(packageDir, "package.json");
  if (!fs.existsSync(metaPath)) return true;
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    return true;
  }
  if (Array.isArray(meta.os) && !meta.os.includes(wanted.platform)) return false;
  if (Array.isArray(meta.cpu) && !meta.cpu.includes(wanted.arch)) return false;
  return true;
}

if (!fs.existsSync(path.join(serverSource, "server", "index.js"))) {
  throw new Error("dist/server/server/index.js 不存在，请先完成后端构建");
}

// 要打进安装包的依赖，从「编译产物里真的 import 了什么」推出来，而不是维护一份手写名单。
// 手写名单漏一个的代价是安装包启动即崩（`ERR_MODULE_NOT_FOUND`），而 web 开发模式
// **永远复现不出来**——那儿加载的是项目根的 node_modules，什么都在。jimp 就是这么漏的：
// src/server/vision.ts 引了它，名单里却只有 express / multer / zod，于是 2.1.0 装完打不开。
function collectBareSpecifiers(dir) {
  const specifiers = new Set();
  const importPattern = /(?:\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g;
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".js")) {
        for (const match of fs.readFileSync(full, "utf8").matchAll(importPattern)) {
          const specifier = match[1];
          // 相对路径、绝对路径和内置模块（node:）都不需要打包
          if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:")) continue;
          specifiers.add(specifier);
        }
      }
    }
  };
  walk(dir);
  return specifiers;
}

// `@scope/pkg/deep/path` → `@scope/pkg`；`pkg/deep/path` → `pkg`
function packageNameOf(specifier) {
  const segments = specifier.split("/");
  return specifier.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
}

/**
 * 剪掉运行时用不到、却会把解压路径撑爆的东西：
 * - `__image_snapshots__`：上游包自带的 jest 快照。@jimp/plugin-print 里那些文件名动辄上百
 *   字符，加上便携包的根目录就突破 Windows 的 260 字符 MAX_PATH，资源管理器 / .NET 的
 *   Expand-Archive 会报 DirectoryNotFoundException 而**根本解不开**（Info-ZIP 能解，但用户
 *   看到的只是解压失败）。一共才 1.5MB，剔掉它相对路径从 175 掉回 102。
 * - `*.map`：只有调试器会读。
 * - `.bin`：npm 生成的 CLI 软链接目录。服务端用 `node server/index.js` 直接起，从不走
 *   npm bin shim；而 macOS 上 npm 会把 `.bin/mime` 之类建成指向包内脚本的**符号链接**，
 *   prepare 复制依赖时只拷 production 包，链接目标可能不在其中，留下悬空链接。
 *   Tauri 扫描 resources/server 下的所有资源时遇到悬空链接会直接报
 *   "resource path doesn't exist" 让整个构建失败（2.4.8 的 macOS x64 就是这样挂的，
 *   arm64/Windows 没这链接所以过了）。
 * `src/` **不能**一起删：debug 和 gifwrap 的 package.json main 就是 `src/index.js`，而 Express 依赖 debug。
 */
const prunableDirectories = new Set(["__image_snapshots__", ".bin"]);

function pruneNonRuntimeFiles(current) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (prunableDirectories.has(entry.name)) {
        removeTree(full);
      } else {
        pruneNonRuntimeFiles(full);
      }
    } else if (entry.name.endsWith(".map")) {
      fs.rmSync(full, { force: true });
    }
  }
}

function longestRelativePath(dir) {
  let longest = 0;
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        longest = Math.max(longest, path.relative(dir, full).length);
      }
    }
  };
  walk(dir);
  return longest;
}

const declaredDependencies = new Set(Object.keys(JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).dependencies || {}));
const serverDependencies = [...new Set(["sharp", ...[...collectBareSpecifiers(serverSource)].map(packageNameOf)])].sort();
for (const name of serverDependencies) {
  if (!declaredDependencies.has(name)) {
    throw new Error(`服务端引用了 ${name}，但 package.json 的 dependencies 里没有它——先 npm install ${name}，再重新打包`);
  }
}

removeTree(serverTarget);
fs.mkdirSync(path.dirname(serverTarget), { recursive: true });
fs.cpSync(serverSource, serverTarget, { recursive: true });
// WPS loads these assets via the loopback backend, not the embedded Tauri webview.
const wpsAddonTarget = path.join(serverTarget, "wps-addon");
fs.cpSync(path.join(projectDir, "src", "client", "public", "wps-addon"), wpsAddonTarget, { recursive: true });
fs.copyFileSync(path.join(projectDir, "node_modules", "wpsjs-rpc-sdk-new", "wpsjsrpcsdk.js"), path.join(wpsAddonTarget, "wpsjsrpcsdk.js"));
fs.copyFileSync(path.join(projectDir, "node_modules", "wpsjs-rpc-sdk-new", "package.json"), path.join(wpsAddonTarget, "wps-sdk-package.json"));
fs.copyFileSync(packageJsonPath, path.join(serverTarget, "package.json"));

const packageLock = JSON.parse(fs.readFileSync(packageLockPath, "utf8"));
const lockedPackages = packageLock.packages || {};
const productionPackages = new Set(serverDependencies.map((name) => `node_modules/${name}`));
const pendingPackages = [...productionPackages];

function resolveDependency(packagePath, dependencyName) {
  let currentPath = packagePath;
  while (currentPath.startsWith("node_modules/")) {
    const nestedPath = `${currentPath}/node_modules/${dependencyName}`;
    if (lockedPackages[nestedPath]) return nestedPath;
    const parentIndex = currentPath.lastIndexOf("/node_modules/");
    if (parentIndex < 0) break;
    currentPath = currentPath.slice(0, parentIndex);
  }
  const rootPath = `node_modules/${dependencyName}`;
  return lockedPackages[rootPath] ? rootPath : undefined;
}

while (pendingPackages.length > 0) {
  const packagePath = pendingPackages.pop();
  const metadata = lockedPackages[packagePath];
  if (!metadata) throw new Error(`Missing ${packagePath} in package-lock.json`);
  const dependencies = {
    ...(metadata.dependencies || {}),
    ...(metadata.optionalDependencies || {}),
  };

  for (const dependencyName of Object.keys(dependencies)) {
    const dependencyPath = resolveDependency(packagePath, dependencyName);
    if (!dependencyPath || productionPackages.has(dependencyPath)) continue;
    productionPackages.add(dependencyPath);
    pendingPackages.push(dependencyPath);
  }
}

withRuntimeDependencies(projectDir, wanted, (runtimeDir) => {
  validateSharp(runtimeDir, wanted, lockedPackages);
  for (const relativePath of productionPackages) {
    const source = path.join(runtimeDir, relativePath);
    if (!fs.existsSync(source)) {
      if (serverDependencies.includes(relativePath.slice("node_modules/".length))) {
        throw new Error(`${relativePath} 在 package-lock.json 里但运行时未安装`);
      }
      console.warn(`跳过未安装的可选依赖 ${relativePath}`);
      continue;
    }
    if (!packageSupportsTarget(source)) {
      console.log(`跳过与 ${targetTriple} 不匹配的原生依赖 ${relativePath}`);
      continue;
    }
    const target = path.join(serverTarget, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.cpSync(source, target, { recursive: true });
  }
});

pruneNonRuntimeFiles(serverTarget);
validateSharp(serverTarget, wanted, lockedPackages);

/**
 * Tauri 把 `src-tauri/resources` 拷到 `target/release/resources` 时是**增量**的：
 * 只新增和覆盖，从不删除。所以上面剪掉的文件会完整地留在上一次构建的副本里，
 * 而 package-portable / package-installer 读的恰好就是那份副本——于是「源树干净、
 * 包里全是快照」，MAX_PATH 那个毛病在包里原地复活（2.1.1 第一次构建就是这样：
 * 源树 0 个 `__image_snapshots__`，包里 42 条、最长条目名 227 字符）。
 * 每次都把副本删干净，逼 Tauri 从当前源树重新拷。
 */
removeTree(path.join(projectDir, "src-tauri", "target", "release", "resources"));

// 解压后的绝对路径 = 用户选的目录 + 便携包根目录名 + 这里的相对路径。
// Windows 的 MAX_PATH 是 260，在这一层就拦住，别等用户解不开包才发现。
const MAX_RELATIVE_PATH = 180;
const longest = longestRelativePath(serverTarget);
if (longest > MAX_RELATIVE_PATH) {
  throw new Error(
    `resources/server 里最长的相对路径有 ${longest} 字符（上限 ${MAX_RELATIVE_PATH}），解压后会超过 Windows 的 260 字符上限。请检查新加进来的依赖里有没有又长又没用的文件名。`,
  );
}

fs.mkdirSync(binaryDir, { recursive: true });
if (!["win32", "darwin"].includes(process.platform)) {
  throw new Error(`不支持的打包平台：${process.platform}`);
}

/**
 * sidecar 的 node 必须和**目标架构**一致，不能用构建机的 `process.execPath` 直接复制。
 *
 * 以前只有 Windows 一处要打包，复制 execPath 刚好等价。现在 macOS 要在 arm64 的
 * GitHub runner 上交叉编译 Intel 包，复制过去的是一个 arm64 的 node，装到 Intel Mac
 * 上会直接报 `bad CPU type in executable`——包能装上、但后端起不来，最难查的那种。
 */
function run(command, args) {
  const result = spawnSync(command, args, { stdio: ["ignore", "inherit", "inherit"] });
  if (result.error) throw new Error(`${command} 执行失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} 退出码 ${result.status}`);
}

/**
 * 下载官方 node 到本地缓存，给交叉编译用。
 * 缓存按版本 + 平台 + 架构分目录，第二次构建不用再拉 50MB。
 */
function fetchOfficialNode({ arch, platform }) {
  const version = process.version;
  const distName = `node-${version}-${platform}-${arch}`;
  const cacheDir = path.join(os.homedir(), ".cache", "ezcanvas-node", distName);
  const cached = path.join(cacheDir, "node");
  if (fs.existsSync(cached)) return cached;

  const url = `https://nodejs.org/dist/${version}/${distName}.tar.gz`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ezcanvas-node-"));
  const archive = path.join(tmpDir, `${distName}.tar.gz`);
  try {
    console.log(`为 ${targetTriple} 准备 sidecar：下载 ${distName}`);
    run("curl", ["-fsSL", "--retry", "3", "--retry-delay", "2", url, "-o", archive]);
    fs.mkdirSync(cacheDir, { recursive: true });
    run("tar", ["-xzf", archive, "-C", cacheDir, "--strip-components", "2", `${distName}/bin/node`]);
  } finally {
    removeTree(tmpDir);
  }
  if (!fs.existsSync(cached)) throw new Error(`${distName} 解压后没有找到 bin/node`);
  return cached;
}

const explicitNode = process.env.TAURI_NODE_BINARY;
let nodeSource;
if (explicitNode) {
  if (!fs.existsSync(explicitNode)) throw new Error(`TAURI_NODE_BINARY 指向的文件不存在：${explicitNode}`);
  nodeSource = explicitNode;
} else if (wanted.platform === process.platform && wanted.arch === process.arch) {
  nodeSource = process.execPath;
} else if (wanted.platform === "darwin") {
  nodeSource = fetchOfficialNode(wanted);
} else {
  throw new Error(
    `宿主 ${process.platform}/${process.arch} 无法为 ${targetTriple} 准备 node sidecar；请用 TAURI_NODE_BINARY 指定对应架构的 node。`,
  );
}

fs.copyFileSync(nodeSource, nodeTarget);
// macOS 要求 sidecar 二进制带可执行位，否则打进 .app 后无法启动
if (process.platform !== "win32") fs.chmodSync(nodeTarget, 0o755);
smokeSharp(serverTarget, nodeTarget, wanted);

console.log(
  `Prepared Tauri server resources with ${productionPackages.size} production packages and ${path.basename(nodeTarget)}`,
);
console.log(`sidecar node：${wanted.platform}-${wanted.arch}（来源 ${nodeSource}）`);
console.log(`服务端直接依赖：${serverDependencies.join(", ")}`);
console.log(`最长相对路径：${longest} 字符（上限 ${MAX_RELATIVE_PATH}）`);
