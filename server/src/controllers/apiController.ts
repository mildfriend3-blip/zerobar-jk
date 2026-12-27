import { GoogleGenAI } from '@google/genai';
import { Request, Response } from 'express';
import fs from 'node:fs';
import { geoStore } from '../database/geoStore.js';
import { reportBatchSchema, nearbyQuerySchema } from '../middleware/validate.js';

export function getHealth(_req: Request, res: Response) {
  res.json({
    status: 'ok',
    version: geoStore.getDatasetVersion(),
    storageMode: geoStore.getStorageMode(),
    timestamp: new Date().toISOString(),
  });
}

export async function getBootstrap(_req: Request, res: Response) {
  const payload = await geoStore.getBootstrapPayload();
  res.json(payload);
}

export async function getPois(req: Request, res: Response) {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
  const subcategory =
    typeof req.query.subcategory === 'string' ? req.query.subcategory.trim() : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 100);
  const result = await geoStore.getPois({ category, subcategory, q, page, limit });
  res.json(result);
}

export async function getNearbyPois(req: Request, res: Response) {
  const parsed = nearbyQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coordinates or query parameters', issues: parsed.error.issues });
    return;
  }
  const { lat, lng, radius_km, category, limit } = parsed.data;
  const pois = await geoStore.getNearbyPois(lat, lng, radius_km, category, limit);
  res.json({ count: pois.length, pois });
}

export async function getHospitals(req: Request, res: Response) {
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
  const radiusKm = req.query.radius_km !== undefined ? Number(req.query.radius_km) : undefined;
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : 200;

  if ((lat !== undefined && !Number.isFinite(lat)) || (lng !== undefined && !Number.isFinite(lng))) {
    res.status(400).json({ error: 'Invalid lat/lng query parameters' });
    return;
  }

  const hospitals = await geoStore.getHospitals({ lat, lng, radiusKm, type, q, limit });
  res.json({ count: hospitals.length, hospitals });
}

export async function getTransitStops(req: Request, res: Response) {
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
  const radiusKm = req.query.radius_km !== undefined ? Number(req.query.radius_km) : undefined;
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;

  const stops = await geoStore.getTransitStops({ lat, lng, radiusKm, category, q });
  res.json({ count: stops.length, stops });
}

export function getTransitRoutes(req: Request, res: Response) {
  const origin = typeof req.query.origin === 'string' ? req.query.origin.trim() : undefined;
  const dest = typeof req.query.dest === 'string' ? req.query.dest.trim() : undefined;
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : undefined;
  const routes = geoStore.getTransitRoutes({ origin, dest, type });
  res.json({ count: routes.length, routes });
}

export function getConnectivity(req: Request, res: Response) {
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : undefined;
  const hubs = geoStore.getConnectivityHubs(type);
  res.json({ count: hubs.length, hubs });
}

export function getOfflineManifest(_req: Request, res: Response) {
  res.json(geoStore.getOfflineManifest());
}

export async function getOfflineRegions(_req: Request, res: Response) {
  const regions = await geoStore.getOfflineRegions();
  res.json({ version: geoStore.getDatasetVersion(), regions });
}

export function getStreets(req: Request, res: Response) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
  const streets = geoStore.getStreets(q);
  res.json({ count: streets.length, streets });
}

export function getQualityReport(_req: Request, res: Response) {
  const report = geoStore.getQualityReport();
  if (!report) {
    res.status(404).json({ error: 'Map quality report not generated yet.' });
    return;
  }
  res.json(report);
}

export function serveOfflineAsset(kind: 'pmtiles' | 'routing') {
  return (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    const fullPath = geoStore.resolveOfflineAssetPath(kind, filename);
    if (!fullPath) {
      res.status(404).json({ error: 'Offline archive not found' });
      return;
    }

    const stat = fs.statSync(fullPath);
    const total = stat.size;
    const contentType =
      kind === 'pmtiles'
        ? 'application/vnd.pmtiles'
        : filename.endsWith('.gz')
          ? 'application/octet-stream'
          : 'application/json; charset=utf-8';

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');

    const range = req.headers.range;
    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(fullPath).pipe(res);
  };
}

