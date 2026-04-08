const fs = require("fs/promises");
const path = require("path");

function resolveSafePath(baseDir, targetPath) {
  if (!targetPath || typeof targetPath !== "string") {
    throw new Error("filePath 必须是非空字符串");
  }

  // 兼容用户把“项目根目录”写成以 / 开头的路径：
  // 例如 "/test.md" 实际应视为相对路径 "test.md"
  const normalizedTargetPath = targetPath.replace(/^[\\/]+/, "");

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalizedTargetPath);
  const normalizedBase = resolvedBase.endsWith(path.sep)
    ? resolvedBase
    : resolvedBase + path.sep;

  if (!resolvedTarget.startsWith(normalizedBase)) {
    throw new Error(`非法路径，超出工作目录: ${targetPath}`);
  }
  return resolvedTarget;
}

async function safeWriteFile(baseDir, relativePath, content) {
  const abs = resolveSafePath(baseDir, relativePath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content, "utf8");
  return abs;
}

async function safeReadFile(baseDir, relativePath) {
  const abs = resolveSafePath(baseDir, relativePath);
  return fs.readFile(abs, "utf8");
}

module.exports = {
  resolveSafePath,
  safeWriteFile,
  safeReadFile,
};
