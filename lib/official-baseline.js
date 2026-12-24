/**
 * 官方基线：宿主 `resources/app.asar` / `app.asar.bak` 里逐文件的原始字节。
 *
 * 为什么需要它：还原时「备份与当前内容逐字节相同」有两种可能——
 *   1. 真的已经还原（备份是官方原件，文件就是它）；
 *   2. 备份建立得太晚（备份时文件已被打过补丁），于是「相同」等于「两边都是补丁态」。
 * 光看两个本地文件的字节分不出这两种情况，`!buf.includes("dsh-purge")` 也不行：
 * 二十多个补丁的 post-image 里根本没有这个字串。唯一的独立证据是安装包本身。
 *
 * 只读解析，不写任何文件。找不到 asar 时一律返回 null（= 无法判断），
 * 调用方必须把 null 当「未知」而不是「官方」。
 */
import nodeFs from "node:fs";
import nodePath from "node:path";

const HEADER_CACHE = new Map();

/** 从任意目标文件往上找 `<resources>/app`，返回 {appDir, resources, asars}。 */
function locateAppDir(fp) {
  if (!fp) return null;
  let dir = nodePath.dirname(nodePath.resolve(fp));
  for (let i = 0; i < 10; i += 1) {
    if (nodePath.basename(dir) === "app") {
      const resources = nodePath.dirname(dir);
      const asars = ["app.asar.bak", "app.asar"]
        .map((n) => nodePath.join(resources, n))
        .filter((p) => { try { return nodeFs.statSync(p).isFile(); } catch { return false; } });
      if (asars.length > 0) return { appDir: dir, resources, asars };
    }
    const parent = nodePath.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function readHeader(fd, asarPath) {
  const cached = HEADER_CACHE.get(asarPath);
  if (cached) return cached;
  const h = Buffer.alloc(16);
  nodeFs.readSync(fd, h, 0, 16, 0);
  // asar = 8 字节 pickle 头 + headerSize + JSON。JSON 长度在偏移 12，正文从 16 起。
  // 别用偏移 8：那是 pickle 内部长度，读出来会把 JSON 切歪，报 "is not valid JSON"。
  const headerSize = h.readUInt32LE(4);
  const jsonSize = h.readUInt32LE(12);
  const json = Buffer.alloc(jsonSize);
  let got = 0;
  while (got < jsonSize) {
    const n = nodeFs.readSync(fd, json, got, jsonSize - got, 16 + got);
    if (n <= 0) break;
    got += n;
  }
  const entry = { base: 8 + headerSize, header: JSON.parse(json.toString("utf8", 0, got)) };
  HEADER_CACHE.set(asarPath, entry);
  return entry;
}

/** 在 asar 里按相对路径取一个文件的原始字节；不存在或读失败返回 null。 */
export function readAsarFile(asarPath, relPath) {
  if (!asarPath || !relPath) return null;
  const rel = String(relPath).replace(/\\/g, "/").replace(/^\/+/, "");
  let fd = null;
  try {
    fd = nodeFs.openSync(asarPath, "r");
    const { base, header } = readHeader(fd, asarPath);
    let node = header;
    for (const seg of rel.split("/").filter(Boolean)) {
      if (!node || !node.files || !node.files[seg]) return null;
      node = node.files[seg];
    }
    if (!node || node.files) return null;
    // asar 的 offset 是字符串（"0"），size 是数字。用 typeof 判数字会把每条都判死。
    const offset = Number(node.offset);
    const size = Number(node.size);
    if (!Number.isFinite(offset) || !Number.isFinite(size) || size < 0) return null;
    const buf = Buffer.alloc(size);
    let got = 0;
    while (got < size) {
      const n = nodeFs.readSync(fd, buf, got, size - got, base + offset + got);
      if (n <= 0) break;
      got += n;
    }
    return got === size ? buf : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { nodeFs.closeSync(fd); } catch { /* ignore */ } }
  }
}

/** 安装盘上宿主 dsh 的版本；读不到返回 ""。 */
function installedHostVersion(appDir) {
  for (const rel of ["node_modules/@deepseek-ai/dsh/package.json", "package.json"]) {
    try {
      const pkg = JSON.parse(nodeFs.readFileSync(nodePath.join(appDir, rel), "utf8"));
      if (typeof pkg.version === "string" && pkg.version) return pkg.version;
    } catch { /* 换下一个候选 */ }
  }
  return "";
}

/**
 * asar 里的宿主版本是否与安装盘一致。
 * 宿主自升级后 `app.asar.bak` 会停在上一版，用旧版原件还原等于把新代码换回旧代码，
 * 所以版本对不上时这个 asar 不能当基线（返回 false = 跳过它）。
 */
function asarMatchesInstalled(asarPath, appDir) {
  const want = installedHostVersion(appDir);
  if (!want) return false;
  const buf = readAsarFile(asarPath, "node_modules/@deepseek-ai/dsh/package.json");
  if (!buf) return false;
  try {
    const got = JSON.parse(buf.toString("utf8")).version;
    return Boolean(got) && got === want;
  } catch {
    return false;
  }
}

/**
 * 该文件的官方原始字节。
 * @param {string} aiBase 兼容参数；为空时直接按 fp 往上找 app 目录
 * @param {string} fp 目标文件的绝对路径
 * @returns {{buf: Buffer, from: string, appDir: string} | null} 找不到官方基线返回 null（未知，不是「官方」）
 */
export function officialBaselineFor(aiBase, fp) {
  const located = locateAppDir(fp);
  if (!located) return null;
  const rel = aiBase && nodePath.basename(nodePath.resolve(aiBase)) === "app"
    ? nodePath.resolve(fp).slice(nodePath.resolve(aiBase).length + 1).replace(/\\/g, "/")
    : nodePath.resolve(fp).slice(located.appDir.length + 1).replace(/\\/g, "/");
  for (const asarPath of located.asars) {
    if (!asarMatchesInstalled(asarPath, located.appDir)) continue;
    const buf = readAsarFile(asarPath, rel);
    if (buf) return { buf, from: asarPath, appDir: located.appDir };
  }
  return null;
}

/**
 * 本地字节与官方基线的关系。
 * @returns {"same"|"differs"|"unknown"}
 *   same    与安装包里的原件逐字节相同 → 可以当作官方原文
 *   differs 与安装包里的原件不同      → 不能当作官方原文（多半是补丁态）
 *   unknown 找不到安装包             → 调用方不能据此下结论
 */
export function officialRelation(aiBase, fp, buf) {
  if (!buf) return "unknown";
  const base = officialBaselineFor(aiBase, fp);
  if (!base) return "unknown";
  return buf.equals(base.buf) ? "same" : "differs";
}
