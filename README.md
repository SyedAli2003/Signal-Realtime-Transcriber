# Signal — Real-Time Audio Transcriber

A real-time audio transcription web application built with **Next.js, React, Node.js, WebSockets, and the Deepgram API**.

The application captures microphone audio in the browser, streams the audio to a Node.js backend over WebSockets, sends the audio to Deepgram's real-time Speech-to-Text API, and displays the transcription live as the user speaks.

After a recording is stopped, the finalized transcription is saved and can be searched, edited, copied, downloaded, or deleted. The application can also generate an AI-powered summary of completed transcriptions.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [How It Works](#how-it-works)
  - [1. Audio Capture](#1-audio-capture)
  - [2. Browser-to-Backend Streaming](#2-browser-to-backend-streaming)
  - [3. Backend-to-Deepgram Streaming](#3-backend-to-deepgram-streaming)
  - [4. Live Transcription](#4-live-transcription)
- [Transcript Deduplication](#transcript-deduplication)
- [Saving Transcriptions](#saving-transcriptions)
- [AI-Powered Summaries](#ai-powered-summaries)
- [Transcription Management](#transcription-management)
- [Connection Recovery](#connection-recovery)
- [User Interface](#user-interface)
- [Why WebSockets?](#why-websockets)
- [Why Keep Deepgram on the Backend?](#why-keep-deepgram-on-the-backend)
- [Data Storage](#data-storage)
- [Setup](#setup)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Variables](#environment-variables)
  - [Running the Application](#running-the-application)
- [Typical Usage](#typical-usage)
- [Assumptions](#assumptions)
- [Error Handling](#error-handling)
- [Future Improvements](#future-improvements)
- [Project Structure](#project-structure)
- [AI Usage](#ai-usage)
- [Conclusion](#conclusion)
---

## Features

### Core Features

* Real-time microphone transcription
* Live/interim captions while speaking
* Finalized transcription results
* Start / Stop recording controls
* WebSocket-based real-time communication
* Deepgram Nova-3 Speech-to-Text
* English-language transcription
* Smart formatting
* Automatic punctuation
* Persistent transcription history
* Backend-side transcript saving

### Additional Features

* AI-powered transcription summaries
* Editable transcription titles and text
* Search through saved transcriptions
* Delete saved transcriptions
* Copy transcripts to clipboard
* Download individual transcripts as `.txt`
* Export all transcription history as `.json`
* Automatic titles for saved transcripts
* Recording timer
* Live audio visualizer
* Automatic WebSocket reconnection
* Microphone noise suppression
* Echo cancellation
* Automatic gain control
* Modern responsive user interface

---

# Tech Stack

### Frontend

* Next.js
* React
* JavaScript
* Web Audio API
* AudioWorklet API
* WebSockets
* CSS Modules

### Backend

* Node.js
* WebSocket (`ws`)
* Deepgram JavaScript SDK
* HTTP server
* JSON file-based storage

### APIs

* Deepgram Real-Time Speech-to-Text API
* Deepgram Text Intelligence API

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
```

---

# How It Works

## 1. Audio Capture

When the user presses **Start**, the browser requests access to the user's microphone.

The application uses the Web Audio API and an AudioWorklet to process the microphone input.

The captured audio is converted into PCM audio data suitable for streaming transcription.

Audio processing also enables browser-level microphone features such as:

* Noise suppression
* Echo cancellation
* Automatic gain control

---

## 2. Browser-to-Backend Streaming

The processed audio is sent from the browser to the Node.js backend through a persistent WebSocket connection.

This avoids repeatedly creating HTTP requests and allows audio to be streamed continuously while the user is speaking.

```text
Microphone
    ↓
AudioWorklet
    ↓
PCM Audio
    ↓
WebSocket
    ↓
Node.js Backend
```

---

## 3. Backend-to-Deepgram Streaming

The Node.js backend maintains a separate WebSocket connection to Deepgram.

Audio received from the browser is forwarded to Deepgram's real-time transcription service.

The Deepgram connection uses the Nova-3 model with settings including:

* English language
* Interim results
* Smart formatting
* Punctuation
* Endpointing
* VAD events

---

## 4. Live Transcription

Deepgram produces both interim and final transcription results.

Interim results are temporary predictions that can change as more audio is received.

These are displayed as live captions while the user speaks.

Final results are accumulated by the backend and become part of the finalized transcript.

```text
User speaks
     ↓
Audio streamed to Deepgram
     ↓
Interim result
     ↓
Live caption displayed
     ↓
More audio received
     ↓
Final result
     ↓
Added to finalized transcript
```

---

# Transcript Deduplication

Streaming speech-to-text systems may produce multiple results covering overlapping portions of the audio stream.

Simply comparing the text of consecutive results is not always sufficient to prevent duplicated content.

To address this, the backend uses the timing information provided by Deepgram for finalized results.

The server tracks the audio window associated with finalized results and only appends a final result when it has not already been processed.

This allows the backend to maintain a single finalized transcript and prevents repeated phrases from appearing multiple times.

The server-side transcript is treated as the source of truth rather than independently accumulating finalized results on the browser.

---

# Saving Transcriptions

When the user presses **Stop**, the recording session is finalized.

The backend saves the completed transcript to:

```text
transcriptions.json
```

Each saved transcription can contain:

* Unique ID
* Creation timestamp
* Title
* Transcript
* AI-generated summary

The backend also prevents duplicate save operations for the same recording session.

Empty transcription sessions are not saved.

---

# AI-Powered Summaries

After a transcription has been saved, the application can generate an AI-powered summary.

The summary is generated using Deepgram's Text Intelligence API.

Summary generation is performed asynchronously after the transcription has already been saved.

This means the user does not need to wait for the AI summary before the main transcription is available.

Once the summary is generated:

1. The saved transcription is updated.
2. The summary is stored with the transcription.
3. The summary is sent to the browser over the WebSocket connection.
4. The UI displays the summary with the corresponding transcription.

Very short transcripts can be skipped because generating a summary for extremely small amounts of text provides little value.

---

# Transcription Management

Saved transcriptions can be managed directly from the application.

### Search

Users can search through previously saved transcription sessions.

### Edit

Users can edit both:

* The transcription title
* The transcription text

This allows users to correct mistakes produced during automatic transcription.

### Delete

Saved transcriptions can be permanently deleted.

### Copy

The transcript can be copied to the clipboard for use elsewhere.

### Download

Individual transcripts can be downloaded as `.txt` files.

### Export

The complete transcription history can be exported as a `.json` file.

---

# Connection Recovery

The application includes handling for unexpected WebSocket disconnections.

If the browser-to-backend WebSocket connection is lost while recording, the frontend attempts to reconnect automatically.

The reconnection process uses multiple attempts with increasing delays.

When reconnecting, the existing transcript state can be sent to the new backend session so that previously captured transcription data is not immediately lost.

---

# User Interface

The interface was designed around the main real-time transcription workflow.

The application provides:

* Recording controls
* Recording timer
* Live caption area
* Audio visualization
* Saved transcription history
* Search functionality
* Editing controls
* AI summaries
* Transcript actions such as copy, download, and delete

The UI was designed to provide a modern and focused transcription experience while keeping the real-time captioning area prominent.

---

# Why WebSockets?

Real-time transcription requires continuous communication in both directions.

The browser needs to continuously send audio data to the backend, while the backend needs to continuously send transcription results back to the browser.

A WebSocket connection is well suited for this because it provides a persistent, bidirectional communication channel.

The resulting flow is:

```text
Browser
   │
   │ Audio
   ▼
Node.js
   │
   │ Audio
   ▼
Deepgram
   │
   │ Transcription
   ▼
Node.js
   │
   │ Results
   ▼
Browser
```

---

# Why Keep Deepgram on the Backend?

The Deepgram API key is kept on the server rather than being exposed to the browser.

The browser only communicates with the application's WebSocket server.

The backend is responsible for communicating with Deepgram.

This prevents the API key from being included in frontend JavaScript or directly exposed to users.

---

# Data Storage

The current implementation uses a local JSON file for persistent transcription storage:

```text
transcriptions.json
```

This approach was chosen because the assignment is designed as a relatively small application and does not require a database for its core functionality.

For a production deployment, this could be replaced with a database such as PostgreSQL, MongoDB, or another persistent storage system.

---

# Setup

## Prerequisites

* Node.js 18 or newer
* npm
* A Deepgram API key
* A browser with microphone support
* Internet connection

---

## Installation

Clone the repository:

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
```

Enter the project directory:

```bash
cd realtime-transcriber
```

Install the dependencies:

```bash
npm install
```

---

# Environment Variables

Create a `.env.local` file in the project root:

```env
DEEPGRAM_API_KEY=your_deepgram_api_key
```

Replace the placeholder value with the Deepgram API key provided for the assignment.

The API key is used by the backend and is not directly exposed to the browser.

---

# Running the Application

The application consists of two processes: the Next.js frontend and the Node.js WebSocket backend.

## 1. Start the Backend

Open a terminal in the project directory and run:

```bash
node server.js
```

The WebSocket server will run on:

```text
ws://localhost:3001
```

---

## 2. Start the Frontend

Open a second terminal in the same project directory and run:

```bash
npm run dev
```

The Next.js development server will normally be available at:

```text
http://localhost:3000
```

Open the address in a browser.

Allow microphone access when prompted.

---

# Typical Usage

1. Open the application.
2. Press **Start**.
3. Allow microphone access.
4. Begin speaking.
5. View the live transcription as you speak.
6. Press **Stop** when finished.
7. The finalized transcription is saved.
8. An AI summary is generated in the background when applicable.
9. Use the saved transcription controls to:

   * Edit
   * Search
   * Copy
   * Download
   * Delete
10. Export the complete transcription history when required.

---

# Assumptions

The following assumptions were made while designing the application:

* The primary use case is English-language transcription.
* The user has a functioning microphone.
* The browser has permission to access the microphone.
* An active internet connection is required because transcription is performed using Deepgram.
* The application is primarily intended for local development and demonstration.
* Transcriptions are stored locally in a JSON file rather than a database.
* The current implementation is designed primarily for a single-user environment.
* The Deepgram API key is available to the backend through an environment variable.
* The application does not currently provide authentication or user accounts.

---

# Error Handling

The application handles several common failure scenarios, including:

* Microphone permission failures
* Audio initialization failures
* Browser WebSocket errors
* Backend WebSocket errors
* Deepgram connection errors
* Unexpected WebSocket disconnections
* Reconnection attempts
* Failed transcription updates
* Invalid transcription update requests
* Failed deletion requests
* Failed AI summary generation

The application also avoids saving empty transcription sessions.

---

# Future Improvements

Possible improvements for a production version include:

* Database-backed persistent storage
* User authentication
* Multi-user support
* User-specific transcription history
* Cloud deployment
* HTTPS / secure WebSockets
* Object storage for recorded audio
* Additional language support
* Speaker diarization
* Improved session recovery
* Background job processing for AI summaries
* Rate limiting
* API usage monitoring
* More advanced transcript organization
* Sharing transcripts with other users

---

# Project Structure

A simplified project structure is:

```text
realtime-transcriber/
│
├── app/
│   ├── page.js
│   ├── page.module.css
│   └── ...
│
├── public/
│   └── pcm-processor.js
│
├── server.js
├── transcriptions.json
├── package.json
├── package-lock.json
├── README.md
└── .env.local
```

---

# AI Usage

AI tools were used as a development assistant during the implementation of this project.

They were used for purposes including:

* Understanding unfamiliar APIs and technologies
* Debugging implementation issues
* Discussing application architecture
* Investigating WebSocket and real-time communication issues
* Improving implementation details
* Reviewing potential edge cases

The implementation was reviewed, tested, and adapted specifically for the requirements of this assignment.

---

# Conclusion

Signal was designed to go beyond basic speech-to-text by combining real-time transcription with persistent transcript management and AI-powered summaries.

The primary design goal was to provide a responsive real-time captioning experience while keeping the architecture simple enough to develop and maintain within the scope of the assignment.
