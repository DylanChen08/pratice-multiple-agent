const { chat } = require("../core/llm-client");
const { WRITE_FILE_SYSTEM_PROMPT } = require("../prompts");
const { safeWriteFile } = require("../utils/file-sandbox");

class WriteFileAgent {
  constructor({ provider, workDir }) {
    this.provider = provider;
    this.workDir = workDir;
  }

  async run(task) {
    const content = await chat({
      provider: this.provider,
      systemPrompt: WRITE_FILE_SYSTEM_PROMPT,
      messages: [{ role: "user", content: task }],
    });

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      throw new Error(`WriteFile Agent 输出不是合法 JSON: ${content}`);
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
