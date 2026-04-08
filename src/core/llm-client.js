const OpenAI = require("openai");

function createClient(provider) {
  if (provider === "kimi") {
    if (!process.env.KIMI_API_KEY) {
      throw new Error("缺少 KIMI_API_KEY");
    }
    return {
      model: process.env.KIMI_MODEL || "moonshot-v1-8k",
      client: new OpenAI({
        apiKey: process.env.KIMI_API_KEY,
        baseURL: process.env.KIMI_BASE_URL || "https://api.moonshot.cn/v1",
      }),
    };
  }

  if (!process.env.OPENAI_API_KEY) {
    throw new Error("缺少 OPENAI_API_KEY");
  }
  return {
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
    client: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
  };
}

async function chat({ provider, systemPrompt, messages, temperature = 0.2 }) {
  const { client, model } = createClient(provider);
  const response = await client.chat.completions.create({
    model,
    temperature,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
  });

  return response.choices?.[0]?.message?.content || "";
}

/**
 * 流式输出；onDelta 收到每个文本分片；返回完整拼接文本。
 */
async function streamChat({
  provider,
  systemPrompt,
  messages,
  temperature = 0.2,
  onDelta,
}) {
  const { client, model } = createClient(provider);
  const stream = await client.chat.completions.create({
    model,
    temperature,
    stream: true,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
  });

  let full = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content || "";
    if (!delta) {
      continue;
    }
    full += delta;
    if (typeof onDelta === "function") {
      onDelta(delta);
    }
  }
  return full;
}

module.exports = { chat, streamChat };
