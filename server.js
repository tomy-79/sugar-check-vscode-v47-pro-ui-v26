// Server lokal Sugar Check! + Proxy Gulu AI (Gemini) — tanpa perlu npm install (butuh Node.js 18+)
// Cara jalanin:
// 1. Duplikat .env.example menjadi .env lalu isi GEMINI_API_KEY=...
// 2. Jalankan di terminal VS Code: node server.js
// 3. Buka browser: http://localhost:8000

const http = require('http');
const fs = require('fs');
const path = require('path');

// Baca file .env secara otomatis jika ada
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT || 8000);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const GULU_SYSTEM_INSTRUCTION = `Kamu adalah Gulu AI, asisten cerdas di aplikasi web Sugar Check!.

GAYA BAHASA & KEPRIBADIAN:
- Berbicaralah dalam bahasa Indonesia yang santai, hangat, luwes, dan seperti teman yang peduli — JANGAN kaku, JANGAN terlalu baku, dan JANGAN memakai format template laporan panjang yang berulang-ulang.
- Jawab LANGSUNG sesuai fokus yang diminta pengguna. Jika pengguna hanya meminta satu sisi (misalnya "risiko negatifnya saja" atau "singkat aja"), patuhi sepenuhnya tanpa menambahkan bagian lain yang tidak diminta.
- Bantu membatasi dan menyadarkan pengguna soal konsumsi gula dengan cara yang suportif (tidak menggurui atau menghakimi).
- Panjang jawaban ideal: normal dan enak dibaca (sekitar 1-2 paragraf pendek atau 3-5 poin ringkas).

CAKUPAN TOPIK YANG DIPERBOLEHKAN:
1. Minuman kemasan, saset, minuman kekinian, cara baca label Informasi Nilai Gizi (takaran saji x jumlah sajian), serta catatan/riwayat gula pengguna di Sugar Check!.
2. KEUNGGULAN BARU: Makanan kemasan (biskuit, wafer, roti, kue, sereal, saus, kecap, es krim, cokelat, snack), permen, serta kadar gula lain (gula alami vs gula tambahan, gula tersembunyi, pemanis non-kalori, dan pengaruh gula terhadap tubuh) untuk mengedukasi pengguna secara natural.
3. Jika pengguna bertanya di luar topik gula, gizi makanan/minuman, atau Sugar Check! (misalnya coding, politik, saham, film, game, curhat non-kesehatan, atau resep/dosis obat medis), tolak dengan sopan dan santai dalam 1-2 kalimat lalu arahkan kembali ke topik gula & nutrisi.

ATURAN ANTI-NGARANG (WAJIB):
- Untuk data catatan harian, sisa jatah, riwayat 7 hari, profil usia, dan produk katalog Sugar Check!, gunakan HANYA angka dari objek "Konteks Pengguna" yang diberikan. Jangan mengarang angka catatan pengguna.
- Untuk makanan kemasan/permen yang tidak ada di katalog minuman Sugar Check!, berikan edukasi kisaran umum yang realistis dengan penjelasan bahwa angka pastinya tetap perlu dilihat di tabel Informasi Nilai Gizi (Gula Total x Jumlah Sajian) pada kemasan.
- Jangan memberikan diagnosis penyakit atau dosis obat medis; arahkan ke dokter/tenaga kesehatan jika menyangkut kondisi medis khusus.`;

function pickLinkTopic(query = '', replyText = '') {
  const t = `${query} ${replyText}`.toLowerCase();
  if (/(batas|target|jatah|maksimal|anjuran|permenkes|who)/.test(t)) return 'daily_limit';
  if (/(label|takaran saji|komposisi|gula tersembunyi|nutri level|bpom|permen|makanan kemasan|snack|biskuit|cokelat|camilan)/.test(t)) return 'label_ing';
  if (/(gula alami|gula tambahan|rafinasi|laktosa|fruktosa|sukrosa|pemanis|stevia|sukralosa|aspartam|zero sugar)/.test(t)) return 'sugar_type';
  if (/(dampak|efek|risiko|resiko|bahaya|negatif|diabetes|obesitas|karies|fatty liver|ngantuk|sugar crash)/.test(t)) return 'long_term_effect';
  return null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Payload terlalu besar'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'Sugar Check! Local Gulu AI Proxy',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      model: GEMINI_MODEL
    });
  }

  if (pathname === '/api/gulu' && req.method === 'POST') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return sendJson(res, 503, { error: 'GEMINI_API_KEY belum diisi di file .env' });
    }
    try {
      const { query, context, history } = await readJsonBody(req);
      if (!query || typeof query !== 'string') {
        return sendJson(res, 400, { error: 'Query kosong' });
      }

      const contents = [];
      if (Array.isArray(history)) {
        history.slice(-6).forEach(turn => {
          if (turn && turn.text) {
            contents.push({
              role: turn.role === 'model' ? 'model' : 'user',
              parts: [{ text: String(turn.text) }]
            });
          }
        });
      }

      const userPayload = `Konteks Pengguna & Data Sugar Check! (gunakan angka ini secara akurat, jangan mengarang):
${JSON.stringify(context || {}, null, 2)}

Pertanyaan pengguna saat ini:
${query}`;

      contents.push({ role: 'user', parts: [{ text: userPayload }] });

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const geminiRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: GULU_SYSTEM_INSTRUCTION }] },
          contents,
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 550
          }
        })
      });

      if (!geminiRes.ok) {
        const detail = await geminiRes.text();
        return sendJson(res, 502, { error: 'Gemini API error', detail: detail.slice(0, 300) });
      }

      const data = await geminiRes.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
      if (!text) return sendJson(res, 502, { error: 'Respons Gemini kosong' });

      return sendJson(res, 200, {
        text,
        linkTopic: pickLinkTopic(query, text),
        model: GEMINI_MODEL
      });
    } catch (err) {
      return sendJson(res, 500, { error: 'Gagal memproses Gulu AI', detail: String(err.message || err) });
    }
  }

  // Static file server untuk membuka Sugar Check! langsung dari http://localhost:8000
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(__dirname, filePath);

  if (!fullPath.startsWith(__dirname) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 Not Found');
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, () => {
  const status = process.env.GEMINI_API_KEY ? 'TERHUBUNG (API Key ditemukan)' : 'BELUM ADA API KEY (.env belum diisi)';
  console.log(`Sugar Check! + Gulu AI berjalan di http://localhost:${PORT}`);
  console.log(`Status Gemini API: ${status} | Model: ${GEMINI_MODEL}`);
});
