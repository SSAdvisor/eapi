# EAPI - YouTube Video Creation API

## Project Overview

EAPI (Enhanced API) is a RESTful API service designed to automate YouTube video creation end-to-end. It integrates with a self-hosted n8n instance to orchestrate a multi-step pipeline: LLM text generation, TTS audio creation, video composition, YouTube metadata generation, and avatar/thumbnail creation.

## Architecture

```
+-------------------------------------------------------------+
|                        EAPI Server                          |
|                    (Node.js / Express)                       |
|                                                             |
|  +----------+  +----------+  +----------+  +----------+    |
|  | /generate |  | /tts     |  | /video   |  | /metadata|    |
|  | -text     |  |          |  |          |  |          |    |
|  +-----+-----+  +-----+----+  +-----+----+  +-----+----+    |
|        |              |              |              |        |
|  +-----+-----+  +-----+----+  +-----+----+  +-----+----+    |
|  | /avatar   |  |/thumbnail|  | /pipeline |  | /status  |    |
|  |           |  |          |  | (full)    |  |          |    |
|  +-----------+  +----------+  +----------+  +----------+    |
|                                                             |
|  +-------------------------------------------------------+  |
|  |              Shared Services Layer                     |  |
|  |  - File Storage (local/S3)  - Job Queue (Bull/Redis)  |  |
|  |  - Webhook Callbacks        - Error Handling           |  |
|  +-------------------------------------------------------+  |
+-------------------------------------------------------------+
         |              |              |              |
    +---------+   +---------+   +---------+   +---------+
    | OpenAI  |   |ElevenLabs|  |Creatomate|   | FLUX/   |
    | GPT API |   | / OpenAI |  |/Shotstack|   |Replicate|
    |         |   |   TTS    |  | /FFmpeg  |   |         |
    +---------+   +---------+   +---------+   +---------+
```

## Pipeline Flow

### Step 1: Text Generation (`POST /api/v1/generate-text`)
- **Input**: LLM prompt, model preference (e.g., `gpt-4o`, `gpt-4o-mini`), optional parameters (temperature, max_tokens)
- **Process**: Sends prompt to configured LLM API (OpenAI by default)
- **Output**: Generated script/text content
- **Storage**: Saves text to `{job_id}/script.txt`

