"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

const BACKEND_URL = "http://localhost:3001";
const WS_URL = "ws://localhost:3001";

// ============================================================
// Spectrogram-style color ramp for the waveform visualizer.
// Interpolates across the same four accent stops used for
// buttons/gradients elsewhere, so the "signal" motif is
// consistent throughout the UI.
// ============================================================

const RAMP_STOPS = ["#4f6df5", "#a855f7", "#ec4899", "#fbbf24"];

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function barColor(index, total) {
  const t = total <= 1 ? 0 : index / (total - 1);
  const segment = t * (RAMP_STOPS.length - 1);
  const i = Math.min(Math.floor(segment), RAMP_STOPS.length - 2);
  const localT = segment - i;

  const [r1, g1, b1] = hexToRgb(RAMP_STOPS[i]);
  const [r2, g2, b2] = hexToRgb(RAMP_STOPS[i + 1]);

  const r = Math.round(r1 + (r2 - r1) * localT);
  const g = Math.round(g1 + (g2 - g1) * localT);
  const b = Math.round(b1 + (b2 - b1) * localT);

  return `rgb(${r}, ${g}, ${b})`;
}

const BAR_COUNT = 28;

export default function Home() {
  const [isRecording, setIsRecording] = useState(false);
  const [status, setStatus] = useState("Not recording");
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [history, setHistory] = useState([]);
  const [recordingTime, setRecordingTime] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const socketRef = useRef(null);
  const audioContextRef = useRef(null);
  const streamRef = useRef(null);
  const sourceRef = useRef(null);
  const processorRef = useRef(null);
  const transcriptRef = useRef("");
  const timerRef = useRef(null);
  const transcriptBoxRef = useRef(null);
  const manualStopRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimeoutRef = useRef(null);

  // ============================================================
  // TIMER
  // ============================================================

  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => {
        setRecordingTime((time) => time + 1);
      }, 1000);
    } else {
      clearInterval(timerRef.current);
    }

    return () => clearInterval(timerRef.current);
  }, [isRecording]);

  // ============================================================
  // AUTO SCROLL
  // ============================================================

  useEffect(() => {
    if (transcriptBoxRef.current) {
      transcriptBoxRef.current.scrollTop =
        transcriptBoxRef.current.scrollHeight;
    }
  }, [transcript, interimTranscript]);

  // ============================================================
  // LOAD HISTORY
  // ============================================================

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/transcriptions`);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();

      if (data.success) {
        setHistory(data.transcriptions || []);
      }
    } catch (error) {
      console.error("Failed to load transcription history:", error);
    }
  };

  // ============================================================
  // FORMAT TIME
  // ============================================================

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return `${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds
    ).padStart(2, "0")}`;
  };

  // ============================================================
  // OPEN SOCKET (used for both the initial connect and any
  // reconnect after a dropped connection)
  // ============================================================

  const MAX_RECONNECT_ATTEMPTS = 3;

  const openSocket = (isReconnect) => {
    const socket = new WebSocket(WS_URL);

    socketRef.current = socket;

    socket.onopen = async () => {
      reconnectAttemptsRef.current = 0;

      if (isReconnect) {
        // Mic + AudioContext are already live from the original
        // session - just tell the (new) backend session what we
        // already have so it can seed its transcript instead of
        // starting over, and resume.
        console.log("Reconnected to backend.");

        socket.send(
          JSON.stringify({
            type: "resume",
            transcript: transcriptRef.current,
          })
        );

        setStatus("Recording");

        return;
      }

      try {
        console.log("Connected to backend");

        const audioContext = new AudioContext({
          sampleRate: 16000,
        });

        audioContextRef.current = audioContext;

        await audioContext.audioWorklet.addModule("/pcm-processor.js");

        const source = audioContext.createMediaStreamSource(
          streamRef.current
        );

        sourceRef.current = source;

        const processor = new AudioWorkletNode(
          audioContext,
          "pcm-processor"
        );

        processorRef.current = processor;

        // ----------------------------------------------------
        // AudioWorklet -> WebSocket
        //
        // Always sends via socketRef.current (not a captured
        // closure variable) so that if we reconnect mid-session,
        // this same running worklet automatically starts feeding
        // the NEW socket without needing to rebuild the whole
        // audio graph.
        // ----------------------------------------------------

        processor.port.onmessage = (event) => {
          if (socketRef.current?.readyState !== WebSocket.OPEN) {
            return;
          }

          const float32Samples = event.data;

          const int16Samples = new Int16Array(float32Samples.length);

          for (let i = 0; i < float32Samples.length; i++) {
            const sample = Math.max(-1, Math.min(1, float32Samples[i]));

            int16Samples[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
          }

          socketRef.current.send(int16Samples.buffer);
        };

        source.connect(processor);

        const silentGain = audioContext.createGain();

        silentGain.gain.value = 0;

        processor.connect(silentGain);
        silentGain.connect(audioContext.destination);

        await audioContext.resume();

        setIsRecording(true);
        setStatus("Recording");
      } catch (error) {
        console.error("Audio setup error:", error);

        setStatus("Audio setup failed");
      }
    };

    // --------------------------------------------------------
    // Messages from backend
    // --------------------------------------------------------

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // ----------------------------------------------------
        // Deepgram ready
        // ----------------------------------------------------

        if (data.type === "ready") {
          console.log("Deepgram is ready.");

          setStatus("Recording");

          return;
        }

        // ----------------------------------------------------
        // History
        // ----------------------------------------------------

        if (data.type === "transcription-history") {
          setHistory(data.transcriptions || []);
          return;
        }

        // ----------------------------------------------------
        // Saved transcription
        // ----------------------------------------------------

        if (data.type === "transcription-saved") {
          const saved = data.transcription;

          if (saved) {
            setHistory((current) => {
              const alreadyExists = current.some(
                (item) => String(item.id) === String(saved.id)
              );

              if (alreadyExists) {
                return current;
              }

              return [...current, saved];
            });
          }

          return;
        }

        // ----------------------------------------------------
        // AI summary arrived (generated async after save)
        // ----------------------------------------------------

        if (data.type === "transcription-summary") {
          setHistory((current) =>
            current.map((item) =>
              String(item.id) === String(data.id)
                ? { ...item, summary: data.summary }
                : item
            )
          );

          return;
        }

        // ----------------------------------------------------
        // LIVE TRANSCRIPT
        // ----------------------------------------------------

        if (data.type === "transcript") {
          const incoming =
            typeof data.transcript === "string" ? data.transcript.trim() : "";

          if (!incoming) {
            return;
          }

          // --------------------------------------------------
          // INTERIM RESULT
          // --------------------------------------------------

          if (!data.isFinal) {
            setInterimTranscript(incoming);
            return;
          }

          // --------------------------------------------------
          // FINAL RESULT
          //
          // The server sends the FULL accumulated transcript
          // (it dedupes Deepgram's finals itself, by audio
          // window rather than text). We just display exactly
          // what it sends - no client-side appending, so there
          // is nothing here that can double anything up.
          // --------------------------------------------------

          setTranscript(incoming);
          transcriptRef.current = incoming;
          setInterimTranscript("");

          return;
        }

        // ----------------------------------------------------
        // Backend error
        // ----------------------------------------------------

        if (data.type === "error") {
          console.error(data.message);
          setStatus("Error");
          return;
        }

        // ----------------------------------------------------
        // Deepgram closed
        // ----------------------------------------------------

        if (data.type === "closed") {
          console.log("Deepgram connection closed.");

          return;
        }
      } catch (error) {
        console.error("Invalid backend message:", error);
      }
    };

    // --------------------------------------------------------
    // WebSocket error
    // --------------------------------------------------------

    socket.onerror = (error) => {
      console.error("WebSocket error:", error);
    };

    // --------------------------------------------------------
    // WebSocket closed
    //
    // If this was a deliberate Stop, do nothing further - that
    // path already tears everything down itself. Otherwise this
    // is a dropped connection (network blip, server restart,
    // etc.) during an active recording: try to reconnect a few
    // times with backoff rather than silently losing the session.
    // --------------------------------------------------------

    socket.onclose = () => {
      console.log("Backend connection closed");

      if (manualStopRef.current) {
        return;
      }

      if (reconnectAttemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
        setStatus(
          "Connection lost - your transcript below is preserved, but recording has stopped. Press Start to begin a new session."
        );

        // Give up cleanly: stop the mic/audio graph so nothing
        // is silently running in the background, but leave the
        // transcript text on screen since it couldn't be saved
        // automatically (the socket is gone).

        if (processorRef.current) {
          processorRef.current.disconnect();
          processorRef.current = null;
        }

        if (sourceRef.current) {
          sourceRef.current.disconnect();
          sourceRef.current = null;
        }

        if (audioContextRef.current) {
          audioContextRef.current.close().catch(() => {});
          audioContextRef.current = null;
        }

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        setIsRecording(false);

        return;
      }

      reconnectAttemptsRef.current += 1;

      setStatus(
        `Reconnecting (attempt ${reconnectAttemptsRef.current}/${MAX_RECONNECT_ATTEMPTS})...`
      );

      const backoffMs = 1000 * reconnectAttemptsRef.current;

      reconnectTimeoutRef.current = setTimeout(() => {
        openSocket(true);
      }, backoffMs);
    };
  };

  // ============================================================
  // START RECORDING
  // ============================================================

  const startRecording = async () => {
    if (isRecording) {
      return;
    }

    try {
      setTranscript("");
      setInterimTranscript("");
      transcriptRef.current = "";
      setRecordingTime(0);
      setStatus("Connecting...");
      manualStopRef.current = false;
      reconnectAttemptsRef.current = 0;

      // --------------------------------------------------------
      // Microphone
      // --------------------------------------------------------

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;

      console.log("Microphone:", stream.getAudioTracks()[0]?.label);

      openSocket(false);
    } catch (error) {
      console.error("Recording error:", error);

      setStatus("Microphone access denied");
    }
  };

  // ============================================================
  // STOP RECORDING
  // ============================================================

  const stopRecording = async () => {
    // A deliberate stop - tell the reconnect logic in onclose
    // not to fire, and cancel any reconnect attempt in flight.
    manualStopRef.current = true;

    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    const finalTranscript = transcriptRef.current.trim();

    // ----------------------------------------------------------
    // Save transcription ONCE.
    //
    // We still send our local transcript along for reference/
    // logging, but the server does NOT use it - it saves its own
    // accumulated transcript, so what gets saved always matches
    // what was actually shown on screen.
    // ----------------------------------------------------------

    if (
      finalTranscript &&
      socketRef.current?.readyState === WebSocket.OPEN
    ) {
      socketRef.current.send(
        JSON.stringify({
          type: "save-transcription",
          transcript: finalTranscript,
        })
      );

      console.log("Transcription sent to backend.");

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    // ----------------------------------------------------------
    // Stop processor
    // ----------------------------------------------------------

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }

    // ----------------------------------------------------------
    // Stop source
    // ----------------------------------------------------------

    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }

    // ----------------------------------------------------------
    // Close audio context
    // ----------------------------------------------------------

    if (audioContextRef.current) {
      try {
        await audioContextRef.current.close();
      } catch (error) {
        console.error("AudioContext close error:", error);
      }

      audioContextRef.current = null;
    }

    // ----------------------------------------------------------
    // Stop microphone
    // ----------------------------------------------------------

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());

      streamRef.current = null;
    }

    // ----------------------------------------------------------
    // Close WebSocket
    // ----------------------------------------------------------

    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }

    setIsRecording(false);
    setStatus("Stopped");
    setInterimTranscript("");
  };

  // ============================================================
  // COPY
  // ============================================================

  const copyTranscript = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      alert("Transcript copied!");
    } catch (error) {
      console.error("Could not copy transcript:", error);
    }
  };

  // ============================================================
  // DOWNLOAD
  // ============================================================

  const downloadTranscript = (text, timestamp) => {
    const blob = new Blob([text], {
      type: "text/plain",
    });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download = `transcription-${new Date(timestamp)
      .toISOString()
      .replace(/[:.]/g, "-")}.txt`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  };

  // ============================================================
  // DELETE TRANSCRIPTION
  // ============================================================

  const deleteTranscript = async (id) => {
    const confirmed = window.confirm(
      "Are you sure you want to delete this transcription?"
    );

    if (!confirmed) {
      return;
    }

    try {
      setDeletingId(id);

      const response = await fetch(
        `${BACKEND_URL}/transcriptions/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || `Delete failed (${response.status})`);
      }

      setHistory((current) =>
        current.filter((item) => String(item.id) !== String(id))
      );
    } catch (error) {
      console.error("Delete transcription error:", error);

      alert(`Could not delete transcription: ${error.message}`);
    } finally {
      setDeletingId(null);
    }
  };

  // ============================================================
  // EDIT TRANSCRIPTION (title + text correction)
  // ============================================================

  const startEditing = (item) => {
    setEditingId(item.id);
    setEditTitle(item.title || "");
    setEditText(item.transcript);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditTitle("");
    setEditText("");
  };

  const saveEdit = async (id) => {
    if (!editText.trim()) {
      alert("Transcript text can't be empty.");
      return;
    }

    try {
      setSavingEdit(true);

      const response = await fetch(
        `${BACKEND_URL}/transcriptions/${encodeURIComponent(id)}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: editTitle.trim(),
            transcript: editText.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || `Update failed (${response.status})`);
      }

      setHistory((current) =>
        current.map((item) =>
          String(item.id) === String(id) ? data.transcription : item
        )
      );

      cancelEditing();
    } catch (error) {
      console.error("Edit transcription error:", error);

      alert(`Could not save changes: ${error.message}`);
    } finally {
      setSavingEdit(false);
    }
  };

  // ============================================================
  // SEARCH / FILTER HISTORY
  // ============================================================

  const filteredHistory = history.filter((item) => {
    const query = searchQuery.trim().toLowerCase();

    if (!query) {
      return true;
    }

    return (
      item.transcript?.toLowerCase().includes(query) ||
      item.title?.toLowerCase().includes(query)
    );
  });

  // ============================================================
  // EXPORT ALL HISTORY
  // ============================================================

  const downloadAllHistory = () => {
    const blob = new Blob([JSON.stringify(history, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `transcriptions-export-${Date.now()}.json`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  };

  // ============================================================
  // STATUS PRESENTATION (label + tone, derived - not stored)
  // ============================================================

  const isReconnecting = isRecording && status.startsWith("Reconnecting");
  const isLive = isRecording && status === "Recording";

  let statusToneClass = styles.statusIdle;
  if (isLive) statusToneClass = styles.statusRecording;
  else if (isReconnecting) statusToneClass = styles.statusWarn;

  // ============================================================
  // UI
  // ============================================================

  return (
    <main className={styles.main}>
      <div className={styles.container}>
        {/* HEADER */}

        <header className={styles.header}>
          <div className={styles.eyebrow}>
            <span className={styles.eyebrowDot} />
            Live transcription
          </div>

          <h1 className={styles.title}>Signal</h1>

          <p className={styles.subtitle}>
            Speak, and watch it become text as you go. Stop, and it&apos;s
            saved below.
          </p>
        </header>

        {/* RECORDING CONTROLS */}

        <section className={styles.controlCard}>
          <div className={styles.visualizerRow} aria-hidden="true">
            {Array.from({ length: BAR_COUNT }).map((_, i) => (
              <span
                key={i}
                className={`${styles.bar} ${isLive ? styles.live : ""}`}
                style={{
                  background: barColor(i, BAR_COUNT),
                  animationDelay: `${(i % 8) * 0.09}s`,
                }}
              />
            ))}
          </div>

          <div className={styles.controlsBottom}>
            <div className={styles.statusBlock}>
              <span className={styles.statusLabel}>Status</span>

              <span className={`${styles.statusValue} ${statusToneClass}`}>
                {isLive && <span className={styles.recDot} aria-hidden="true" />}
                {isLive
                  ? "Recording"
                  : isReconnecting
                  ? status
                  : status}
              </span>
            </div>

            {isRecording && (
              <div className={styles.timer}>{formatTime(recordingTime)}</div>
            )}

            <div className={styles.buttonRow}>
              <button
                onClick={startRecording}
                disabled={isRecording}
                className={styles.btnPrimary}
              >
                Start
              </button>

              <button
                onClick={stopRecording}
                disabled={!isRecording}
                className={styles.btnDanger}
              >
                Stop
              </button>
            </div>
          </div>
        </section>

        {/* LIVE TRANSCRIPT */}

        <section className={styles.transcriptCard}>
          <div className={styles.transcriptHeader}>
            <span className={styles.transcriptLabel}>Transcript</span>

            {transcript && (
              <span className={styles.logCount}>
                {transcript.trim().split(/\s+/).filter(Boolean).length} words
              </span>
            )}
          </div>

          <div ref={transcriptBoxRef} className={styles.transcriptBox}>
            {transcript && <span>{transcript}</span>}

            {interimTranscript && (
              <span className={styles.interimText}> {interimTranscript}</span>
            )}

            {!transcript && !interimTranscript && (
              <span className={styles.emptyState}>
                Press Start and begin speaking — your words will appear here.
              </span>
            )}
          </div>
        </section>

        {/* SESSION LOG (history) */}

        <section>
          <div className={styles.logHeader}>
            <div className={styles.logTitleBlock}>
              <span className={styles.logTitle}>Saved sessions</span>

              {history.length > 0 && (
                <span className={styles.logCount}>
                  {filteredHistory.length}
                  {searchQuery.trim() ? ` of ${history.length}` : ""}{" "}
                  transcription{history.length !== 1 ? "s" : ""}
                </span>
              )}
            </div>

            {history.length > 0 && (
              <div className={styles.logTools}>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sessions..."
                  className={styles.searchInput}
                />

                <button onClick={downloadAllHistory} className={styles.btnGhost}>
                  Export all
                </button>
              </div>
            )}
          </div>

          {history.length === 0 ? (
            <div className={styles.logEmpty}>
              No sessions yet. Start recording to create your first one.
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className={styles.logEmpty}>
              Nothing matches &quot;{searchQuery}&quot;.
            </div>
          ) : (
            <div className={styles.logList}>
              {filteredHistory
                .slice()
                .reverse()
                .map((item) => {
                  const isEditing = editingId === item.id;

                  return (
                    <div key={item.id} className={styles.logItem}>
                      <div className={styles.logItemHeader}>
                        <div className={styles.logMeta}>
                          <span className={styles.logTimecode}>
                            {new Date(item.timestamp).toLocaleString()}
                          </span>
                        </div>

                        {!isEditing && (
                          <div className={styles.logActions}>
                            <button
                              onClick={() => startEditing(item)}
                              className={styles.btnGhost}
                            >
                              Edit
                            </button>

                            <button
                              onClick={() => copyTranscript(item.transcript)}
                              className={styles.btnGhost}
                            >
                              Copy
                            </button>

                            <button
                              onClick={() =>
                                downloadTranscript(
                                  item.transcript,
                                  item.timestamp
                                )
                              }
                              className={styles.btnGhost}
                            >
                              Download
                            </button>

                            <button
                              onClick={() => deleteTranscript(item.id)}
                              disabled={deletingId === item.id}
                              className={styles.btnGhostDanger}
                            >
                              {deletingId === item.id
                                ? "Deleting..."
                                : "Delete"}
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditing ? (
                        <div>
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            placeholder="Title"
                            className={styles.editTitleInput}
                          />

                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={5}
                            className={styles.editTextArea}
                          />

                          <div className={styles.editActions}>
                            <button
                              onClick={() => saveEdit(item.id)}
                              disabled={savingEdit}
                              className={styles.btnPrimary}
                            >
                              {savingEdit ? "Saving..." : "Save"}
                            </button>

                            <button
                              onClick={cancelEditing}
                              disabled={savingEdit}
                              className={styles.btnGhost}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {item.title && (
                            <div className={styles.logItemTitle}>
                              {item.title}
                            </div>
                          )}

                          <div className={styles.logText}>
                            {item.transcript}
                          </div>

                          {item.summary && (
                            <div className={styles.summaryBox}>
                              <span className={styles.summaryLabel}>
                                AI summary
                              </span>
                              {item.summary}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}