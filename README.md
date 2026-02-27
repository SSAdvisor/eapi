# EAPI - Enhanced API for YouTube Video Creation

> Automated end-to-end YouTube video creation pipeline powered by AI

## Overview

EAPI is a self-hosted RESTful API that automates the entire YouTube video creation workflow. It provides both individual endpoints for each step and a full pipeline endpoint that orchestrates the complete process.

## Pipeline

```
LLM Prompt -> Script Text
      |
      v
Text -> TTS Audio (ElevenLabs / OpenAI)
      |
      v
Audio + Background Video + Captions -> Composed Video
      |
      v
Script -> YouTube Metadata (Title, Description, Tags)
      |
      v
Prompt -> Avatar Image (FLUX / Replicate)
      |
      v
Avatar + Title -> YouTube Thumbnail
```

## Features

- **Modular Pipeline**: Use individual endpoints or the full pipeline
- **Multi-Provider Support**: Swap between OpenAI, ElevenLabs, Replicate, Creatomate, and more
- **Async Processing**: Bull queue with Redis for background job processing
- **n8n Integration**: Webhook callbacks and polling support for n8n workflows
- **Docker-Ready**: Full Docker Compose setup with PostgreSQL and Redis
- **File Management**: Local or S3-compatible storage for all generated assets

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/v1/generate-text` | POST | Generate script text via LLM |
| `/api/v1/generate-audio` | POST | Convert text to speech audio |
| `/api/v1/generate-video` | POST | Compose video with background, audio, captions |
| `/api/v1/generate-metadata` | POST | Generate YouTube metadata via LLM |
| `/api/v1/generate-avatar` | POST | Generate avatar image for thumbnail |
| `/api/v1/generate-thumbnail` | POST | Create YouTube thumbnail |
| `/api/v1/pipeline` | POST | Run full pipeline (all steps) |
| `/api/v1/status/:jobId` | GET | Check job/pipeline status |

## Quick Start

```bash
# Clone the repository
git clone https://github.com/SSAdvisor/eapi.git
cd eapi

# Copy environment variables
cp .env.example .env
# Edit .env with your API keys

# Start with Docker Compose
docker-compose up -d

# API will be available at http://localhost:3100
```

## Tech Stack

- **Runtime**: Node.js 20+ / Express.js
- **Queue**: Bull + Redis
- **Database**: PostgreSQL
- **Video**: FFmpeg / Creatomate
- **TTS**: ElevenLabs / OpenAI
- **LLM**: OpenAI GPT-4o
- **Images**: Replicate FLUX / OpenAI
- **Thumbnails**: Sharp (Node.js)

## Documentation

- [**Project Plan**](./PLAN.md) - Full architecture, pipeline details, and development phases
- [**API Docs**](./docs/API.md) - API endpoint documentation (coming soon)
- [**Setup Guide**](./docs/SETUP.md) - Deployment and configuration guide (coming soon)

## n8n Integration

EAPI is designed to integrate seamlessly with self-hosted n8n instances:

1. **Webhook Pattern**: Trigger pipeline -> receive callback on completion
2. **Polling Pattern**: Trigger pipeline -> poll status endpoint
3. **Step-by-Step**: Call individual endpoints from n8n HTTP Request nodes

Default callback URL: `https://n8n.connectcircuits.com/webhook/eapi-callback`

## License

MIT
