import { normalize } from "./vector.js";

/** Deterministic local embedder for offline semantic search (no API). */
export function hashEmbed(text: string, dims = 256): Float32Array {
  const vec = new Float32Array(dims);
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    let h = 2166136261;
    for (let j = 0; j < token.length; j++) {
      h ^= token.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    vec[Math.abs(h) % dims]! += 1;

    if (i > 0) {
      const bigram = `${tokens[i - 1]} ${token}`;
      let h2 = 2166136261;
      for (let j = 0; j < bigram.length; j++) {
        h2 ^= bigram.charCodeAt(j);
        h2 = Math.imul(h2, 16777619);
      }
      vec[Math.abs(h2) % dims]! += 0.5;
    }
  }

  return normalize(vec);
}
