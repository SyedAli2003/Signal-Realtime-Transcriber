require("dotenv").config({ path: ".env.local" });

const fs = require("fs");
const path = require("path");
const http = require("http");

const { WebSocketServer, WebSocket } = require("ws");
const { DeepgramClient } = require("@deepgram/sdk");

const PORT = 3001;

const TRANSCRIPTIONS_FILE = path.join(
  __dirname,
  "transcriptions.json"
);

// ============================================================
// TRANSCRIPTION STORAGE
// ============================================================

function getTranscriptions() {
  if (!fs.existsSync(TRANSCRIPTIONS_FILE)) {
    return [];
  }

  try {
    const data = fs.readFileSync(
      TRANSCRIPTIONS_FILE,
      "utf8"
    );

    if (!data.trim()) {
      return [];
    }

    const transcriptions = JSON.parse(data);

    return Array.isArray(transcriptions)
      ? transcriptions
      : [];
  } catch (error) {
    console.error(
      "Error reading transcriptions:",
      error
    );

    return [];
  }
}

function writeTranscriptions(transcriptions) {
  fs.writeFileSync(
    TRANSCRIPTIONS_FILE,
    JSON.stringify(transcriptions, null, 2),
    "utf8"
  );
}

function saveTranscription(transcript, title) {
  const transcriptions = getTranscriptions();

  const entry = {
    id: Date.now(),
    timestamp: new Date().toISOString(),
    transcript,
    title: title || autoTitle(transcript),
    summary: null,
  };

  transcriptions.push(entry);

  writeTranscriptions(transcriptions);

  console.log(
    "Transcription saved:",
    entry.id
  );

  return entry;
}

function autoTitle(transcript) {
  const words = transcript
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const short = words.slice(0, 8).join(" ");

  return words.length > 8 ? `${short}…` : short;
}

function updateTranscription(id, updates) {
  const transcriptions = getTranscriptions();

  const index = transcriptions.findIndex(
    (item) => String(item.id) === String(id)
  );

  if (index === -1) {
    return null;
  }

  transcriptions[index] = {
    ...transcriptions[index],
    ...updates,
  };

  writeTranscriptions(transcriptions);

  return transcriptions[index];
}

function deleteTranscription(id) {
  const transcriptions = getTranscriptions();

  const originalLength =
    transcriptions.length;

  const updated = transcriptions.filter(
    (item) =>
      String(item.id) !== String(id)
  );

  if (updated.length === originalLength) {
    return false;
  }

  writeTranscriptions(updated);

  console.log(
    "Transcription deleted:",
    id
  );

  return true;
}

// ============================================================
// DEEPGRAM
// ============================================================

const apiKey =
  process.env.DEEPGRAM_API_KEY;

if (!apiKey) {
  console.error(
    "ERROR: DEEPGRAM_API_KEY is missing."
  );

  process.exit(1);
}

console.log(
  "API key loaded:",
  true
);

console.log(
  "API key length:",
  apiKey.length
);

const deepgram =
  new DeepgramClient({
    apiKey,
  });

if (typeof fetch !== "function") {
  console.error(
    "WARNING: global fetch is not available in this Node version. " +
      "AI summaries need Node 18+ (fetch was added then). " +
      "Run `node -v` to check - if it's below 18, upgrade Node " +
      "or `npm install node-fetch` and require it at the top of this file."
  );
}

// ============================================================
// AI SUMMARY (Deepgram Text Intelligence)
// ============================================================
//
// Fires after a transcription is saved. Runs over plain REST
// (not the SDK) since it's a single one-shot call - simplest
// reliable way to hit /v1/read. Summarization needs >50 words;
// shorter transcripts are skipped rather than billed for a
// pointless call.

