const { chat, streamChat } = require("../core/llm-client");
const { MASTER_SYSTEM_PROMPT } = require("../prompts");
const { WriteFileAgent } = require("../agents/write-file-agent");
const { CodeReviewAgent } = require("../agents/code-review-agent");
const { safeReadFile } = require("../utils/file-sandbox");

class MasterAgent {
  constructor({ provider, workDir }) {
    this.provider = provider;
    this.workDir = workDir;
    this.todos = [];
    /** @type {{ role: string, content: string }[]} */
    this.history = [];
    this.writeFileAgent = new WriteFileAgent({ provider, workDir });
    this.codeReviewAgent = new CodeReviewAgent({ provider, workDir });
  }

  extractJsonArray(text) {
    if (!text || typeof text !== "string") {
      return null;
    }

    // 1) 尝试整体解析
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (e) {
      // ignore
    }

    // 2) 从文本里截取第一个 JSON 数组片段（模型常夹带解释）
    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");
    if (start >= 0 && end > start) {
      const slice = text.slice(start, end + 1);
      try {
        const parsed = JSON.parse(slice);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      } catch (e) {
        // ignore
      }
    }

    return null;
  }

  addTodo(title, type, payload) {
    const todo = {
      id: `todo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      type,
      status: "pending",
      payload,
    };
    this.todos.push(todo);
    return todo;
  }

  listTodos() {
    return this.todos;
  }

  updateTodoStatus(id, status) {
    const item = this.todos.find((x) => x.id === id);
    if (!item) {
      return null;
    }
    item.status = status;
    return item;
  }

  async callSubAgent(type, task, subOptions = {}) {
    if (type === "write-file") {
      return this.writeFileAgent.run(task);
    }
    if (type === "code-review") {
      return this.codeReviewAgent.run(task, subOptions);
    }
    return { success: false, finished: false, message: `未知 agentType: ${type}` };
  }

  async plan(userInput) {
    const plannerPrompt = `
把用户需求拆成 JSON 数组，每项格式:
{"title":"...", "type":"write-file|code-review|answer", "task":"..."}
只输出 JSON，不要额外文本。`;

    const result = await chat({
      provider: this.provider,
      systemPrompt: MASTER_SYSTEM_PROMPT,
      messages: [
        ...this.history,
        {
          role: "user",
          content: `${plannerPrompt}\n\n用户输入:\n${userInput}`,
        },
      ],
    });

    const extracted = this.extractJsonArray(result);
    if (extracted) {
      return extracted;
    }

    // 强制重试一次：要求严格只输出 JSON 数组
    const retry = await chat({
      provider: this.provider,
      systemPrompt: MASTER_SYSTEM_PROMPT,
      messages: [
        ...this.history,
        {
          role: "user",
          content:
            `${plannerPrompt}\n\n` +
            `上一次输出不合规（无法解析为 JSON 数组）。` +
            `请只输出 JSON 数组本体，不要任何解释、不要 markdown。\n\n` +
            `用户输入:\n${userInput}`,
        },
      ],
      temperature: 0,
    });

    const extractedRetry = this.extractJsonArray(retry);
    if (extractedRetry) {
      return extractedRetry;
    }

    return [{ title: "直接回复用户", type: "answer", task: userInput }];
  }

  /**
   * @param {string} userInput
   * @param {{ onDelta?: (chunk: string) => void }} [options]
   */
  async run(userInput, options = {}) {
    const { onDelta } = options;
    this.todos = [];
    const planItems = await this.plan(userInput);

    for (const item of planItems) {
      this.addTodo(item.title, item.type, item.task);
    }

    const outputs = [];
    const assistantParts = [];

    for (const todo of this.listTodos()) {
      this.updateTodoStatus(todo.id, "in_progress");
      if (todo.type === "answer") {
        if (typeof onDelta === "function") {
          onDelta(`\n[${todo.title}] 回答（流式）:\n`);
        }
        const plain = await streamChat({
          provider: this.provider,
          systemPrompt: MASTER_SYSTEM_PROMPT,
          messages: [
            ...this.history,
            { role: "user", content: todo.payload },
          ],
          onDelta,
        });
        outputs.push({ todo: todo.title, result: plain });
        assistantParts.push(`[${todo.title}]\n${plain}`);
        this.updateTodoStatus(todo.id, "done");
        continue;
      }

      if (todo.type === "write-file" && typeof onDelta === "function") {
        onDelta(`\n[${todo.title}] 正在生成并写入文件...\n`);
      }
      if (todo.type === "code-review" && typeof onDelta === "function") {
        onDelta(`\n[${todo.title}] 审查输出（流式）:\n`);
      }

      const res = await this.callSubAgent(todo.type, todo.payload, {
        onDelta,
        historyMessages: this.history,
      });

      // 写文件完成后，把实际落盘内容展示出来，避免“写了但看不到内容/内容为空”的误判
      if (todo.type === "write-file" && res?.success) {
        const relPath = res?.data?.filePath;
        if (typeof relPath === "string" && relPath.trim()) {
          try {
            const diskContent = await safeReadFile(this.workDir, relPath.trim());
            if (typeof onDelta === "function") {
              onDelta(
                `\n[${todo.title}] 已写入文件内容如下（来自磁盘读取）:\n` +
                  "----- BEGIN FILE -----\n" +
                  `${diskContent}\n` +
                  "----- END FILE -----\n"
              );
            }
            // 同步到结果摘要里
            res.message =
              `${res.message}\n\n` +
              `----- BEGIN FILE (${relPath.trim()}) -----\n` +
              `${diskContent}\n` +
              `----- END FILE (${relPath.trim()}) -----`;
          } catch (e) {
            // ignore readback failures; message already contains abs path
          }
        } else if (typeof onDelta === "function") {
          onDelta(`\n[${todo.title}] 写入完成，但未返回 filePath，无法回读展示内容。\n`);
        }
      }
      outputs.push({ todo: todo.title, result: res.message });
      assistantParts.push(`[${todo.title}]\n${res.message}`);
      this.updateTodoStatus(todo.id, res.success ? "done" : "failed");
    }

    const summary = this.todos
      .map((x) => `- [${x.status}] ${x.title} (${x.type})`)
      .join("\n");

    const assistantTurn = [
      assistantParts.join("\n\n"),
      "",
      "Todo 状态:",
      summary,
    ].join("\n");

    this.history.push(
      { role: "user", content: userInput },
      { role: "assistant", content: assistantTurn }
    );

    return {
      outputs,
      summary,
    };
  }
}

module.exports = { MasterAgent };
