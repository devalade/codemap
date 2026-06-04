import { describe, it, expect } from "vitest";
import { hashEmbed } from "./hash-embedder.js";
import { cosineSimilarity } from "./vector.js";

describe("hashEmbed", () => {
  it("ranks related symbol text higher than unrelated", () => {
    const auth = hashEmbed("auth.resetPassword reset password token");
    const email = hashEmbed("email.sendResetEmail password reset mail");
    const util = hashEmbed("utils.trim whitespace string");

    expect(cosineSimilarity(auth, email)).toBeGreaterThan(cosineSimilarity(auth, util));
  });
});
