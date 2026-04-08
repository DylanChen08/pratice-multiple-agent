const { chat } = require("../core/llm-client");
const { WRITE_FILE_SYSTEM_PROMPT } = require("../prompts");
const { safeWriteFile } = require("../utils/file-sandbox");

function stripCodeFences(text) {
  if (typeof text !== "string") {
    return "";
  }
  // 去掉 ```json ... ``` / ``` ... ``` 包裹
  return text
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
}

function extractFirstJsonObject(text) {
  const s = stripCodeFences(text);
  // 先快速路径：整体就是 JSON
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (e) {
    // ignore
  }

  // 从文本中提取第一个 {...} 区间
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const slice = s.slice(start, end + 1);
    const parsed = JSON.parse(slice);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  }
  throw new Error("输出不是合法 JSON 对象");
}

function looksLikeMarkdownTestDoc(task, filePath) {
  const fp = (filePath || "").toLowerCase();
  const t = (task || "").toLowerCase();
  const isMd = fp.endsWith(".md") || fp.endsWith(".markdown") || t.includes("markdown");
  const isTestDoc =
    t.includes("测试文档") ||
    t.includes("测试报告") ||
    t.includes("测试用例") ||
    t.includes("test doc") ||
    t.includes("test document");
  return isMd && isTestDoc;
}

function hasTestDocSections(text) {
  const s = (text || "").toLowerCase();
  const must = [
    "范围",
    "环境",
    "用例",
    "风险",
    "结论",
    "scope",
    "environment",
    "test case",
    "risk",
    "conclusion",
  ];
  return must.some((k) => s.includes(k));
}

function validateOutput({ task, filePath, content }) {
  if (!filePath || typeof filePath !== "string") {
    return "filePath 缺失或不是字符串";
  }
  if (typeof content !== "string") {
    return "content 不是字符串";
  }

  // 针对测试文档：避免只生成一句话
  if (looksLikeMarkdownTestDoc(task, filePath)) {
    if (content.trim().length < 300) {
      return "测试文档内容过短（<300字）";
    }
    if (!hasTestDocSections(content)) {
      return "测试文档缺少关键章节（范围/环境/用例/风险/结论等）";
    }
  }

  return null;
}

class WriteFileAgent {
  constructor({ provider, workDir }) {
    this.provider = provider;
    this.workDir = workDir;
  }

  async run(task) {
    let lastRaw = "";
    let parsed = null;
    let lastError = "";

    for (let attempt = 1; attempt <= 3; attempt++) {
      lastRaw = await chat({
        provider: this.provider,
        systemPrompt: WRITE_FILE_SYSTEM_PROMPT,
        messages:
          attempt === 1
            ? [{ role: "user", content: task }]
            : [
                { role: "user", content: task },
                {
                  role: "user",
                  content:
                    `你上一次输出不满足写入要求（原因：${lastError}）。` +
                    `请在保持 filePath 不变的情况下，补全/扩写 content，使其符合测试文档结构与长度要求。` +
                    `只输出 JSON。上一次输出如下：\n${lastRaw}`,
                },
              ],
      });

      try {
        parsed = extractFirstJsonObject(lastRaw);
      } catch (e) {
        lastError = "输出不是合法 JSON（可能被 ```json 包裹或混入解释文本）";
        continue;
      }

      lastError = validateOutput({
        task,
        filePath: parsed.filePath,
        content: parsed.content,
      });
      if (!lastError) {
        break;
      }
    }

    if (!parsed) {
      throw new Error(`WriteFile Agent 输出不是合法 JSON: ${lastRaw}`);
    }
    if (lastError) {
      throw new Error(`WriteFile Agent 输出不满足要求: ${lastError}`);
    }

    const absPath = await safeWriteFile(
      this.workDir,
      parsed.filePath,
      parsed.content || ""
    );

    return {
      success: true,
      finished: true,
      message: `文件已写入: ${absPath}`,
      data: {
        filePath: parsed.filePath,
        content: parsed.content || "",
        contentLength: (parsed.content || "").length,
      },
    };
  }
}

module.exports = { WriteFileAgent };