export async function getVectorTile(req: Request, res: Response) {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);

  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || z > 20) {
    res.status(400).json({ error: 'Invalid tile coordinates' });
    return;
  }

  // Try Martin proxy first if configured, else PostGIS ST_AsMVT
  const martinUrl = process.env.MARTIN_URL;
  if (martinUrl) {
    try {
      const upstream = await fetch(`${martinUrl}/get_zerobar_mvt_tile/${z}/${x}/${y}`);
      if (upstream.ok) {
        const arrBuf = await upstream.arrayBuffer();
        res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
        res.send(Buffer.from(arrBuf));
        return;
      }
    } catch {
      // Fall through to direct PostGIS query
    }
  }

  const buf = await geoStore.getMvtTile(z, x, y);
  if (!buf) {
    res.status(503).json({
      error: 'Live PostGIS/Martin vector tiles unavailable in fallback mode. Use local PMTiles archives.',
    });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
  res.send(buf);
}

export async function getReports(_req: Request, res: Response) {
  const reports = await geoStore.getReports(50);
  res.json({ reports });
}

export async function postReports(req: Request, res: Response) {
  const parsed = reportBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report payload', issues: parsed.error.issues });
    return;
  }
  const items = Array.isArray(parsed.data)
    ? parsed.data
    : 'reports' in parsed.data
      ? parsed.data.reports
      : [parsed.data];

  const result = await geoStore.saveReports(items);
  res.status(201).json(result);
}

function localRuleAssist(query: string) {
  const q = query.toLowerCase();
  if (q.includes('hospital') || q.includes('doctor') || q.includes('medical') || q.includes('अस्पताल')) {
    return {
      answer_en:
        'Open the Nearby Hospitals tool on Home or Maps to sort verified OpenStreetMap hospitals & pharmacies around your live GNSS location within 1–10 km and navigate offline.',
      answer_hi:
        'नजदीकी अस्पताल देखने के लिए होम या मैप्स स्क्रीन पर "अस्पताल" दबाएं — बिना इंटरनेट 1 से 10 किमी के अस्पताल दूरी के अनुसार दिख जाएंगे।',
      source: 'local_fallback',
    };
  }
  if (q.includes('katra') || q.includes('vaishno') || q.includes('कटरा')) {
    return {
      answer_en:
        'Jammu Tawi to Katra: Estimated Fair Fare is ₹70–₹110 by JKSRTC/Smart City E-Bus (Gate 1), ₹30–₹65 by DMU/Express train, or ₹150–₹220/seat by shared cab.',
      answer_hi:
        'जम्मू तवी से कटरा: सरकारी ई-बस अनुमानित किराया ₹70–₹110, ट्रेन ₹30–₹65 और शेयरिंग टैक्सी ₹150–₹220 प्रति सीट है।',
      source: 'local_fallback',
    };
  }
  if (q.includes('sim') || q.includes('wifi') || q.includes('jio') || q.includes('airtel') || q.includes('सिम')) {
    return {
      answer_en:
        'Out-of-state prepaid SIMs stop working in J&K. Visit Jio (Bahu Plaza / Rail Head) or Airtel (Gandhi Nagar) with original Aadhaar + hotel slip for Postpaid/local SIM, or check RailWire at Jammu Tawi.',
      answer_hi:
        'बाहर का प्रीपेड सिम जम्मू में बंद हो जाता है। बहू प्लाजा (जियो) या गांधी नगर (एयरटेल) में आधार कार्ड व होटल स्लिप ले जाएं।',
      source: 'local_fallback',
    };
  }
  return {
    answer_en:
      'Use ZeroBar J&K offline: Download the Jammu Offline Map Pack once, then check live GNSS position, offline turn-by-turn navigation, nearby hospitals, transit fares, and SOS QR.',
    answer_hi:
      'वाई-फाई पर रहते हुए "ऑफलाइन मैप डाउनलोड" करें। इसके बाद बिना इंटरनेट नक्शा, नेविगेशन, नजदीकी अस्पताल, सही किराया और SOS QR सब चलेगा।',
    source: 'local_fallback',
  };
}

export async function postAiAssist(req: Request, res: Response) {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    res.status(400).json({ error: 'Query is required' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.json(localRuleAssist(query));
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `You are ZeroBar J&K, a practical navigation & survival assistant for Jammu & Kashmir. Answer concisely in JSON {"answer_en":"...","answer_hi":"..."} without inventing unverified phone numbers or coordinates. Query: "${query}"`,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
    ]);
    const text = response.text?.trim() ?? '';
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (parsed.answer_en && parsed.answer_hi) {
        res.json({ ...parsed, source: 'gemini_online' });
        return;
      }
    }
  } catch {
    // Safe fallback
  }
  res.json(localRuleAssist(query));
}
