# Multiple Agent (Node.js) Demo

基于对话的多 Agent 示例，包含:
- Master Agent（任务编排）
- WriteFile Agent（写文件）
- CodeReview Agent（读文件并审查）
- 支持 OpenAI / Kimi 两个模型提供方切换

## Quick Start

1. 安装依赖

```bash
npm install
```

2. 配置环境变量

```bash
cp .env.example .env
```

根据你选择的提供方填写 API Key:
- `LLM_PROVIDER=openai` 使用 OpenAI
- `LLM_PROVIDER=kimi` 使用 Kimi (Moonshot)

3. 启动对话

```bash
npm start
```

## 对话示例

输入:

```text
帮我创建 src/hello.js，内容是打印 hello world，然后做一次代码审查
```

Master Agent 会自动拆任务:
1) 调用 WriteFile Agent 写文件  
2) 调用 CodeReview Agent 读取并审查

## 说明

- 文件操作默认限制在 `AGENT_WORK_DIR` 内，避免越界访问。
- 这是一个最小可运行原型，方便你后续扩展 function calling、子进程隔离、TUI 流式展示等能力。
