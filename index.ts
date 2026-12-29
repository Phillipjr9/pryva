import dotenv from "dotenv";
import { generateText } from "ai";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const { text } = await generateText({
    model: "google/gemini-2.5-flash-lite",
    prompt: "Invent a new holiday and describe its traditions.",
  });

  console.log(text);
}

main().catch((error) => {
  console.error("Error generating text:", error.message || error);
  process.exit(1);
});
