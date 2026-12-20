import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import type { LiveServerMessage } from '@google/genai';
import { resolveHelyumeModel, resolveThinkingPreset } from './src/lib/models.ts';
import {
  formatFriendlyApiError,
  sanitizeChatTurns,
  type SseEvent,
} from './src/lib/research.ts';
import {
  connectHelyumeLiveSession,
  generateCommunityAiAnswer,
  generateConversationTitle,
  inspectPassiveGameFrame,
  isDailyQuotaExhaustedError,
  isQuotaExhaustedError,
  planNextDesktopActions,
  planPcDeepScanStep,
  runHelyumeLiveTurn,
  runHelyumeResearchStream,
  summarizeGameplaySession,
  synthesizeDesktopSpeechWav,
} from './server/gemini.ts';
import type {
  DesktopChecklistItem,
  PcEngineMode,
  PcScanProfile,
} from './src/lib/pcControl.ts';
import {
  createOtpChallenge,
  EmailProviderNotConfiguredError,
  isEmailDeliveryConfigured,
  sendVerificationCodeEmail,
  verifyOtpChallenge,
} from './server/otp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'rj-helyume' });
  });

  app.post('/api/chat/title', async (req: Request, res: Response) => {
    const body = req.body as { prompt?: unknown };
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';

    if (prompt.length === 0) {
      res.status(400).json({ error: 'Başlık üretmek için bir mesaj göndermelisiniz.' });
      return;
    }

    try {
      const title = await generateConversationTitle({ prompt });
      res.json({ title });
    } catch (error) {
      res.status(500).json({ error: formatFriendlyApiError(error) });
    }
  });

  app.post('/api/pc-control/step', async (req: Request, res: Response) => {
    const body = req.body as {
      instruction?: unknown;
      screenshotBase64?: unknown;
      aiScreenshotBase64?: unknown;
      screenWidth?: unknown;
      screenHeight?: unknown;
      cursorX?: unknown;
      cursorY?: unknown;
      screenDiffPct?: unknown;
      executedSteps?: unknown;
      verifyCompletion?: unknown;
      currentChecklist?: unknown;
      stuckHint?: unknown;
      scratchpad?: unknown;
      history?: unknown;
      engineMode?: unknown;
      thinkingPreset?: unknown;
      scanProfile?: unknown;
      gameAssetsSummary?: unknown;
      openWindows?: unknown;
    };

    const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
    const screenshotBase64 =
      typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
    const aiScreenshotBase64 =
      typeof body?.aiScreenshotBase64 === 'string' ? body.aiScreenshotBase64.trim() : '';
    const engineMode: PcEngineMode = body?.engineMode === 'fast' ? 'fast' : 'smart';
    const thinkingPreset =
      body?.thinkingPreset !== undefined ? resolveThinkingPreset(body.thinkingPreset) : undefined;

    if (instruction.length < 2) {
      res
        .status(400)
        .json({ error: 'Lütfen ana bilgisayarınızda yapılmasını istediğiniz görevi yazın.' });
      return;
    }

    if ((!screenshotBase64 || screenshotBase64.length < 32) && (!aiScreenshotBase64 || aiScreenshotBase64.length < 32)) {
      res
        .status(400)
        .json({ error: 'Ana bilgisayarın canlı ekran görüntüsü (screenshotBase64) gerekli.' });
      return;
    }

    try {
      const history = Array.isArray(body.history)
        ? body.history.filter((item): item is string => typeof item === 'string').slice(-18)
        : [];
      const currentChecklist = Array.isArray(body.currentChecklist)
        ? (body.currentChecklist as DesktopChecklistItem[])
        : [];
      const openWindows = Array.isArray(body.openWindows)
        ? body.openWindows.filter((w): w is string => typeof w === 'string').slice(0, 20)
        : [];
      const scanProfile =
        body.scanProfile && typeof body.scanProfile === 'object'
          ? (body.scanProfile as PcScanProfile)
          : null;

      const gameAssetsSummary =
        typeof body.gameAssetsSummary === 'string'
          ? body.gameAssetsSummary.trim().slice(0, 4500)
          : undefined;

      const result = await planNextDesktopActions({
        instruction,
        screenshotBase64: screenshotBase64 || aiScreenshotBase64,
        aiScreenshotBase64: aiScreenshotBase64 || undefined,
        screenWidth: Number(body.screenWidth) || 1920,
        screenHeight: Number(body.screenHeight) || 1080,
        cursorX: typeof body.cursorX === 'number' ? body.cursorX : undefined,
        cursorY: typeof body.cursorY === 'number' ? body.cursorY : undefined,
        screenDiffPct:
          typeof body.screenDiffPct === 'number' ? body.screenDiffPct : undefined,
        executedSteps: Number(body.executedSteps) || 0,
        verifyCompletion: Boolean(body.verifyCompletion),
        currentChecklist,
        stuckHint: typeof body.stuckHint === 'string' ? body.stuckHint : undefined,
        scratchpad: typeof body.scratchpad === 'string' ? body.scratchpad : undefined,
        history,
        engineMode,
        thinkingPreset,
        scanProfile,
        gameAssetsSummary,
        openWindows,
      });

      res.json({
        action: result.actions[0],
        actions: result.actions,
        understoodGoal: result.understoodGoal,
        observation: result.observation,
        thought: result.thought,
        scratchpad: result.scratchpad,
        captureSnapshots: result.captureSnapshots,
        checklist: result.checklist,
        completedChecklistCount: result.completedChecklistCount,
        needsVerificationPass: result.needsVerificationPass,
        engine: result.engine,
        latencyMs: result.latencyMs,
      });
    } catch (error) {
      const isQuota = isQuotaExhaustedError(error);
      res.status(isQuota ? 429 : 500).json({
        error: formatFriendlyApiError(error),
        retryable: isQuota,
        isDailyQuota: isDailyQuotaExhaustedError(error),
      });
    }
  });

  app.post('/api/pc-control/scan', async (req: Request, res: Response) => {
    const body = req.body as {
      screenshotBase64?: unknown;
      aiScreenshotBase64?: unknown;
      screenWidth?: unknown;
      screenHeight?: unknown;
      openWindows?: unknown;
      visitedWindows?: unknown;
      scanProfile?: unknown;
      inspectedLabels?: unknown;
      turn?: unknown;
      thinkingPreset?: unknown;
    };

    const screenshotBase64 =
      typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
    const aiScreenshotBase64 =
      typeof body?.aiScreenshotBase64 === 'string' ? body.aiScreenshotBase64.trim() : '';

    if (
      (!screenshotBase64 || screenshotBase64.length < 32) &&
      (!aiScreenshotBase64 || aiScreenshotBase64.length < 32)
    ) {
      res
        .status(400)
        .json({ error: 'Tarama için canlı ekran görüntüsü (screenshotBase64) gerekli.' });
      return;
    }

    try {
      const openWindows = Array.isArray(body.openWindows)
        ? body.openWindows.filter((w): w is string => typeof w === 'string').slice(0, 20)
        : [];
      const visitedWindows = Array.isArray(body.visitedWindows)
        ? body.visitedWindows.filter((w): w is string => typeof w === 'string').slice(0, 24)
        : [];
      const inspectedLabels = Array.isArray(body.inspectedLabels)
        ? body.inspectedLabels.filter((s): s is string => typeof s === 'string').slice(0, 20)
        : [];
      const scanProfile =
        body.scanProfile && typeof body.scanProfile === 'object'
          ? (body.scanProfile as PcScanProfile)
          : null;
      const thinkingPreset = resolveThinkingPreset(body.thinkingPreset);

      const result = await planPcDeepScanStep({
        screenshotBase64: screenshotBase64 || aiScreenshotBase64,
        aiScreenshotBase64: aiScreenshotBase64 || undefined,
        screenWidth: Number(body.screenWidth) || 1920,
        screenHeight: Number(body.screenHeight) || 1080,
        openWindows,
        visitedWindows,
        scanProfile,
        inspectedLabels,
        turn: Number(body.turn) || 1,
        thinkingPreset,
      });

      res.json(result);
    } catch (error) {
      const isQuota = isQuotaExhaustedError(error);
      res.status(isQuota ? 429 : 500).json({
        error: formatFriendlyApiError(error),
        retryable: isQuota,
        isDailyQuota: isDailyQuotaExhaustedError(error),
      });
    }
  });

  app.post('/api/pc-control/game-scan', async (req: Request, res: Response) => {
    const body = req.body as {
      screenshotBase64?: unknown;
      gameName?: unknown;
      knownAssetNames?: unknown;
      thinkingPreset?: unknown;
    };
    const screenshotBase64 =
      typeof body?.screenshotBase64 === 'string' ? body.screenshotBase64.trim() : '';
    if (!screenshotBase64 || screenshotBase64.length < 32) {
      res
        .status(400)
        .json({ error: 'Oyun taraması için ekran görüntüsü (screenshotBase64) gerekli.' });
      return;
    }

    try {
      const knownAssetNames = Array.isArray(body.knownAssetNames)
        ? body.knownAssetNames.filter((s): s is string => typeof s === 'string').slice(0, 60)
        : [];
      const gameName = typeof body.gameName === 'string' ? body.gameName.trim().slice(0, 60) : '';
      const thinkingPreset = resolveThinkingPreset(body.thinkingPreset);
      const result = await inspectPassiveGameFrame({
        screenshotBase64,
        gameName,
        knownAssetNames,
        thinkingPreset,
      });
      res.json(result);
    } catch (error) {
      const isQuota = isQuotaExhaustedError(error);
      res.status(isQuota ? 429 : 500).json({
        error: formatFriendlyApiError(error),
        retryable: isQuota,
        isDailyQuota: isDailyQuotaExhaustedError(error),
      });
    }
  });

  app.post('/api/pc-control/video-summary', async (req: Request, res: Response) => {
    const body = req.body as {
      instruction?: unknown;
      gameName?: unknown;
      durationSec?: unknown;
      stepsTaken?: unknown;
      capturedAssetNames?: unknown;
      keyFramesBase64?: unknown;
    };
    const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
    if (!instruction) {
      res.status(400).json({ error: 'Özet için görev bilgisi gerekli.' });
      return;
    }

    try {
      const stepsTaken = Array.isArray(body.stepsTaken)
        ? body.stepsTaken.filter((s): s is string => typeof s === 'string').slice(-30)
        : [];
      const capturedAssetNames = Array.isArray(body.capturedAssetNames)
        ? body.capturedAssetNames.filter((s): s is string => typeof s === 'string').slice(0, 20)
        : [];
      const keyFramesBase64 = Array.isArray(body.keyFramesBase64)
        ? body.keyFramesBase64.filter((s): s is string => typeof s === 'string').slice(0, 6)
        : [];
      const gameName = typeof body.gameName === 'string' ? body.gameName.trim().slice(0, 60) : 'Oyun';
      const durationSec = Number(body.durationSec) || 0;

      const result = await summarizeGameplaySession({
        instruction,
        gameName,
        durationSec,
        stepsTaken,
        capturedAssetNames,
        keyFramesBase64,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: formatFriendlyApiError(error) });
    }
  });

  app.post('/api/pc-control/speak', async (req: Request, res: Response) => {
    const body = req.body as { text?: unknown };
    const text =
      typeof body?.text === 'string' && body.text.trim().length > 0
        ? body.text.trim().slice(0, 140)
        : 'Bitti Efendim!';
    const audioBase64 = await synthesizeDesktopSpeechWav(text);
    res.json({
      text,
      audioBase64,
      mimeType: 'audio/wav',
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = req.body as {
      messages?: unknown;
      model?: string;
      thinkingPreset?: unknown;
    };

    if (!Array.isArray(body?.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'En az bir mesaj göndermelisiniz.' });
      return;
    }

    const validMessages = sanitizeChatTurns(body.messages);

    if (validMessages.length === 0) {
      res.status(400).json({ error: 'Geçerli bir mesaj veya medya içeriği bulunamadı.' });
      return;
    }

    const modelConfig = resolveHelyumeModel(body.model);
    const thinkingPreset = resolveThinkingPreset(body.thinkingPreset);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const emit = (event: SseEvent) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await runHelyumeResearchStream({
        messages: validMessages,
        modelId: modelConfig.id,
        thinkingPreset,
        emit,
        signal: abortController.signal,
      });
    } catch (error) {
      if (!abortController.signal.aborted) {
        emit({ type: 'error', message: formatFriendlyApiError(error) });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/live-turn', async (req: Request, res: Response) => {
    const body = req.body as {
      audioBase64?: string;
      audioMimeType?: string;
      videoFrameBase64?: string;
      textPrompt?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!body?.audioBase64 && !body?.videoFrameBase64 && !body?.textPrompt?.trim()) {
      res.status(400).json({ error: 'Ses, kamera karesi veya metin göndermelisiniz.' });
      return;
    }

    try {
      const result = await runHelyumeLiveTurn({
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined,
        audioMimeType: typeof body.audioMimeType === 'string' ? body.audioMimeType : undefined,
        videoFrameBase64:
          typeof body.videoFrameBase64 === 'string' ? body.videoFrameBase64 : undefined,
        textPrompt: typeof body.textPrompt === 'string' ? body.textPrompt : undefined,
        history: Array.isArray(body.history) ? body.history : undefined,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: formatFriendlyApiError(error) });
    }
  });

  app.post('/api/community/ai-answer', async (req: Request, res: Response) => {
    const body = req.body as { title?: unknown; body?: unknown; category?: unknown };
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const details = typeof body?.body === 'string' ? body.body.trim() : '';
    const category = typeof body?.category === 'string' ? body.category.trim() : 'genel';

    if (title.length < 3 || details.length < 5) {
      res.status(400).json({ error: 'Geçerli bir soru başlığı ve açıklaması göndermelisiniz.' });
      return;
    }

    try {
      const answer = await generateCommunityAiAnswer({
        title,
        body: details,
        category,
      });
      res.json({ answer });
    } catch (error) {
      res.status(500).json({ error: formatFriendlyApiError(error) });
    }
  });

  app.post('/api/auth/send-code', async (req: Request, res: Response) => {
    const body = req.body as { email?: unknown };
    if (!isEmailDeliveryConfigured()) {
      const err = new EmailProviderNotConfiguredError();
      res.status(503).json({ error: err.message, code: err.code });
      return;
    }

    try {
      const challenge = createOtpChallenge(body?.email);
      await sendVerificationCodeEmail({ email: challenge.email, code: challenge.code });
      res.json({
        ok: true,
        email: challenge.email,
        challengeToken: challenge.challengeToken,
        expiresInSeconds: challenge.expiresInSeconds,
      });
    } catch (err) {
      const status = err instanceof EmailProviderNotConfiguredError ? 503 : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Doğrulama kodu gönderilemedi.',
        ...(err instanceof EmailProviderNotConfiguredError ? { code: err.code } : {}),
      });
    }
  });

  app.post('/api/auth/verify-code', (req: Request, res: Response) => {
    const body = req.body as { email?: unknown; code?: unknown; challengeToken?: unknown };
    try {
      const result = verifyOtpChallenge({
        email: body?.email,
        code: body?.code,
        challengeToken: body?.challengeToken,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Doğrulama kodu kontrol edilemedi.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (pathname !== '/live') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (clientWs) => {
    let closed = false;
    let session: Awaited<ReturnType<typeof connectHelyumeLiveSession>> | null = null;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (closed || clientWs.readyState !== WebSocket.OPEN) return;
      clientWs.send(JSON.stringify(payload));
    };

    try {
      session = await connectHelyumeLiveSession({
        onopen: () => {
          sendSafe({ type: 'ready' });
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            sendSafe({ type: 'inputTranscript', text: content.inputTranscription.text });
          }
          if (content?.outputTranscription?.text) {
            sendSafe({ type: 'outputTranscript', text: content.outputTranscription.text });
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              sendSafe({ type: 'audio', data: part.inlineData.data });
            }
          }
          if (content?.interrupted) {
            sendSafe({ type: 'interrupted' });
          }
          if (content?.turnComplete) {
            sendSafe({ type: 'turnComplete' });
          }
        },
        onerror: (err) => {
          sendSafe({ type: 'error', message: formatFriendlyApiError(err) });
        },
        onclose: () => {
          if (!closed) {
            sendSafe({ type: 'closed' });
          }
        },
      });
      sendSafe({ type: 'ready' });
    } catch (err) {
      sendSafe({ type: 'error', message: formatFriendlyApiError(err) });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          audio?: string;
          video?: string;
          text?: string;
        };
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
        if (typeof msg.video === 'string' && msg.video.length > 0) {
          session.sendRealtimeInput({
            video: { data: msg.video, mimeType: 'image/jpeg' },
          });
        }
        if (typeof msg.text === 'string' && msg.text.trim().length > 0) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed websocket frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RJ-Helyume server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RJ-Helyume server:', err);
  process.exit(1);
});
