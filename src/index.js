#!/usr/bin/env node

/**
 * EAPI - Enhanced API for YouTube Video Creation
 * Sprint 1: Foundation + Text Generation
 */

// Exit immediately on any error
process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
  process.exit(1);
});

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------
const express = require('express');
const { Bull } = require('bull');
const Redis = require('ioredis');
const zod = require('zod');
const { createLogger, format, transports } = require('winston');
const path = require('path');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const config = {
  port: process.env.PORT || 3100,
  nodeEnv: process.env.NODE_ENV || 'development',
  eapiApiKey: process.env.EAPI_API_KEY,
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  openaiApiKey: process.env.OPENAI_API_KEY,
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o',
  storagePath: process.env.STORAGE_PATH || './storage',
  webhookSecret: process.env.WEBHOOK_SECRET,
  defaultCallbackUrl: process.env.DEFAULT_CALLBACK_URL,
};

// Validate required config
const requiredConfig = ['EAPI_API_KEY', 'REDIS_URL', 'OPENAI_API_KEY'];
const missingConfig = requiredConfig.filter(key => !process.env[key]);
if (missingConfig.length > 0) {
  console.error('Missing required environment variables:', missingConfig.join(', '));
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------
const logger = createLogger({
  level: config.nodeEnv === 'production' ? 'info' : 'debug',
  format: format.combine(
    format.timestamp(),
    format.errors({ stack: true }),
    format.json()
  ),
  transports: [
    new transports.Console({
      format: config.nodeEnv === 'production' 
        ? format.combine(format.timestamp(), format.json())
        : format.combine(format.colorize(), format.simple()),
    }),
  ],
});

// ---------------------------------------------------------------------------
// Validation Schemas (Zod)
// ---------------------------------------------------------------------------
const textGenerationSchema = zod.object({
  prompt: zod.string().min(1, 'Prompt is required'),
  model: zod.string().optional(),
  temperature: zod.number().min(0).max(2).optional(),
  max_tokens: zod.number().min(1).max(4000).optional(),
});

const jobStatusSchema = zod.object({
  job_id: zod.string().min(1, 'Job ID is required'),
});

// ---------------------------------------------------------------------------
// Storage Service
// ---------------------------------------------------------------------------
class StorageService {
  constructor() {
    this.storagePath = config.storagePath;
    this.ensureStorageDir();
  }

  ensureStorageDir() {
    const fs = require('fs');
    const dir = path.resolve(this.storagePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      logger.info(`Created storage directory: ${dir}`);
    }
  }

  async createJobDir() {
    const fs = require('fs');
    const uuid = require('uuid');
    const jobId = uuid.v4();
    const jobDir = path.resolve(this.storagePath, jobId);
    
    fs.mkdirSync(jobDir, { recursive: true });
    logger.debug(`Created job directory: ${jobDir}`);
    
    return { jobId, jobDir };
  }

  async saveTextFile(jobDir, filename, content) {
    const fs = require('fs');
    const filePath = path.resolve(jobDir, filename);
    
    fs.writeFileSync(filePath, content, 'utf8');
    logger.debug(`Saved text file: ${filePath}`);
    
    return filePath;
  }

  async getJobInfo(jobId) {
    const fs = require('fs');
    const jobDir = path.resolve(this.storagePath, jobId);
    
    if (!fs.existsSync(jobDir)) {
      throw new Error(`Job directory not found: ${jobDir}`);
    }

    const stats = fs.statSync(jobDir);
    const files = fs.readdirSync(jobDir);
    
    return {
      jobId,
      jobDir,
      created: stats.birthtime,
      files,
      status: 'completed' // For now, assume completed if directory exists
    };
  }
}

// ---------------------------------------------------------------------------
// OpenAI Service
// ---------------------------------------------------------------------------
class OpenAIService {
  constructor() {
    this.apiKey = config.openaiApiKey;
    this.model = config.openaiModel;
    this.endpoint = 'https://api.openai.com/v1/chat/completions';
  }

  async generateText(prompt, options = {}) {
    const { model = this.model, temperature, max_tokens } = options;
    
    const body = {
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: temperature ?? 0.7,
      max_tokens: max_tokens ?? 2000,
    };

    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'OpenAI-Organization': 'org-...',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    
    if (!data.choices || data.choices.length === 0) {
      throw new Error('No response from OpenAI API');
    }

    return data.choices[0].message.content;
  }
}

// ---------------------------------------------------------------------------
// Job Queue
// ---------------------------------------------------------------------------
const redis = new Redis(config.redisUrl);
const textGenerationQueue = new Bull('text-generation', {
  redis,
  defaultJobOptions: {
    removeOnComplete: 50,
    removeOnFail: 50,
  },
});

// Queue processor
const openAIService = new OpenAIService();
const storageService = new StorageService();

textGenerationQueue.process(async (job) => {
  const { prompt, options } = job.data;
  logger.info(`Processing text generation job: ${job.id}`);

  try {
    // Generate text
    const generatedText = await openAIService.generateText(prompt, options);
    logger.debug('Text generation successful');

    // Create job directory
    const { jobId, jobDir } = await storageService.createJobDir();
    
    // Save text file
    const scriptPath = await storageService.saveTextFile(jobDir, 'script.txt', generatedText);
    
    // Return job result
    return {
      jobId,
      status: 'completed',
      script_path: scriptPath,
      script_content: generatedText,
      created_at: new Date().toISOString(),
    };

  } catch (error) {
    logger.error('Text generation failed:', error.message);
    throw error;
  }
});

textGenerationQueue.on('completed', (job, result) => {
  logger.info(`Text generation job ${job.id} completed successfully`);
});

textGenerationQueue.on('failed', (job, err) => {
  logger.error(`Text generation job ${job.id} failed: ${err.message}`);
});

// ---------------------------------------------------------------------------
// Express App
// ---------------------------------------------------------------------------
const app = express();

// Middleware
app.use(express.json({ limit: '10mb' }));

// Authentication middleware
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.substring(7);
  if (token !== config.eapiApiKey) {
    return res.status(401).json({ error: 'Invalid API key' });
  }

  next();
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// GET /api/v1/generate-text - Start text generation
app.post('/api/v1/generate-text', authenticate, async (req, res) => {
  try {
    // Validate request
    const { prompt, model, temperature, max_tokens } = textGenerationSchema.parse(req.body);
    
    // Create queue job
    const job = await textGenerationQueue.add(
      { prompt, options: { model, temperature, max_tokens } },
      { 
        jobId: `text-gen-${Date.now()}-${Math.random().toString(36).substr(2, 9)}` 
      }
    );
    
    logger.info(`Text generation job created: ${job.id}`);
    
    res.status(202).json({
      job_id: job.id,
      status: 'accepted',
      message: 'Text generation job accepted and queued',
    });

  } catch (error) {
    if (error instanceof zod.ZodError) {
      return res.status(400).json({
        error: 'Validation failed',
        details: error.errors,
      });
    }
    
    logger.error('Text generation request failed:', error.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/v1/status/:jobId - Check job status
app.get('/api/v1/status/:jobId', authenticate, async (req, res) => {
  try {
    const { jobId } = jobStatusSchema.parse(req.params);
    
    // Check queue status first
    const job = await textGenerationQueue.getJob(jobId);
    
    if (job) {
      const jobState = await job.getState();
      
      if (jobState === 'completed') {
        const result = await job.getReturnValue();
        return res.json({
          job_id: jobId,
          status: 'completed',
          progress: 100,
          result: result,
          created_at: job.timestamp,
        });
      }
      
      if (jobState === 'failed') {
        return res.json({
          job_id: jobId,
          status: 'failed',
          progress: 0,
          error: 'Job failed',
          created_at: job.timestamp,
        });
      }
      
      // Job is still pending or active
      return res.json({
        job_id: jobId,
        status: 'processing',
        progress: 0,
        created_at: job.timestamp,
      });
    }
    
    // Job not in queue, check storage
    const jobInfo = await storageService.getJobInfo(jobId);
    
    res.json({
      job_id: jobId,
      status: 'completed',
      progress: 100,
      created_at: jobInfo.created.toISOString(),
      files: jobInfo.files,
      job_dir: jobInfo.jobDir,
    });

  } catch (error) {
    if (error.message.includes('Job directory not found')) {
      return res.status(404).json({ error: 'Job not found' });
    }
    
    logger.error('Status check failed:', error.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/v1/health - Health check
app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Error Handling
// ---------------------------------------------------------------------------
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  logger.error('Unhandled error:', err.stack || err.message);
  
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
const server = app.listen(config.port, () => {
  logger.info(`EAPI server running on port ${config.port}`);
  logger.info(`Node environment: ${config.nodeEnv}`);
  logger.info(`Storage path: ${config.storagePath}`);
});

server.on('error', (error) => {
  logger.error('Server error:', error.message);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});

// Export for testing
module.exports = { app, config, textGenerationQueue, openAIService, storageService };