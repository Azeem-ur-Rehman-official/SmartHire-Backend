import { GoogleGenAI } from "@google/genai";
import { env, isGeminiConfigured } from "./env.js";

let geminiClient: GoogleGenAI | null = null;

if (isGeminiConfigured && env.GEMINI_API_KEY) {
  geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

export function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    throw new Error(
      "Gemini AI is not configured. Set GEMINI_API_KEY in your environment."
    );
  }
  return geminiClient;
}

export { geminiClient };