### Step 2: Text-to-Speech (`POST /api/v1/generate-audio`)
- **Input**: Text content (or job_id from Step 1), voice selection, TTS provider preference
- **Process**: Sends text to TTS API
- **Supported Providers**:
  - **ElevenLabs** (recommended for quality) - Multilingual v2/v3, Flash/Turbo models
  - **OpenAI TTS** (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`) - 11 voices, simpler API
- **Output**: Audio file (MP3/WAV)
- **Storage**: Saves audio to `{job_id}/voiceover.mp3`

### Step 3: Video Composition (`POST /api/v1/generate-video`)
- **Input**: Audio file/URL (or job_id), background video URL, optional caption text, style preferences
- **Process**: Composes final video with background + audio + captions overlay
- **Approach Options** (configurable):
  - **Option A - Creatomate API**: Template-based, cloud rendering, supports dynamic text/captions, audio overlay, background video. Best for consistent branded output.
  - **Option B - Shotstack API**: Cloud-based, supports SRT captions, multiple tracks/layers, auto-captioning from audio.
  - **Option C - FFmpeg (self-hosted)**: Full control, uses `ffmpeg` commands for video composition, caption burning via drawtext/subtitles filter. Most cost-effective at scale.
- **Output**: Rendered MP4 video file
- **Storage**: Saves video to `{job_id}/video.mp4`

### Step 4: YouTube Metadata Generation (`POST /api/v1/generate-metadata`)
- **Input**: Script text (or job_id), LLM prompt template for metadata, optional keywords/niche
- **Process**: Sends prompt + script context to LLM to generate:
  - Video title (SEO-optimized)
  - Description (with timestamps, links, hashtags)
  - Tags (comma-separated)
  - Category suggestion
- **Output**: JSON metadata object
- **Storage**: Saves metadata to `{job_id}/metadata.json`

### Step 5: Avatar Image Generation (`POST /api/v1/generate-avatar`)
- **Input**: Avatar prompt/description, style preferences, optional reference image URL
- **Process**: Generates avatar/character image for thumbnail
- **Supported Providers**:
  - **Replicate (FLUX)**: High-quality, supports LoRA fine-tuned models for consistent character
  - **OpenAI DALL-E 3 / GPT Image**: Good quality, simple API
  - **Stability AI**: Cost-effective, multiple model options
- **Output**: Avatar PNG image (1024x1024 or configured size)
- **Storage**: Saves avatar to `{job_id}/avatar.png`

### Step 6: Thumbnail Creation (`POST /api/v1/generate-thumbnail`)
- **Input**: Avatar image URL (or job_id), title text for overlay, style/template preference
- **Process**: Creates YouTube thumbnail (1280x720) compositing:
  - Avatar image placement
  - Title/text overlay with styling
  - Background gradient or branded template
- **Approach Options**:
  - **Creatomate API**: Template-based thumbnail generation with dynamic text + avatar overlay
  - **Sharp/Canvas (self-hosted)**: Node.js image processing with sharp or node-canvas library
  - **Miraflow API**: AI-powered thumbnail generation with reference images
- **Output**: Thumbnail JPEG/PNG (1280x720, YouTube-optimized)
- **Storage**: Saves thumbnail to `{job_id}/thumbnail.jpg`

### Full Pipeline Endpoint (`POST /api/v1/pipeline`)
- **Input**: All parameters for the complete pipeline in one request
- **Process**: Orchestrates Steps 1-6 sequentially, passing outputs between steps
- **Features**:
  - Job ID tracking for status polling
  - Webhook callback on completion
  - Partial results available via status endpoint
  - Configurable to skip/replace any step with pre-existing assets

### Status Endpoint (`GET /api/v1/status/{job_id}`)
- Returns current pipeline status, completed steps, file URLs, and any errors

---

## Technology Stack

| Component | Technology | Purpose |
|-----------|-----------|---------|
| Runtime | Node.js 20+ | API server runtime |
| Framework | Express.js | REST API framework |
| Queue | Bull + Redis | Job queue for async pipeline processing |
| Storage | Local filesystem + S3-compatible | File storage for generated assets |
| Video Processing | FFmpeg (self-hosted) | Video composition, caption burning |
| Image Processing | Sharp | Thumbnail composition, image manipulation |
| Database | PostgreSQL | Job tracking, configuration, logs |
| Container | Docker + Docker Compose | Deployment and service orchestration |
| LLM | OpenAI API | Text generation, metadata generation |
| TTS | ElevenLabs / OpenAI TTS | Text-to-speech audio generation |
| Image Gen | Replicate (FLUX) / OpenAI | Avatar/image generation |
| Video Render | Creatomate / FFmpeg | Video composition with captions |

---

## Project Structure

```
eapi/
|-- docker-compose.yml          # Docker services (api, redis, postgres)
|-- Dockerfile                  # API server container
|-- package.json                # Node.js dependencies
|-- .env.example                # Environment variables template
|-- src/
|   |-- index.js                # Express app entry point
|   |-- config/
|   |   |-- index.js            # Configuration loader
|   |   +-- providers.js        # API provider configurations
|   |-- routes/
|   |   |-- text.js             # /api/v1/generate-text
|   |   |-- audio.js            # /api/v1/generate-audio
|   |   |-- video.js            # /api/v1/generate-video
|   |   |-- metadata.js         # /api/v1/generate-metadata
|   |   |-- avatar.js           # /api/v1/generate-avatar
|   |   |-- thumbnail.js        # /api/v1/generate-thumbnail
|   |   |-- pipeline.js         # /api/v1/pipeline (full flow)
|   |   +-- status.js           # /api/v1/status/:jobId
|   |-- services/
|   |   |-- llm.js              # LLM provider abstraction
|   |   |-- tts.js              # TTS provider abstraction
|   |   |-- videoComposer.js    # Video composition logic
|   |   |-- imageGenerator.js   # Image/avatar generation
|   |   |-- thumbnailCreator.js # Thumbnail composition
|   |   +-- storage.js          # File storage abstraction
|   |-- workers/
|   |   +-- pipelineWorker.js   # Bull queue worker for pipeline jobs
|   |-- middleware/
|   |   |-- auth.js             # API key authentication
|   |   |-- validation.js       # Request validation (Joi/Zod)
|   |   +-- errorHandler.js     # Global error handler
|   +-- utils/
|       |-- ffmpeg.js           # FFmpeg command builders
|       |-- logger.js           # Logging utility (Winston/Pino)
|       +-- helpers.js          # Shared utility functions
|-- templates/
|   |-- prompts/
|   |   |-- script.txt          # Default script generation prompt
|   |   +-- metadata.txt        # Default metadata generation prompt
|   +-- thumbnails/
|       +-- default.json        # Default thumbnail template config
|-- storage/                    # Generated files (mounted volume)
|   +-- jobs/                   # Per-job output directories
|-- tests/
|   |-- unit/                   # Unit tests
|   +-- integration/            # Integration/API tests
+-- docs/
    |-- API.md                  # API documentation
    +-- SETUP.md                # Setup and deployment guide
```

---

## n8n Integration

EAPI is designed to work alongside your self-hosted n8n instance. Integration patterns:

### Webhook Trigger Pattern
n8n workflow triggers EAPI pipeline via HTTP Request node -> EAPI processes asynchronously -> EAPI calls n8n webhook on completion.

### Polling Pattern
n8n triggers EAPI pipeline -> uses Wait node + HTTP Request to poll `/api/v1/status/{job_id}` until complete.

### Individual Step Pattern
n8n orchestrates each step individually using HTTP Request nodes, passing outputs between EAPI endpoints within the n8n workflow. This gives maximum flexibility to add custom logic between steps.

---

## Docker Compose Configuration

```yaml
version: '3.8'

services:
  eapi:
    build: .
    ports:
      - "3100:3100"
    environment:
      - NODE_ENV=production
      - PORT=3100
      - REDIS_URL=redis://redis:6379
      - DATABASE_URL=postgresql://eapi:eapi_pass@postgres:5432/eapi
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - ELEVENLABS_API_KEY=${ELEVENLABS_API_KEY}
      - REPLICATE_API_TOKEN=${REPLICATE_API_TOKEN}
      - CREATOMATE_API_KEY=${CREATOMATE_API_KEY}
      - STORAGE_PATH=/app/storage
      - WEBHOOK_SECRET=${WEBHOOK_SECRET}
    volumes:
      - eapi_storage:/app/storage
    depends_on:
      - redis
      - postgres
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data
    restart: unless-stopped

  postgres:
    image: postgres:16-alpine
    environment:
      - POSTGRES_USER=eapi
      - POSTGRES_PASSWORD=eapi_pass
      - POSTGRES_DB=eapi
    volumes:
      - postgres_data:/var/lib/postgresql/data
    restart: unless-stopped

volumes:
  eapi_storage:
  redis_data:
  postgres_data:
```

---

## API Authentication

All endpoints require an API key passed via header:
```
Authorization: Bearer <EAPI_API_KEY>
```

API keys are stored in the PostgreSQL database and can be managed via admin endpoints.

---

## Development Phases

### Phase 1: Foundation (Week 1-2)
- [ ] Project scaffolding (Express, Docker, database)
- [ ] Configuration system with .env support
- [ ] Authentication middleware
- [ ] Storage service (local filesystem)
- [ ] Job queue setup (Bull + Redis)
- [ ] Status endpoint and job tracking
- [ ] Basic error handling and logging

### Phase 2: Core Pipeline Steps (Week 3-5)
- [ ] LLM service abstraction + text generation endpoint
- [ ] TTS service abstraction + audio generation endpoint (ElevenLabs + OpenAI)
- [ ] Video composition service + endpoint (FFmpeg-based)
- [ ] Metadata generation endpoint
- [ ] Avatar generation endpoint (Replicate FLUX)
- [ ] Thumbnail creation endpoint (Sharp-based)

### Phase 3: Pipeline Orchestration (Week 6-7)
- [ ] Full pipeline endpoint with sequential step execution
- [ ] Pipeline worker for async processing
- [ ] Webhook callback system
- [ ] Inter-step data passing and validation
- [ ] Partial result retrieval

### Phase 4: n8n Integration and Testing (Week 8-9)
- [ ] n8n workflow templates for EAPI integration
- [ ] Webhook trigger and callback workflows
- [ ] Unit tests for all services
- [ ] Integration tests for API endpoints
- [ ] End-to-end pipeline testing

### Phase 5: Polish and Deployment (Week 10)
- [ ] API documentation (OpenAPI/Swagger)
- [ ] Rate limiting and request throttling
- [ ] S3-compatible storage option
- [ ] Health check endpoint
- [ ] Production Docker optimization
- [ ] Deployment guide

---

## Environment Variables

```env
# Server
PORT=3100
NODE_ENV=development
EAPI_API_KEY=your-api-key-here

# Database
DATABASE_URL=postgresql://eapi:eapi_pass@localhost:5432/eapi

# Redis
REDIS_URL=redis://localhost:6379

# OpenAI
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o
OPENAI_TTS_MODEL=tts-1-hd
OPENAI_TTS_VOICE=nova

# ElevenLabs
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
ELEVENLABS_MODEL=eleven_multilingual_v2

# Replicate (FLUX for avatars)
REPLICATE_API_TOKEN=r8_...
REPLICATE_MODEL=black-forest-labs/flux-1.1-pro

# Creatomate (optional - for template-based video)
CREATOMATE_API_KEY=...
CREATOMATE_TEMPLATE_ID=...

# Storage
STORAGE_PATH=./storage
S3_BUCKET=
S3_REGION=
S3_ACCESS_KEY=
S3_SECRET_KEY=

# Webhooks
WEBHOOK_SECRET=your-webhook-secret
DEFAULT_CALLBACK_URL=https://n8n.connectcircuits.com/webhook/eapi-callback

# FFmpeg
FFMPEG_PATH=/usr/bin/ffmpeg
```

---

## Example API Requests

### Full Pipeline Request
```json
POST /api/v1/pipeline
{
  "prompt": "Create a 60-second script about the top 5 productivity tips for remote workers",
  "tts": {
    "provider": "elevenlabs",
    "voice": "rachel"
  },
  "video": {
    "background_url": "https://example.com/background-office.mp4",
    "include_captions": true,
    "caption_style": "modern"
  },
  "metadata": {
    "niche": "productivity",
    "keywords": ["remote work", "productivity", "work from home"]
  },
  "avatar": {
    "prompt": "Professional male presenter, business casual, friendly smile, studio lighting",
    "style": "photorealistic"
  },
  "thumbnail": {
    "title_text": "5 PRODUCTIVITY TIPS",
    "style": "bold"
  },
  "callback_url": "https://n8n.connectcircuits.com/webhook/eapi-complete"
}
```

### Pipeline Status Response
```json
GET /api/v1/status/{job_id}
{
  "job_id": "abc-123-def",
  "status": "completed",
  "progress": 100,
  "steps": {
    "text": { "status": "completed", "file": "/storage/jobs/abc-123-def/script.txt" },
    "audio": { "status": "completed", "file": "/storage/jobs/abc-123-def/voiceover.mp3" },
    "video": { "status": "completed", "file": "/storage/jobs/abc-123-def/video.mp4" },
    "metadata": { "status": "completed", "file": "/storage/jobs/abc-123-def/metadata.json" },
    "avatar": { "status": "completed", "file": "/storage/jobs/abc-123-def/avatar.png" },
    "thumbnail": { "status": "completed", "file": "/storage/jobs/abc-123-def/thumbnail.jpg" }
  },
  "created_at": "2026-02-27T14:30:00Z",
  "completed_at": "2026-02-27T14:33:45Z"
}
```

---

## Future Enhancements

- **YouTube Upload Integration**: Direct upload to YouTube via YouTube Data API v3
- **Batch Processing**: Process multiple videos from a CSV/spreadsheet
- **Template Library**: Pre-built prompt templates for different video niches
- **A/B Thumbnail Testing**: Generate multiple thumbnail variants
- **Analytics Dashboard**: Track generation metrics and API usage
- **Voice Cloning**: Custom voice models via ElevenLabs voice cloning
- **Multi-language Support**: Auto-translate scripts and generate multilingual videos
- **n8n Custom Node**: Dedicated EAPI node for n8n marketplace
