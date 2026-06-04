import type { EmbeddingsConfig } from "./config.js";

export async function openAiEmbed(
  texts: string[],
  config: EmbeddingsConfig,
): Promise<Float32Array[]> {
  const keyEnv = config.apiKeyEnv ?? "OPENAI_API_KEY";
  const apiKey = process.env[keyEnv];
  if (!apiKey) {
    throw new Error(`Missing API key env: ${keyEnv}`);
  }

  const base = config.baseUrl ?? "https://api.openai.com/v1";
  const res = await fetch(`${base}/embeddings`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: config.model, input: texts }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI embeddings failed: ${res.status} ${await res.text()}`);
  }

  const body = (await res.json()) as {
    data: { embedding: number[]; index: number }[];
  };
  const ordered = [...body.data].sort((a, b) => a.index - b.index);
  return ordered.map((row) => new Float32Array(row.embedding));
}

export async function ollamaEmbed(
  texts: string[],
  config: EmbeddingsConfig,
): Promise<Float32Array[]> {
  const base = config.baseUrl ?? "http://127.0.0.1:11434";
  const vectors: Float32Array[] = [];

  for (const text of texts) {
    const res = await fetch(`${base}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, prompt: text }),
    });
    if (!res.ok) {
      throw new Error(`Ollama embeddings failed: ${res.status} ${await res.text()}`);
    }
    const body = (await res.json()) as { embedding: number[] };
    vectors.push(new Float32Array(body.embedding));
  }

  return vectors;
}
