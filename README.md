<img width="1351" height="644" alt="image" src="https://github.com/user-attachments/assets/93423529-f167-477e-8c4e-135ed534dbad" />
<img width="1355" height="641" alt="image" src="https://github.com/user-attachments/assets/80aa0915-2b4e-4417-95c4-825dfe01cb50" />
# KisanSetu

A farming assistant for Karnataka farmers, with support for English, Kannada and Hindi.

**Live demo:** https://kisansetu-rosy-one.vercel.app

## Features

- AI chat for farming questions (Google Gemini)
- Crop photo analysis (likely causes, not a confirmed diagnosis)
- Crop timetables
- Weather and mandi price information
- Nearby places search
- Government scheme guidance
- Voice input and spoken replies
- Basic offline answers for common topics
- Email and Google login, with saved chat history

## Tech Stack

| Part | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Database | MongoDB Atlas |
| Login | Firebase Authentication |
| AI | Google Gemini |
| Weather | Open-Meteo |
| Hosting | Vercel |

## Run Locally

You need Node.js 22 or later, [Bun](https://bun.sh), a MongoDB Atlas database, a Firebase project and a Gemini API key.

```bash
git clone https://github.com/adityapammannavar775/KisanSetu.git
cd KisanSetu
bun install
cp .env.example .env    # then fill in your values
bun run dev
```

Open the address shown in the terminal.

On Windows Command Prompt, use `copy .env.example .env` instead of `cp`.

## Environment Variables

| Name | Description |
|---|---|
| `GEMINI_API_KEY` | Gemini API key |
| `GEMINI_MODEL` | Model ID, e.g. `gemini-3.8-flash` |
| `MONGODB_URI` | MongoDB connection string |
| `FIREBASE_PROJECT_ID` | Firebase project ID |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional. Enables the revoked-login check |
| `ADMIN_EMAILS` | Comma-separated admin emails for mandi price import |

Never commit your `.env` file.

To use your own Firebase project, also update `firebaseConfig` in `public/kisansetu-login.html` and `public/kisansetu-home.html`.

## Deploy on Vercel

1. Import this repository in Vercel and select the **Vite** preset.
2. Add the environment variables above.
3. Deploy.
4. Add your Vercel domain in Firebase → Authentication → Settings → Authorized domains.
5. Make sure MongoDB Atlas Network Access allows Vercel to connect.

To check the backend, open `/api/health`. It should return `"status":"ok"`.

## Offline Support

After one online visit, the app pages can open without internet and answer basic questions about some crops, fertiliser, jeevamrutha, government schemes and pesticide poisoning. AI chat, photo analysis, live weather and mandi prices need internet.

## Disclaimer

KisanSetu can make mistakes. Check important farming advice with your local Krishi Vigyan Kendra or Raitha Samparka Kendra.
