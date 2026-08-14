# Signal — Real-Time Audio Transcriber

A real-time audio transcription web application built with Next.js, React, Node.js, WebSockets, and the Deepgram API.

The application captures microphone audio in the browser, streams the audio to a Node.js backend over WebSockets, sends the audio to Deepgram's real-time Speech-to-Text API, and displays the transcription live as the user speaks.

After a recording is stopped, the finalized transcription is saved and can be searched, edited, copied, downloaded, or deleted. The application can also generate an AI-powered summary of completed transcriptions.

---

## Features

### Core Features

- Real-time microphone transcription
- Live/interim captions while speaking
- Finalized transcription results
- Start / Stop recording controls
- WebSocket-based real-time communication
- Deepgram Nova-3 Speech-to-Text
- English-language transcription
- Smart formatting
- Automatic punctuation
- Persistent transcription history
- Backend-side transcript saving

### Additional Features

- AI-powered transcription summaries
- Editable transcription titles and text
- Search through saved transcriptions
- Delete saved transcriptions
- Copy transcripts to clipboard
- Download individual transcripts as `.txt`
- Export all transcription history as `.json`
- Automatic titles for saved transcripts
- Recording timer
- Live audio visualizer
- Automatic WebSocket reconnection
- Microphone noise suppression
- Echo cancellation
- Automatic gain control
- Modern responsive user interface

---

## Tech Stack

### Frontend

- Next.js
- React
- JavaScript
- Web Audio API
- AudioWorklet API
- WebSockets
- CSS Modules

### Backend

- Node.js
- WebSocket (`ws`)
- Deepgram JavaScript SDK
- HTTP server
- JSON file-based storage

### APIs

- Deepgram Real-Time Speech-to-Text API
- Deepgram Text Intelligence API

---

# Architecture

The application follows a client-server architecture with WebSockets used for real-time communication.

```text
                        ┌──────────────────────┐
                        │       Browser        │
                        │                      │
                        │      Next.js         │
                        │       React          │
                        │                      │
                        │    Microphone        │
                        │        │             │
                        │        ▼             │
                        │   AudioWorklet       │
                        └────────┬─────────────┘
                                 │
                                 │ PCM Audio
                                 │ WebSocket
                                 ▼
                        ┌──────────────────────┐
                        │      Node.js         │
                        │                      │
                        │  WebSocket Server    │
                        │        │             │
                        └────────┬─────────────┘
                                 │
                                 │ Audio Stream
                                 ▼
                        ┌──────────────────────┐
                        │      Deepgram        │
                        │                      │
                        │      Nova-3          │
                        │    Speech-to-Text    │
                        └────────┬─────────────┘
                                 │
                                 │ Interim / Final
                                 │ Transcription
                                 ▼
                        ┌──────────────────────┐
                        │      Node.js         │
                        │                      │
                        │ Transcript Handling  │
                        │        │             │
                        │        ▼             │
                        │ transcriptions.json  │
                        └────────┬─────────────┘
                                 │
                                 │ WebSocket
                                 ▼
                        ┌──────────────────────┐
                        │       Browser        │
                        │                      │
                        │    Live Captions     │
                        │                      │
                        │   Saved Sessions     │
                        │   Search / Edit      │
                        │   Delete / Export    │
                        └──────────────────────┘

                    After transcription:

                        Transcript
                            │
                            ▼
                    Deepgram Text Intelligence
                            │
                            ▼
                       AI Summary
