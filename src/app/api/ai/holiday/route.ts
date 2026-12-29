import { generateText } from "ai";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { text } = await generateText({
      model: "google/gemini-2.5-flash-lite",
      prompt: "Invent a new holiday and describe its traditions.",
    });

    return NextResponse.json({ success: true, text });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