async function generateSummary(text) {
  const wordCount = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  console.log(
    `Summary: transcript has ${wordCount} words.`
  );

  if (wordCount < 50) {
    console.log(
      "Summary: skipped - Deepgram requires 50+ words to summarize (this one is shorter, so no summary will be generated or shown for it)."
    );

    return null;
  }

  console.log(
    "Summary: requesting from Deepgram..."
  );

  try {
    const response = await fetch(
      "https://api.deepgram.com/v1/read?summarize=true&language=en",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
      }
    );

    if (!response.ok) {
      console.error(
        "Summary request failed:",
        response.status,
        await response.text()
      );

      return null;
    }

    const data = await response.json();
    const summary =
      data?.results?.summary?.text || null;

    console.log(
      summary
        ? `Summary: received (${summary.length} chars).`
        : "Summary: Deepgram returned no summary text."
    );

    return summary;
  } catch (error) {
    console.error(
      "Summary generation error:",
      error
    );

    return null;
  }
}

// ============================================================
// HTTP SERVER
// ============================================================

const httpServer = http.createServer(
  (req, res) => {
    res.setHeader(
      "Access-Control-Allow-Origin",
      "http://localhost:3000"
    );

    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, PUT, DELETE, OPTIONS"
    );

    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type"
    );

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // ========================================================
    // UPDATE TRANSCRIPTION (edit title/text)
    // ========================================================

    if (
      req.method === "PUT" &&
      req.url.startsWith(
        "/transcriptions/"
      )
    ) {
      const id =
        req.url.split(
          "/transcriptions/"
        )[1];

      let body = "";

      req.on("data", (chunk) => {
        body += chunk;
      });

      req.on("end", () => {
        let parsed;

        try {
          parsed = body
            ? JSON.parse(body)
            : {};
        } catch (error) {
          res.writeHead(400, {
            "Content-Type":
              "application/json",
          });

          res.end(
            JSON.stringify({
              success: false,
              message:
                "Invalid JSON body.",
            })
          );

          return;
        }

        const updates = {};

        if (
          typeof parsed.transcript ===
            "string" &&
          parsed.transcript.trim()
        ) {
          updates.transcript =
            parsed.transcript.trim();
        }

        if (
          typeof parsed.title ===
          "string"
        ) {
          updates.title =
            parsed.title.trim();
        }

        if (
          Object.keys(updates).length === 0
        ) {
          res.writeHead(400, {
            "Content-Type":
              "application/json",
          });

          res.end(
            JSON.stringify({
              success: false,
              message:
                "Nothing to update - provide title and/or transcript.",
            })
          );

          return;
        }

        const updated =
          updateTranscription(
            id,
            updates
          );

        if (!updated) {
          res.writeHead(404, {
            "Content-Type":
              "application/json",
          });

          res.end(
            JSON.stringify({
              success: false,
              message:
                "Transcription not found.",
            })
          );

          return;
        }

        res.writeHead(200, {
          "Content-Type":
            "application/json",
        });

        res.end(
          JSON.stringify({
            success: true,
            transcription: updated,
          })
        );
      });

      return;
    }

    // ========================================================
    // DELETE TRANSCRIPTION
    // ========================================================

    if (
      req.method === "DELETE" &&
      req.url.startsWith(
        "/transcriptions/"
      )
    ) {
      const id =
        req.url.split(
          "/transcriptions/"
        )[1];

      if (!id) {
        res.writeHead(400, {
          "Content-Type":
            "application/json",
        });

        res.end(
          JSON.stringify({
            success: false,
            message:
              "Transcription ID is required.",
          })
        );

        return;
      }

      const deleted =
        deleteTranscription(id);

      if (!deleted) {
        res.writeHead(404, {
          "Content-Type":
            "application/json",
        });

        res.end(
          JSON.stringify({
            success: false,
            message:
              "Transcription not found.",
          })
        );

        return;
      }

      res.writeHead(200, {
        "Content-Type":
          "application/json",
      });

      res.end(
        JSON.stringify({
          success: true,
          id,
        })
      );

      return;
    }

    // ========================================================
    // GET TRANSCRIPTIONS (with optional ?q= search)
    // ========================================================

    if (
      req.method === "GET" &&
      req.url.startsWith(
        "/transcriptions"
      )
    ) {
      const requestUrl = new URL(
        req.url,
        "http://localhost"
      );

      const query = (
        requestUrl.searchParams.get(
          "q"
        ) || ""
      )
        .trim()
        .toLowerCase();

      let transcriptions =
        getTranscriptions();

      if (query) {
        transcriptions =
          transcriptions.filter(
            (item) =>
              item.transcript
                ?.toLowerCase()
                .includes(query) ||
              item.title
                ?.toLowerCase()
                .includes(query)
          );
      }

      res.writeHead(200, {
        "Content-Type":
          "application/json",
      });

      res.end(
        JSON.stringify({
          success: true,
          transcriptions,
        })
      );

      return;
    }

    // ========================================================
    // HEALTH CHECK
    // ========================================================

    if (
      req.method === "GET" &&
      req.url === "/health"
    ) {
      res.writeHead(200, {
        "Content-Type":
          "application/json",
      });

      res.end(
        JSON.stringify({
          status: "ok",
        })
      );

      return;
    }

    // ========================================================
    // NOT FOUND
    // ========================================================

    res.writeHead(404, {
      "Content-Type":
        "application/json",
    });

    res.end(
      JSON.stringify({
        error: "Not found",
      })
    );
  }
);

