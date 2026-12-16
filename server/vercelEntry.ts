/**
 * Vercel serverless function for /api/llm/status, /api/llm/draft and /api/llm/judge.
 * Bundled into api/llm/[action].js by `npm run build:api` (Vercel's Node runtime cannot resolve the
 * extensionless TypeScript imports in src/llm, so the function ships as one self-contained file).
 * Keys come from Vercel's environment variables: GEMINI_API_KEY (and optionally XAI_API_KEY).
 */
import { configFromEnv, handleLlm, readJson } from './llmCore.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  const send = (code: number, obj: unknown) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  };
  const path = String(req.url ?? '').split('?')[0];
  let body: unknown;
  if (req.method === 'POST') {
    if (req.body !== undefined && typeof req.body !== 'string') {
      // Vercel's Node helpers have already parsed the JSON body.
      body = req.body;
    } else if (typeof req.body === 'string') {
      if (req.body.length > 500_000) return send(413, { error: 'Request too large' });
      try {
        body = JSON.parse(req.body);
      } catch {
        return send(400, { error: 'Body is not valid JSON' });
      }
    } else {
      const parsed = await readJson(req);
      if (!parsed.ok) return send(parsed.status, { error: parsed.error });
      body = parsed.value;
    }
  }
  const r = await handleLlm(configFromEnv(process.env), path, req.method ?? 'GET', body);
  send(r.status, r.body);
}
