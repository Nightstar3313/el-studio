const express = require('express');
const cors = require('cors');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 20 * 1024 * 1024 }
});

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');
if (!fs.existsSync('temp')) fs.mkdirSync('temp');

// 1. Endpoint Fetch Audio dari YouTube / SoundCloud
app.post('/api/fetch', (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'URL tidak valid' });

  console.log('[FETCH] Memproses URL:', url);
  const fileId = `audio_${Date.now()}`;
  const outputTemplate = path.join(__dirname, 'temp', `${fileId}.%(ext)s`);
  const cookiesPath = path.join(__dirname, 'cookies.txt');

  const args = [
    '--no-playlist',
    '--max-filesize', '20M',
    '--js-runtimes', 'node',
    '-f', 'bestaudio[ext=m4a]/bestaudio',
    '-x',
    '--audio-format', 'mp3',
    '--audio-quality', '128K',
    '--print', 'after_move:title',
    '-o', outputTemplate
  ];

  // Gunakan cookies.txt jika tersedia di repositori
  if (fs.existsSync(cookiesPath)) {
    args.push('--cookies', cookiesPath);
  }

  args.push(url);

  execFile('yt-dlp', args, { timeout: 55000 }, (error, stdout, stderr) => {
    if (error) {
      console.error('[ERROR yt-dlp]:', stderr || error.message);
      return res.status(500).json({
        error: 'Gagal mengambil audio YouTube. Perbarui cookies.txt jika sesi kedaluwarsa.'
      });
    }

    const title = stdout.trim().split('\n').pop() || 'Audio_Stream';
    const mp3Path = path.join(__dirname, 'temp', `${fileId}.mp3`);

    if (!fs.existsSync(mp3Path)) {
      return res.status(500).json({ error: 'File audio gagal dikonversi.' });
    }

    console.log('[SUKSES] Mengirim audio:', title);
    res.setHeader('X-Audio-Title', encodeURIComponent(title));
    res.setHeader('Access-Control-Expose-Headers', 'X-Audio-Title');
    res.sendFile(mp3Path, () => {
      fs.unlink(mp3Path, () => {});
    });
  });
});

// 2. Endpoint Upload ke Roblox Open Cloud API
app.post('/api/upload-roblox', upload.single('file'), async (req, res) => {
  try {
    const { apiKey, creatorType, creatorId, name, description } = req.body;
    const filePath = req.file.path;

    const form = new FormData();
    form.append('request', JSON.stringify({
      assetType: 'Audio',
      displayName: name || 'EL_Studio_Track',
      description: description || 'Uploaded via EL STUDIO',
      creationContext: {
        creator: creatorType === 'group'
          ? { groupId: creatorId }
          : { userId: creatorId }
      }
    }));
    form.append('fileContent', fs.createReadStream(filePath), {
      filename: `${name || 'audio'}.wav`,
      contentType: 'audio/wav'
    });

    const response = await axios.post(
      'https://apis.roblox.com/assets/v1/assets',
      form,
      {
        headers: {
          'x-api-key': apiKey,
          ...form.getHeaders()
        }
      }
    );

    fs.unlinkSync(filePath);
    res.json({ success: true, data: response.data });
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    console.error('[ERROR Roblox API]:', err.response?.data || err.message);
    res.status(500).json({
      error: err.response?.data?.message || 'Gagal upload ke Roblox API'
    });
  }
});

const PORT = process.env.PORT || 7860;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`EL STUDIO Backend berjalan di port ${PORT}`);
});
