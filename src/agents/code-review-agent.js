const { streamChat } = require("../core/llm-client");
const { CODE_REVIEW_SYSTEM_PROMPT } = require("../prompts");
const { safeReadFile } = require("../utils/file-sandbox");

class CodeReviewAgent {
  constructor({ provider, workDir }) {
    this.provider = provider;
    this.workDir = workDir;
  }

  async run(task, options = {}) {
    const { onDelta, historyMessages = [] } = options;
    const match = task.match(/`([^`]+)`/) || task.match(/文件[:：]\s*([^\n]+)/);
    if (!match) {
      return {
        success: false,
        finished: false,
        message: "CodeReview Agent 无法识别要读取的文件路径",
      };
    }

    const filePath = (match[1] || "").trim();
    const fileContent = await safeReadFile(this.workDir, filePath);
    const review = await streamChat({
      provider: this.provider,
      systemPrompt: CODE_REVIEW_SYSTEM_PROMPT,
      messages: [
        ...historyMessages,
        {
          role: "user",
          content: `${task}\n\n文件路径: ${filePath}\n\n文件内容:\n${fileContent}`,
        },
      ],
      onDelta,
    });

    return {
      success: true,
      finished: true,
      message: review,
    };
  }
}

module.exports = { CodeReviewAgent };
