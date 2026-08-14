import { DeepgramClient } from "@deepgram/sdk";

export async function GET() {
  const apiKey = process.env.DEEPGRAM_API_KEY;

  if (!apiKey) {
    return Response.json(
      { error: "Deepgram API key is missing" },
      { status: 500 }
    );
  }

  const deepgram = new DeepgramClient({
    apiKey: apiKey,
  });

  return Response.json({
    message: "Deepgram backend is working!",
  });
}