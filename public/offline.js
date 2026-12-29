/* KisanSetu Offline Guide — derived strictly from private-guides/ reference files.
 * Contains no pesticide names or doses. Supports English, Kannada, and Hindi.
 */
(function (root) {
  "use strict";

  function detectLang(text, fallback) {
    const s = String(text || "");
    if (/[\u0C80-\u0CFF]/.test(s)) return "kn";
    if (/[\u0900-\u097F]/.test(s)) return "hi";
    const fb = String(fallback || "en").toLowerCase();
    if (fb.startsWith("kn")) return "kn";
    if (fb.startsWith("hi")) return "hi";
    return "en";
  }

  const ANSWERS = {
    poisoning: {
      en: "Offline\n**Emergency — pesticide poisoning:** Go to the hospital at once or call **112**. Take the pesticide container with you.",
      kn: "Offline\n**ತುರ್ತು — ಕೀಟನಾಶಕ ವಿಷಬಾಧೆ:** ತಕ್ಷಣ ಆಸ್ಪತ್ರೆಗೆ ಹೋಗಿ ಅಥವಾ **112** ಗೆ ಕರೆ ಮಾಡಿ. ಕೀಟನಾಶಕದ ಡಬ್ಬಿಯನ್ನು ನಿಮ್ಮೊಂದಿಗೆ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ.",
      hi: "Offline\n**आपातकाल — कीटनाशक विषाक्तता:** तुरंत अस्पताल जाएँ या **112** पर कॉल करें। कीटनाशक का डिब्बा अपने साथ ले जाएँ।"
    },
    photo: {
      en: "Offline\nInternet is needed to check crop photos. A photo only gives a likely cause, never a confirmed one. When you have internet, upload a clear close-up of both leaf sides, stem and fruit, or visit your local Krishi Vigyan Kendra.",
      kn: "Offline\nಬೆಳೆ ಫೋಟೋ ಪರಿಶೀಲಿಸಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗುತ್ತದೆ. ಫೋಟೋದಿಂದ ಸಂಭಾವ್ಯ ಕಾರಣ ಮಾತ್ರ ತಿಳಿಯುತ್ತದೆ, ದೃಢವಾದ ರೋಗನಿರ್ಣಯ ಅಲ್ಲ. ಇಂಟರ್ನೆಟ್ ಬಂದಾಗ ಎಲೆಯ ಎರಡೂ ಬದಿ, ಕಾಂಡ ಮತ್ತು ಹಣ್ಣಿನ ಸ್ಪಷ್ಟ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ, ಅಥವಾ ಹತ್ತಿರದ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರಕ್ಕೆ ಭೇಟಿ ನೀಡಿ.",
      hi: "Offline\nफ़सल की फ़ोटो जाँचने के लिए इंटरनेट ज़रूरी है। फ़ोटो से केवल संभावित कारण पता चलता है, पक्का निदान नहीं। इंटरनेट आने पर पत्ती के दोनों तरफ़, तने और फल की साफ़ फ़ोटो अपलोड करें, या पास के कृषि विज्ञान केंद्र जाएँ।"
    },
    weather: {
      en: "Offline\nInternet is needed for live weather. I cannot show or guess temperatures or rain chances offline. Please connect to the internet and try again.",
      kn: "Offline\nತಾಜಾ ಹವಾಮಾನ ತಿಳಿಯಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗುತ್ತದೆ. ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ತಾಪಮಾನ ಅಥವಾ ಮಳೆ ಸಾಧ್ಯತೆಯನ್ನು ಊಹಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಇಂಟರ್ನೆಟ್ ಆನ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
      hi: "Offline\nताज़ा मौसम जानने के लिए इंटरनेट ज़रूरी है। ऑफ़लाइन तापमान या बारिश की संभावना बताना संभव नहीं है। कृपया इंटरनेट चालू करें और फिर कोशिश करें।"
    },
    mandi: {
      en: "Offline\nInternet is needed for live mandi prices. I never guess prices. When back online, check live rates here or on https://krishimaratavahini.karnataka.gov.in.",
      kn: "Offline\nತಾಜಾ ಮಂಡಿ ಬೆಲೆಗಳನ್ನು ತಿಳಿಯಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗುತ್ತದೆ. ಬೆಲೆಗಳನ್ನು ನಾನು ಊಹಿಸುವುದಿಲ್ಲ. ಇಂಟರ್ನೆಟ್ ಬಂದಾಗ ಇಲ್ಲಿ ಅಥವಾ https://krishimaratavahini.karnataka.gov.in ನಲ್ಲಿ ಪರಿಶೀಲಿಸಿ.",
      hi: "Offline\nताज़ा मंडी भाव जानने के लिए इंटरनेट ज़रूरी है। मैं भाव का अंदाज़ा नहीं लगाता। इंटरनेट आने पर यहाँ या https://krishimaratavahini.karnataka.gov.in पर जाँचें।"
    },
    nearby: {
      en: "Offline\nInternet is needed to search nearby places (mandis, cold storage, seed shops, rental or repair). When back online, turn on Location or share your village/district. For local help, visit your Raitha Samparka Kendra or Krishi Vigyan Kendra.",
      kn: "Offline\nಹತ್ತಿರದ ಸ್ಥಳಗಳನ್ನು (ಮಂಡಿ, ಕೋಲ್ಡ್ ಸ್ಟೋರೇಜ್, ಬೀಜದ ಅಂಗಡಿ, ಯಂತ್ರ ಬಾಡಿಗೆ ಅಥವಾ ರಿಪೇರಿ) ಹುಡುಕಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗುತ್ತದೆ. ಇಂಟರ್ನೆಟ್ ಬಂದಾಗ Location ಆನ್ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಗ್ರಾಮ/ಜಿಲ್ಲೆಯನ್ನು ತಿಳಿಸಿ. ಸಹಾಯಕ್ಕೆ ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರ ಅಥವಾ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರಕ್ಕೆ ಭೇಟಿ ನೀಡಿ.",
      hi: "Offline\nपास की जगहें (मंडी, कोल्ड स्टोरेज, बीज दुकान, मशीन किराया या मरम्मत) खोजने के लिए इंटरनेट ज़रूरी है। इंटरनेट आने पर Location चालू करें या अपना गाँव/ज़िला लिखें। मदद के लिए रायथा संपर्क केंद्र या कृषि विज्ञान केंद्र जाएँ।"
    },
    tomato: {
      en: "Offline\n**Tomato (natural steps):**\n- **Fruit borer** (holes in fruit): use pheromone traps and remove damaged fruit.\n- **Leaf curl** (curled leaves, spread by whitefly): use yellow sticky traps and remove infected plants; there is no cure for the virus.\n- **Early blight** (brown ringed spots): remove lower leaves and add compost with Trichoderma to soil.\nFor chemical options or doses, check the product label or ask your Krishi Vigyan Kendra. (Source: Karnataka Crop Care Guide)",
      kn: "Offline\n**ಟೊಮೆಟೊ (ನೈಸರ್ಗಿಕ ಕ್ರಮಗಳು):**\n- **ಹಣ್ಣು ಕೊರೆಯುವ ಹುಳು** (ಹಣ್ಣಿನಲ್ಲಿ ರಂಧ್ರಗಳು): ಫೆರೋಮೋನ್ ಬಲೆ ಬಳಸಿ ಮತ್ತು ಹಾಳಾದ ಹಣ್ಣುಗಳನ್ನು ತೆಗೆದುಹಾಕಿ.\n- **ಎಲೆ ಮುರುಟು** (ಬಿಳಿ ನೊಣದಿಂದ ಹರಡುವ ರೋಗ): ಹಳದಿ ಅಂಟು ಬಲೆ ಬಳಸಿ ಮತ್ತು ಸೋಂಕಿತ ಗಿಡಗಳನ್ನು ತೆಗೆದುಹಾಕಿ; ವೈರಸ್‌ಗೆ ಔಷಧಿ ಇಲ್ಲ.\n- **ಆರಂಭಿಕ ಅಂಗಮಾರಿ** (ಕಂದು ಉಂಗುರದ ಚುಕ್ಕೆಗಳು): ಕೆಳಗಿನ ಎಲೆಗಳನ್ನು ತೆಗೆದುಹಾಕಿ ಮತ್ತು ಮಣ್ಣಿನಲ್ಲಿ ಟ್ರೈಕೋಡರ್ಮಾ ಬಳಸಿ.\nರಾಸಾಯನಿಕ ಆಯ್ಕೆ ಅಥವಾ ಪ್ರಮಾಣಕ್ಕೆ ಲೇಬಲ್ ನೋಡಿ ಅಥವಾ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ. (ಮೂಲ: ಕರ್ನಾಟಕ ಬೆಳೆ ಸಂರಕ್ಷಣಾ ಮಾರ್ಗದರ್ಶಿ)",
      hi: "Offline\n**टमाटर (प्राकृतिक उपाय):**\n- **फल छेदक** (फल में छेद): फेरोमोन ट्रैप लगाएँ और खराब फल हटा दें।\n- **पत्ता मरोड़** (सफ़ेद मक्खी से फैलता है): पीले चिपचिपे ट्रैप लगाएँ और बीमार पौधे हटा दें; वायरस का कोई इलाज नहीं है।\n- **अर्ली ब्लाइट** (भूरे छल्लेदार धब्बे): निचली पत्तियाँ हटाएँ और मिट्टी में ट्राइकोडर्मा का उपयोग करें।\nरासायनिक विकल्प या मात्रा के लिए लेबल देखें या कृषि विज्ञान केंद्र से पूछें। (स्रोत: कर्नाटक फसल देखभाल गाइड)"
    },
    chilli: {
      en: "Offline\n**Chilli (natural steps):**\n- **Thrips and mites** (curled leaves): use blue and yellow sticky traps.\n- **Anthracnose** (sunken fruit spots): use clean seed and remove infected fruit.\nFor serious spread, treatment names or doses, ask your Krishi Vigyan Kendra and follow the product label. (Source: Karnataka Crop Care Guide)",
      kn: "Offline\n**ಮೆಣಸಿನಕಾಯಿ (ನೈಸರ್ಗಿಕ ಕ್ರಮಗಳು):**\n- **ಥ್ರಿಪ್ಸ್ ಮತ್ತು ನುಸಿ** (ಮಡಚಿದ ಎಲೆಗಳು): ನೀಲಿ ಮತ್ತು ಹಳದಿ ಅಂಟು ಬಲೆಗಳನ್ನು ಬಳಸಿ.\n- **ಆಂತ್ರಾಕ್ನೋಸ್** (ಹಣ್ಣಿನ ಮೇಲೆ ಗುಳಿ ಬಿದ್ದ ಚುಕ್ಕೆಗಳು): ಶುದ್ಧ ಬೀಜ ಬಳಸಿ ಮತ್ತು ಸೋಂಕಿತ ಹಣ್ಣುಗಳನ್ನು ತೆಗೆದುಹಾಕಿ.\nಹೆಚ್ಚು ಹರಡಿದರೆ ಅಥವಾ ಚಿಕಿತ್ಸೆ/ಪ್ರಮಾಣಕ್ಕಾಗಿ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ ಮತ್ತು ಲೇಬಲ್ ಪಾಲಿಸಿ. (ಮೂಲ: ಕರ್ನಾಟಕ ಬೆಳೆ ಸಂರಕ್ಷಣಾ ಮಾರ್ಗದರ್ಶಿ)",
      hi: "Offline\n**मिर्च (प्राकृतिक उपाय):**\n- **थ्रिप्स और माइट्स** (मुड़ी हुई पत्तियाँ): नीले और पीले चिपचिपे ट्रैप लगाएँ।\n- **एन्थ्रेक्नोज़** (फलों पर धँसे हुए धब्बे): साफ़ बीज चुनें और खराब फल हटा दें।\nज़्यादा फैलाव हो तो उपचार या मात्रा के लिए कृषि विज्ञान केंद्र से सलाह लें और लेबल देखें। (स्रोत: कर्नाटक फसल देखभाल गाइड)"
    },
    onion: {
      en: "Offline\n**Onion (natural steps):**\n- **Thrips and purple blotch:** use sticky traps and practise crop rotation.\nFor serious spread, chemical options or doses, consult your Krishi Vigyan Kendra and follow the product label. (Source: Karnataka Crop Care Guide)",
      kn: "Offline\n**ಈರುಳ್ಳಿ (ನೈಸರ್ಗಿಕ ಕ್ರಮಗಳು):**\n- **ಥ್ರಿಪ್ಸ್ ಮತ್ತು ನೇರಳೆ ಚುಕ್ಕೆ ರೋಗ:** ಅಂಟು ಬಲೆಗಳನ್ನು ಬಳಸಿ ಮತ್ತು ಬೆಳೆ ಪರಿವರ್ತನೆ ಮಾಡಿ.\nಹೆಚ್ಚು ಹರಡಿದರೆ ಅಥವಾ ಚಿಕಿತ್ಸೆ/ಪ್ರಮಾಣಕ್ಕಾಗಿ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ ಮತ್ತು ಲೇಬಲ್ ಪಾಲಿಸಿ. (ಮೂಲ: ಕರ್ನಾಟಕ ಬೆಳೆ ಸಂರಕ್ಷಣಾ ಮಾರ್ಗದರ್ಶಿ)",
      hi: "Offline\n**प्याज (प्राकृतिक उपाय):**\n- **थ्रिप्स और पर्पल ब्लॉच:** चिपचिपे ट्रैप लगाएँ और फसल चक्र अपनाएँ।\nज़्यादा फैलाव हो तो उपचार या मात्रा के लिए कृषि विज्ञान केंद्र से पूछें और लेबल का पालन करें। (स्रोत: कर्नाटक फसल देखभाल गाइड)"
    },
    fertiliser: {
      en: "Offline\n**Fertilisers:** Choose the amount from a **soil test**, crop and crop age. Overuse damages soil and pollutes water.\n- **Nitrogen:** Urea\n- **Phosphorus:** DAP, single super phosphate\n- **Potash:** Muriate of potash, sulphate of potash\n- **Balanced:** NPK 19:19:19\n- **Calcium** (tomato blossom end rot, with regular watering): Calcium nitrate\n- **Boron, zinc** (only if deficient): Borax, zinc sulphate\nYou can also use well-rotted farmyard manure or compost before planting. (Source: Karnataka Crop Care Guide)",
      kn: "Offline\n**ರಸಗೊಬ್ಬರಗಳು:** **ಮಣ್ಣು ಪರೀಕ್ಷೆ**, ಬೆಳೆ ಮತ್ತು ಬೆಳೆಯ ವಯಸ್ಸಿನ ಆಧಾರದ ಮೇಲೆ ಪ್ರಮಾಣವನ್ನು ಆಯ್ಕೆಮಾಡಿ. ಅತಿಯಾದ ಬಳಕೆ ಮಣ್ಣು ಮತ್ತು ನೀರನ್ನು ಹಾಳುಮಾಡುತ್ತದೆ.\n- **ಸಾರಜನಕ:** ಯೂರಿಯಾ\n- **ರಂಜಕ:** ಡಿಎಪಿ, ಸಿಂಗಲ್ ಸೂಪರ್ ಫಾಸ್ಫೇಟ್\n- **ಪೊಟ್ಯಾಷ್:** ಮ್ಯೂರಿಯೇಟ್ ಆಫ್ ಪೊಟ್ಯಾಷ್, ಸಲ್ಫೇಟ್ ಆಫ್ ಪೊಟ್ಯಾಷ್\n- **ಸಮತೋಲಿತ:** NPK 19:19:19\n- **ಕ್ಯಾಲ್ಸಿಯಂ** (ಟೊಮೆಟೊ ಹಣ್ಣಿನ ತುದಿ ಕೊಳೆತಕ್ಕೆ, ನಿಯಮಿತ ನೀರಿನೊಂದಿಗೆ): ಕ್ಯಾಲ್ಸಿಯಂ ನೈಟ್ರೇಟ್\n- **ಬೋರಾನ್, ಸತು** (ಕೊರತೆಯಿದ್ದರೆ ಮಾತ್ರ): ಬೋರಾಕ್ಸ್, ಸತುವಿನ ಸಲ್ಫೇಟ್\nನಾಟಿ ಮಾಡುವ ಮುನ್ನ ಚೆನ್ನಾಗಿ ಕಳಿತ ಕೊಟ್ಟಿಗೆ ಗೊಬ್ಬರ ಅಥವಾ ಕಾಂಪೋಸ್ಟ್ ಬಳಸಬಹುದು. (ಮೂಲ: ಕರ್ನಾಟಕ ಬೆಳೆ ಸಂರಕ್ಷಣಾ ಮಾರ್ಗದರ್ಶಿ)",
      hi: "Offline\n**उर्वरक (खाद):** मात्रा **मिट्टी की जाँच**, फसल और पौधे की उम्र के अनुसार तय करें। ज़्यादा उपयोग से मिट्टी और पानी को नुकसान होता है।\n- **नाइट्रोजन:** यूरिया\n- **फॉस्फोरस:** डीएपी, सिंगल सुपर फॉस्फेट\n- **पोटाश:** म्यूरेट ऑफ़ पोटाश, सल्फेट ऑफ़ पोटाश\n- **संतुलित:** NPK 19:19:19\n- **कैल्शियम** (टमाटर में निचला सिरा सड़न, नियमित सिंचाई के साथ): कैल्शियम नाइट्रेट\n- **बोरॉन, जिंक** (कमी होने पर ही): बोरैक्स, जिंक सल्फेट\nरोपाई से पहले अच्छी तरह सड़ी गोबर खाद या कंपोस्ट का उपयोग कर सकते हैं। (स्रोत: कर्नाटक फसल देखभाल गाइड)"
    },
    jeevamrutha: {
      en: "Offline\n**Jeevamrutha:**\n- 200 L water\n- 10 kg fresh cow dung\n- 5–10 L cow urine\n- 2 kg jaggery\n- 2 kg pulse flour\n- A handful of farm soil\nStir daily in shade for about 2–3 days, then apply to soil. It supports soil health, but does not cure viral diseases or serious outbreaks. Wash hands after handling dung, and do not put fresh dung on crops close to harvest. (Source: Karnataka Crop Care Guide)",
      kn: "Offline\n**ಜೀವಾಮೃತ:**\n- 200 ಲೀಟರ್ ನೀರು\n- 10 ಕೆಜಿ ತಾಜಾ ಹಸುವಿನ ಸಗಣಿ\n- 5–10 ಲೀಟರ್ ಗೋಮೂತ್ರ\n- 2 ಕೆಜಿ ಬೆಲ್ಲ\n- 2 ಕೆಜಿ ದ್ವಿದಳ ಧಾನ್ಯದ ಹಿಟ್ಟು\n- ಒಂದು ಹಿಡಿ ಹೊಲದ ಮಣ್ಣು\nನೆರಳಿನಲ್ಲಿ ಪ್ರತಿದಿನ ಕಲಕಿ ಸುಮಾರು 2–3 ದಿನಗಳ ನಂತರ ಮಣ್ಣಿಗೆ ಬಳಸಿ. ಇದು ಮಣ್ಣಿನ ಆರೋಗ್ಯಕ್ಕೆ ಸಹಾಯಕ, ಆದರೆ ವೈರಸ್ ರೋಗ ಅಥವಾ ತೀವ್ರ ದಾಳಿಯನ್ನು ಗುಣಪಡಿಸುವುದಿಲ್ಲ. ಸಗಣಿ ಮುಟ್ಟಿದ ನಂತರ ಕೈ ತೊಳೆಯಿರಿ; ಕೊಯ್ಲಿಗೆ ಹತ್ತಿರದ ತರಕಾರಿ/ಹಣ್ಣುಗಳಿಗೆ ತಾಜಾ ಸಗಣಿ ಹಾಕಬೇಡಿ. (ಮೂಲ: ಕರ್ನಾಟಕ ಬೆಳೆ ಸಂರಕ್ಷಣಾ ಮಾರ್ಗದರ್ಶಿ)",
      hi: "Offline\n**जीवामृत:**\n- 200 लीटर पानी\n- 10 किलो ताज़ा गाय का गोबर\n- 5–10 लीटर गोमूत्र\n- 2 किलो गुड़\n- 2 किलो दाल का आटा\n- एक मुट्ठी खेत की मिट्टी\nछाँव में रोज़ हिलाएँ और लगभग 2–3 दिन बाद मिट्टी में डालें। यह मिट्टी की सेहत बढ़ाता है, लेकिन वायरस या गंभीर प्रकोप को ठीक नहीं करता। गोबर छूने के बाद हाथ धोएँ और कटाई के पास की सब्ज़ी/फल पर ताज़ा गोबर न डालें। (स्रोत: कर्नाटक फसल देखभाल गाइड)"
    },
    schemes: {
      en: "Offline\n**Government schemes (checked 28 December 2026):** You may be eligible — confirm rules and deadlines online.\n- **First step (Karnataka):** get a **FRUITS ID** (https://fruits.karnataka.gov.in). Usual documents: Aadhaar, RTC, bank passbook, photo, caste certificate if applicable.\n- **Key schemes:** PM-KISAN (https://pmkisan.gov.in), PMFBY (https://pmfby.gov.in), Samrakshane (https://samrakshane.karnataka.gov.in), Soil Health Card (https://soilhealth.dac.gov.in), SMAM (https://agrimachinery.nic.in), PMKSY (https://pmksy.gov.in), PM-KUSUM (https://pmkusum.mnre.gov.in), Krishi Yantrikarana / Krishi Yantra Dhare / Krishi Bhagya (https://raitamitra.karnataka.gov.in), Ganga Kalyana (https://sevasindhuservices.karnataka.gov.in).\n- **Help:** Raitha Samparka Kendra or Kisan Call Centre **1800-180-1551**. Never share your OTP, password or PIN.",
      kn: "Offline\n**ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು (28 ಡಿಸೆಂಬರ್ 2026 ರಂದು ಪರಿಶೀಲಿಸಲಾಗಿದೆ):** ನೀವು ಅರ್ಹರಾಗಿರಬಹುದು — ನಿಯಮ ಮತ್ತು ಕೊನೆಯ ದಿನಾಂಕವನ್ನು ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.\n- **ಮೊದಲ ಹೆಜ್ಜೆ (ಕರ್ನಾಟಕ):** **FRUITS ID** ಪಡೆಯಿರಿ (https://fruits.karnataka.gov.in). ಸಾಮಾನ್ಯ ದಾಖಲೆಗಳು: ಆಧಾರ್, ಪಹಣಿ (RTC), ಬ್ಯಾಂಕ್ ಪಾಸ್‌ಬುಕ್, ಫೋಟೋ, ಅನ್ವಯಿಸಿದರೆ ಜಾತಿ ಪ್ರಮಾಣಪತ್ರ.\n- **ಪ್ರಮುಖ ಯೋಜನೆಗಳು:** PM-KISAN (https://pmkisan.gov.in), PMFBY (https://pmfby.gov.in), ಸಂರಕ್ಷಣೆ (https://samrakshane.karnataka.gov.in), ಮಣ್ಣು ಆರೋಗ್ಯ ಕಾರ್ಡ್ (https://soilhealth.dac.gov.in), SMAM (https://agrimachinery.nic.in), PMKSY (https://pmksy.gov.in), PM-KUSUM (https://pmkusum.mnre.gov.in), ಕೃಷಿ ಯಾಂತ್ರೀಕರಣ / ಕೃಷಿ ಯಂತ್ರ ಧಾರೆ / ಕೃಷಿ ಭಾಗ್ಯ (https://raitamitra.karnataka.gov.in), ಗಂಗಾ ಕಲ್ಯಾಣ (https://sevasindhuservices.karnataka.gov.in).\n- **ಸಹಾಯ:** ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರ ಅಥವಾ ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್ **1800-180-1551**. OTP, ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ PIN ಯಾರಿಗೂ ಹೇಳಬೇಡಿ.",
      hi: "Offline\n**सरकारी योजनाएँ (28 दिसंबर 2026 को जाँचा गया):** आप पात्र हो सकते हैं — नियम और अंतिम तिथि ऑनलाइन जाँचें।\n- **पहला कदम (कर्नाटक):** **FRUITS ID** बनवाएँ (https://fruits.karnataka.gov.in)। आम दस्तावेज़: आधार, RTC, बैंक पासबुक, फ़ोटो, लागू हो तो जाति प्रमाणपत्र।\n- **प्रमुख योजनाएँ:** PM-KISAN (https://pmkisan.gov.in), PMFBY (https://pmfby.gov.in), संरक्षण (https://samrakshane.karnataka.gov.in), मृदा स्वास्थ्य कार्ड (https://soilhealth.dac.gov.in), SMAM (https://agrimachinery.nic.in), PMKSY (https://pmksy.gov.in), PM-KUSUM (https://pmkusum.mnre.gov.in), कृषि यांत्रिकीकरण / कृषि यंत्र धारे / कृषि भाग्य (https://raitamitra.karnataka.gov.in), गंगा कल्याण (https://sevasindhuservices.karnataka.gov.in)।\n- **मदद:** रायथा संपर्क केंद्र या किसान कॉल सेंटर **1800-180-1551**। OTP, पासवर्ड या PIN कभी साझा न करें।"
    },
    fallback: {
      en: "Offline\nNo internet connection right now. Offline answers are available for: **tomato, chilli, onion, fertiliser, jeevamrutha, government schemes**, and **pesticide poisoning (hospital or 112)**.\nInternet is needed for weather, mandi prices, photos and nearby places. For urgent farming help, call Kisan Call Centre **1800-180-1551**.",
      kn: "Offline\nಈಗ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಇಲ್ಲ. ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಈ ವಿಷಯಗಳ ಬಗ್ಗೆ ಮಾಹಿತಿ ಲಭ್ಯವಿದೆ: **ಟೊಮೆಟೊ, ಮೆಣಸಿನಕಾಯಿ, ಈರುಳ್ಳಿ, ಗೊಬ್ಬರ, ಜೀವಾಮೃತ, ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು**, ಮತ್ತು **ಕೀಟನಾಶಕ ವಿಷಬಾಧೆ (ಆಸ್ಪತ್ರೆ ಅಥವಾ 112)**.\nಹವಾಮಾನ, ಮಂಡಿ ಬೆಲೆ, ಫೋಟೋ ಮತ್ತು ಹತ್ತಿರದ ಸ್ಥಳಗಳಿಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗುತ್ತದೆ. ಸಹಾಯಕ್ಕೆ ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್ **1800-180-1551** ಗೆ ಕರೆ ಮಾಡಿ.",
      hi: "Offline\nअभी इंटरनेट कनेक्शन नहीं है। ऑफ़लाइन इन विषयों की जानकारी उपलब्ध है: **टमाटर, मिर्च, प्याज, उर्वरक, जीवामृत, सरकारी योजनाएँ**, और **कीटनाशक विषाक्तता (अस्पताल या 112)**।\nमौसम, मंडी भाव, फ़ोटो और पास की जगहों के लिए इंटरनेट ज़रूरी है। मदद के लिए किसान कॉल सेंटर **1800-180-1551** पर कॉल करें।"
    }
  };

  const PATTERNS = {
    poisoning: /\b(?:poison(?:ed|ing)?|drank|swallow(?:ed)?|inhaled|accidental(?:ly)?\s+(?:drank|ate|ingested)|hospital|112|emergency)\b|ವಿಷ(?:ಬಾಧೆ)?|ಆಸ್ಪತ್ರೆ|ಕುಡಿದ|ज़हर|जहर|विषाक्त|अस्पताल|पी\s*लिया|खा\s*लिया/i,
    photo: /\b(?:photo|picture|pic|image|leaf\s*photo|upload\s*(?:a\s*)?photo|camera|scan\s*(?:leaf|crop|plant))\b|ಫೋಟೋ|ಚಿತ್ರ|ಕ್ಯಾಮೆರಾ|फ़ोटो|फोटो|तस्वीर|कैमरा/i,
    weather: /\b(?:weather|wether|weathr|waether|wather|wheather|weater|forcast|forecast|rain(?:ing|ig|y|fall|s)?|drizzle|shower|thunderstorm|storm|sunny|cloudy|temperature|temprature|humidity)\b|\b(?:today'?s?|tomorrow'?s?|now|current|what(?:'s|\s+is)\s+the|how(?:'s|\s+is)\s+the)\s+whether\b|\bwhether\s+(?:today|tomorrow|now|tonight|report|update|forecast|like|in\b|near\b|for\b|at\b)\b|\b(?:havamaana|havaman|mausam|mausum|barish|baarish)\b|ಹವಾಮಾನ|ಮಳೆ|ಬಿಸಿಲು|ತಾಪಮಾನ|मौसम|बारिश|वर्षा|तापमान/i,
    mandi: /\b(?:mandi|apmc|market\s*(?:price|rate)|crop\s*(?:price|rate)|price(?:s)?|rate(?:s)?|bhav|quintal|sell(?:ing)?\s*(?:price|rate)|krishi\s*marata)\b|ಮಂಡಿ|ಬೆಲೆ|ದರ|मंडी|भाव|दाम|कीमत|मूल्य/i,
    nearby: /\b(?:nearby|near\s+me|nearest|closest|cold\s*storage|warehouse|godown|seed\s*(?:shop|dealer|store)|fertili[sz]er\s*shop|equipment\s*rental|tractor\s*rental|machine\s*rental|repair\s*shop|where\s+(?:to|can\s+i)\s+buy)\b|ಹತ್ತಿರ|ಕೋಲ್ಡ್\s*ಸ್ಟೋರೇಜ್|ಗೋದಾಮು|ಬಾಡಿಗೆ|ಬೀಜದ\s*ಅಂಗಡಿ|पास|नज़दीक|नजदीक|कोल्ड\s*स्टोरेज|गोदाम|किराया|किराए|बीज\s*दुकान/i,
    jeevamrutha: /\b(?:jeevamrutha?|jivamrutha?|jeevamrit|jivamrit)\b|ಜೀವಾಮೃತ|जीवामृत/i,
    schemes: /\b(?:scheme(?:s)?|subsidy|subsidies|yojana|pm[- ]?kisan|pmfby|samrakshane|fruits\s*id|kcc|kisan\s*credit|loan(?:s)?|insurance|smam|pmksy|kusum|ganga\s*kalyana|krishi\s*bhagya|yantrikarana|yantra\s*dhare|soil\s*health\s*card|seva\s*sindhu|pension|maandhan)\b|ಯೋಜನೆ|ಸಬ್ಸಿಡಿ|ಸಾಲ|ವಿಮೆ|ಸಂರಕ್ಷಣೆ|योजना|सब्सिडी|बीमा(?!री|र)|ऋण|कर्ज|पेंशन/i,
    fertiliser: /\b(?:fertili[sz]er(?:s)?|urea|dap|potash|mop|sop|ssp|npk|compost|manure|farmyard|cow\s*dung|calcium\s*nitrate|borax|zinc\s*sulphate|nutrient(?:s)?)\b|ಗೊಬ್ಬರ|ರಸಗೊಬ್ಬರ|ಯೂರಿಯಾ|ಡಿಎಪಿ|ಕಾಂಪೋಸ್ಟ್|ಸಗಣಿ|खाद|उर्वरक|यूरिया|डीएपी|पोटाश|कंपोस्ट|गोबर/i,
    tomato: /\b(?:tomato(?:es)?|tamatar|tamato|tomoto)\b|ಟೊಮೆಟೊ|ಟೊಮ್ಯಾಟೊ|ಟೊಮೇಟೊ|टमाटर/i,
    chilli: /\b(?:chilli(?:es)?|chili(?:es)?|mirchi|mirch)\b|ಮೆಣಸಿನಕಾಯಿ|ಮೆಣಸಿನ|ಮಿರ್ಚಿ|मिर्च/i,
    onion: /\b(?:onion(?:s)?|pyaz|pyaaz|eerulli)\b|ಈರುಳ್ಳಿ|प्याज|प्याज़/i
  };

  function getTopic(text, opts) {
    const options = opts || {};
    if (options.kind && ANSWERS[options.kind]) return options.kind;
    const s = String(text || "");
    if (PATTERNS.poisoning.test(s)) return "poisoning";
    if (options.hasPhotos || PATTERNS.photo.test(s)) return "photo";
    if (PATTERNS.weather.test(s)) return "weather";
    if (PATTERNS.mandi.test(s)) return "mandi";
    if (PATTERNS.nearby.test(s)) return "nearby";
    if (PATTERNS.jeevamrutha.test(s)) return "jeevamrutha";
    if (PATTERNS.schemes.test(s)) return "schemes";
    if (PATTERNS.fertiliser.test(s)) return "fertiliser";
    if (PATTERNS.tomato.test(s)) return "tomato";
    if (PATTERNS.chilli.test(s)) return "chilli";
    if (PATTERNS.onion.test(s)) return "onion";
    return "fallback";
  }

  function getOfflineAnswer(text, opts) {
    const options = opts || {};
    const lang = detectLang(text, options.lang);
    const topic = getTopic(text, options);
    const textOut = (ANSWERS[topic] && ANSWERS[topic][lang]) || ANSWERS.fallback[lang];
    return {
      offline: true,
      topic: topic,
      language: lang,
      needsInternet: topic === "photo" || topic === "weather" || topic === "mandi" || topic === "nearby",
      reply: textOut
    };
  }

  root.KisanSetuOffline = {
    detectLang: detectLang,
    getTopic: getTopic,
    getOfflineAnswer: getOfflineAnswer
  };
})(typeof window !== "undefined" ? window : globalThis);