// ============================================================
// WEBSOCKET SERVER
// ============================================================

const wss =
  new WebSocketServer({
    server: httpServer,
  });

httpServer.listen(
  PORT,
  () => {
    console.log(
      `HTTP server running on http://localhost:${PORT}`
    );

    console.log(
      `WebSocket server running on ws://localhost:${PORT}`
    );
  }
);

// ============================================================
// WEBSOCKET CONNECTION
// ============================================================

wss.on(
  "connection",
  async (clientSocket) => {
    console.log(
      "Browser connected."
    );

    let deepgramConnection = null;

    // ------------------------------------------------------
    // SERVER-SIDE TRANSCRIPT ACCUMULATOR (single source of truth)
    //
    // Deepgram can emit more than one "is_final: true" Results
    // message that covers the same (or overlapping) audio window,
    // e.g. once when short-pause endpointing fires and again when
    // the model re-finalizes with more context. Comparing the
    // *text* of consecutive finals (the old approach) is fragile:
    // smart_format can change punctuation/casing between the two
    // events, so identical audio can produce non-identical strings.
    //
    // Instead, dedupe using Deepgram's own (start, duration) for
    // the result. That pair identifies the audio window itself, so
    // it will never collide for genuinely new speech, and will
    // always collide for a re-sent final of the same window.
    //
    // This accumulator is also the ONLY thing we save on stop -
    // we never trust client-supplied transcript text - so what
    // gets displayed and what gets saved can never drift apart.
    // ------------------------------------------------------
    const seenFinalWindows = new Set();
    let finalizedParts = [];
    // Guards against a stray double-send of "save-transcription"
    // (double-click on Stop, client retry, etc.) creating two
    // saved entries for one recording session.
    let hasSavedThisSession = false;

    try {
      // ------------------------------------------------------
      // Connect to Deepgram
      // ------------------------------------------------------

      deepgramConnection =
        await deepgram.listen.v1.connect(
          {
            model: "nova-3",
            language: "en-US",
            encoding: "linear16",
            sample_rate: 16000,
            channels: 1,
            interim_results: true,
            smart_format: true,
            punctuate: true,
          }
        );

      // ------------------------------------------------------
      // Deepgram opened
      // ------------------------------------------------------

      deepgramConnection.on(
        "open",
        () => {
          console.log(
            "Deepgram connection opened."
          );

          if (
            clientSocket.readyState ===
            WebSocket.OPEN
          ) {
            clientSocket.send(
              JSON.stringify({
                type: "ready",
              })
            );
          }
        }
      );

      // ------------------------------------------------------
      // Deepgram messages
      // ------------------------------------------------------

      deepgramConnection.on(
        "message",
        (data) => {
          if (
            data.type !==
            "Results"
          ) {
            return;
          }

          const transcript =
            data.channel
              ?.alternatives?.[0]
              ?.transcript || "";

          if (!transcript.trim()) {
            return;
          }

          const isFinal =
            data.is_final === true;

          console.log(
            "Transcript (" +
              (isFinal ? "FINAL" : "INTERIM") +
              "):",
            transcript
          );

          // --------------------------------------------------
          // Interim results: just forward for live display.
          // Nothing is accumulated or saved from these.
          // --------------------------------------------------

          if (!isFinal) {
            if (
              clientSocket.readyState ===
              WebSocket.OPEN
            ) {
              clientSocket.send(
                JSON.stringify({
                  type: "transcript",
                  transcript,
                  isFinal: false,
                })
              );
            }

            return;
          }

          // --------------------------------------------------
          // Final result: dedupe by audio window, not text,
          // then append EXACTLY ONCE to the server-side
          // accumulator that both the live view and the save
          // will use.
          // --------------------------------------------------

          const windowKey =
            String(data.start ?? "") +
            "_" +
            String(data.duration ?? "");

          if (seenFinalWindows.has(windowKey)) {
            console.log(
              "Duplicate final window ignored:",
              windowKey,
              transcript
            );

            return;
          }

          seenFinalWindows.add(windowKey);
          finalizedParts.push(transcript);

          const fullTranscript =
            finalizedParts.join(" ");

          if (
            clientSocket.readyState ===
            WebSocket.OPEN
          ) {
            clientSocket.send(
              JSON.stringify({
                type: "transcript",
                transcript: fullTranscript,
                isFinal: true,
              })
            );
          }
        }
      );

      // ------------------------------------------------------
      // Deepgram error
      // ------------------------------------------------------

      deepgramConnection.on(
        "error",
        (error) => {
          console.error(
            "Deepgram error:",
            error
          );

          if (
            clientSocket.readyState ===
            WebSocket.OPEN
          ) {
            clientSocket.send(
              JSON.stringify({
                type: "error",
                message:
                  "Deepgram connection error",
              })
            );
          }
        }
      );

      // ------------------------------------------------------
      // Deepgram closed
      // ------------------------------------------------------

      deepgramConnection.on(
        "close",
        () => {
          console.log(
            "Deepgram connection closed."
          );

          if (
            clientSocket.readyState ===
            WebSocket.OPEN
          ) {
            clientSocket.send(
              JSON.stringify({
                type: "closed",
              })
            );
          }
        }
      );

      // ------------------------------------------------------
      // Open Deepgram connection
      // ------------------------------------------------------

      deepgramConnection.connect();

      await deepgramConnection.waitForOpen();

      console.log(
        "Deepgram WebSocket is OPEN."
      );

      // ======================================================
      // BROWSER MESSAGES
      // ======================================================

      clientSocket.on(
        "message",
        (data, isBinary) => {
          // --------------------------------------------------
          // Binary = PCM audio
          // --------------------------------------------------

          if (isBinary) {
            if (!deepgramConnection) {
              console.log(
                "No Deepgram connection!"
              );

              return;
            }

            try {
              deepgramConnection.sendMedia(
                data
              );

              console.log(
                "Audio forwarded to Deepgram."
              );
            } catch (error) {
              console.error(
                "Error sending audio to Deepgram:",
                error
              );
            }

            return;
          }

          // --------------------------------------------------
          // JSON message
          // --------------------------------------------------

          let message;

          try {
            message = JSON.parse(
              data.toString()
            );
          } catch (error) {
            console.error(
              "JSON parsing error:",
              error
            );

            return;
          }

          // --------------------------------------------------
          // RESUME (after a dropped-connection reconnect)
          //
          // A fresh browser->server socket means a fresh Deepgram
          // session and an empty accumulator here. If the client
          // is reconnecting mid-recording, it sends back the text
          // it already had so we don't lose it or start the saved
          // transcript over from nothing - new finals are appended
          // after this seed.
          // --------------------------------------------------

          if (
            message.type === "resume"
          ) {
            if (
              finalizedParts.length === 0 &&
              typeof message.transcript ===
                "string" &&
              message.transcript.trim()
            ) {
              finalizedParts = [
                message.transcript.trim(),
              ];

              console.log(
                "Resumed session with prior transcript."
              );
            }

            return;
          }

          // --------------------------------------------------
          // GET TRANSCRIPTIONS
          // --------------------------------------------------

          if (
            message.type ===
            "get-transcriptions"
          ) {
            const transcriptions =
              getTranscriptions();

            console.log(
              "Sending transcription history:",
              transcriptions.length
            );

            if (
              clientSocket.readyState ===
              WebSocket.OPEN
            ) {
              clientSocket.send(
                JSON.stringify({
                  type:
                    "transcription-history",
                  transcriptions,
                })
              );
            }

            return;
          }

          // --------------------------------------------------
          // SAVE TRANSCRIPTION
          // --------------------------------------------------

          if (
            message.type ===
            "save-transcription"
          ) {
            console.log(
              "SAVE REQUEST RECEIVED"
            );

            // Ignore whatever text the client thinks the
            // transcript is - use the server's own accumulated
            // finals. This is the same value that was streamed
            // to the client for live display, so there is one
            // single source of truth and no chance of a
            // client-side accumulation bug causing a double save.
            if (hasSavedThisSession) {
              console.log(
                "Already saved this session - ignoring repeat save request."
              );

              return;
            }

            const finalText =
              finalizedParts
                .join(" ")
                .trim();

            if (finalText) {
              hasSavedThisSession = true;

              const entry =
                saveTranscription(finalText);

              console.log(
                "SAVE COMPLETE"
              );

              if (
                clientSocket.readyState ===
                WebSocket.OPEN
              ) {
                clientSocket.send(
                  JSON.stringify({
                    type:
                      "transcription-saved",
                    transcription:
                      entry,
                  })
                );
              }

              // ------------------------------------------
              // AI SUMMARY (fire-and-forget)
              //
              // Don't make the user wait on this - respond
              // with the save immediately above, then generate
              // the summary in the background and push it down
              // over the same socket when it's ready. The
              // entry is also updated on disk so it's there
              // next time the history loads, even if the
              // socket is long gone by the time it finishes.
              // ------------------------------------------

              generateSummary(finalText)
                .then((summary) => {
                  if (!summary) {
                    return;
                  }

                  const updated =
                    updateTranscription(
                      entry.id,
                      { summary }
                    );

                  if (
                    updated &&
                    clientSocket.readyState ===
                      WebSocket.OPEN
                  ) {
                    clientSocket.send(
                      JSON.stringify({
                        type:
                          "transcription-summary",
                        id: entry.id,
                        summary,
                      })
                    );
                  }
                })
                .catch((error) => {
                  console.error(
                    "Summary pipeline error:",
                    error
                  );
                });
            } else {
              console.log(
                "Empty transcription - not saving."
              );
            }

            return;
          }
        }
      );

      // ======================================================
      // BROWSER DISCONNECTED
      // ======================================================

      clientSocket.on(
        "close",
        () => {
          console.log(
            "Browser disconnected."
          );

          try {
            if (
              deepgramConnection
            ) {
              deepgramConnection.sendCloseStream();
            }
          } catch (error) {
            console.error(
              "Error closing Deepgram connection:",
              error
            );
          }
        }
      );

      // ======================================================
      // BROWSER ERROR
      // ======================================================

      clientSocket.on(
        "error",
        (error) => {
          console.error(
            "Browser WebSocket error:",
            error
          );
        }
      );
    } catch (error) {
      console.error(
        "Failed to create Deepgram connection:"
      );

      console.error(error);

      if (
        clientSocket.readyState ===
        WebSocket.OPEN
      ) {
        clientSocket.send(
          JSON.stringify({
            type: "error",
            message:
              "Could not connect to Deepgram",
          })
        );

        clientSocket.close();
      }
    }
  }
);