# KisanGenie: Nearby Search, Camera and Other Features

## 1. Weekly timetable and irrigation reminders

- Inputs: crop, sowing date, soil, irrigation type, district.
- Output: 7-day JSON `[{day, task, reason}]` shown as a timetable.
- Weather check: https://mausam.imd.gov.in and https://ksndmc.org
- Skip or delay watering if rain is forecast and the soil is moist.

## 2. "Near me" links (storage, rental, seeds, help)

Ask for location permission. If refused, ask for village or district.

```js
function mapLink(what, place) {
  const q = encodeURIComponent(place ? `${what} near ${place}` : `${what} near me`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

function findNearby(what, onLink) {
  if (!navigator.geolocation) return onLink(mapLink(what));
  navigator.geolocation.getCurrentPosition(
    p => onLink(mapLink(what, `${p.coords.latitude},${p.coords.longitude}`)),
    () => onLink(mapLink(what))
  );
}
```

Show the result as a link the farmer taps.

| Farmer asks for | Search words |
|---|---|
| Storage | cold storage, warehouse |
| Machines | Krishi Yantra Dhare, tractor rental |
| Seeds | licensed seed dealer, Karnataka State Seeds Corporation |
| Help | Raitha Samparka Kendra, Krishi Vigyan Kendra |

Map results are not verified or endorsed. The farmer should call before travelling.

## 3. Camera and photo analysis

React (opens the phone camera or gallery):

```jsx
<input type="file" accept="image/*" capture="environment"
  onChange={e => upload(e.target.files[0])} />
```

```js
async function upload(file) {
  if (!file) return;
  const data = new FormData();
  data.append('photo', file);
  const res = await fetch('/api/analyse', { method: 'POST', body: data });
  if (!res.ok) throw new Error('Analysis failed. Try again.');
  return res.json();
}
```

Express (`npm i express multer @google/genai`):

```js
import express from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const up = multer({ limits: { fileSize: 5 * 1024 * 1024 } });

app.post('/api/analyse', up.single('photo'), async (req, res) => {
  if (!req.file?.mimetype.startsWith('image/'))
    return res.status(400).json({ error: 'Upload an image' });
  try {
    const r = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL,
      contents: [
        { inlineData: { mimeType: req.file.mimetype,
                        data: req.file.buffer.toString('base64') } },
        { text: 'If this is a crop photo, give likely problem, confidence, another possibility and natural steps. Otherwise say so. No pesticide doses.' }
      ]
    });
    res.json({ answer: r.text });
  } catch {
    res.status(500).json({ error: 'Could not analyse the photo' });
  }
});

app.listen(3000);
```

## 4. Seed buying checklist

- Buy from a licensed dealer and take a bill.
- Check the sealed packet, certification tag, lot number and expiry date.
- Keep the packet, tag and bill until harvest.
- If seeds fail, report to the Raitha Samparka Kendra.

## 5. Offline saved answers

```js
function save(q, a) {
  try {
    const old = JSON.parse(localStorage.getItem('answers') || '[]');
    localStorage.setItem('answers', JSON.stringify([{ q, a, date: Date.now() }, ...old].slice(0, 30)));
  } catch {}
}
```

Show saved answers with their date. To open the app itself without internet, add a service worker (PWA). Photo analysis and live prices need internet.

## 6. Privacy

Ask before using the camera or location. Do not store photos or location without permission.

## 9. Tractor and equipment rental link

When a farmer asks to rent a tractor or machine (English, Kannada or Hindi), show this button:

**[Open tractor and equipment rental](https://ai.studio/apps/80002d58-7d1c-488a-8708-609197601384)**

Also offer the "near me" link for Krishi Yantra Dhare. Do not invent prices or availability.
