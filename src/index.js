const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const readline = require("readline");
const { MasterAgent } = require("./master/master-agent");

const envFile = fs.existsSync(path.join(process.cwd(), ".env"))
  ? ".env"
  : ".env.example";
dotenv.config({ path: path.join(process.cwd(), envFile) });

const provider = (process.env.LLM_PROVIDER || "openai").toLowerCase();
const workDir = process.env.AGENT_WORK_DIR
  ? path.resolve(process.env.AGENT_WORK_DIR)
  : process.cwd();

function printBanner() {
  console.log("=== Multiple Agent Chat (Node.js) ===");
  console.log(`Provider: ${provider}`);
  console.log(`WorkDir : ${workDir}`);
  console.log("持续对话: 已开启（跨轮次保留上下文）");
  console.log("流式输出: 回答与代码审查会逐字输出");
  console.log("输入 exit 退出\n");
}

async function main() {
  printBanner();
  const agent = new MasterAgent({ provider, workDir });
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const ask = () =>
    new Promise((resolve) => {
      rl.question("你> ", (answer) => resolve(answer.trim()));
    });

  while (true) {
    const input = await ask();
    if (!input) {
      continue;
    }
    if (input.toLowerCase() === "exit") {
      break;
    }

    try {
      const result = await agent.run(input, {
        onDelta: (chunk) => {
          process.stdout.write(chunk);
        },
      });
      console.log("\n\n--- Todo 状态 ---");
      console.log(result.summary);
      console.log("");
    } catch (error) {
      console.error("执行失败:", error.message);
    }
  }

  rl.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
