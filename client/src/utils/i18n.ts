import type { LanguageCode } from '../types';

export function pickText(
  lang: LanguageCode,
  texts: { hi: string; en: string; dogri?: string }
): string {
  if (lang === 'dogri' && texts.dogri) return texts.dogri;
  if (lang === 'en') return texts.en;
  return texts.hi;
}

export const UI_LABELS = {
  appTitle: 'ZeroBar J&K',
  tagline: {
    hi: 'बिना नेटवर्क जम्मू-कश्मीर मदद गाइड',
    dogri: 'बिना टावर जम्मू-कश्मीर मदद गाइड',
    en: 'Offline Jammu & Kashmir Survival Guide',
  },
  easyMode: {
    hi: '🔊 आसान मोड',
    dogri: '🔊 आसान मोड',
    en: '🔊 Easy Mode',
  },
  listen: {
    hi: 'सुनें',
    dogri: 'सुनो',
    en: 'Listen',
  },
  stop: {
    hi: 'रोकें',
    dogri: 'रोको',
    en: 'Stop',
  },
  tabs: {
    home: { hi: 'होम', dogri: 'होम', en: 'Home' },
    transit: { hi: 'बस / ऑटो', dogri: 'बस / ऑटो', en: 'Transit' },
    hubs: { hi: 'सिम / Wi-Fi', dogri: 'सिम / Wi-Fi', en: 'SIM & Wi-Fi' },
    phrases: { hi: 'बोलचाल', dogri: 'डोगरी बोल', en: 'Phrases' },
    sos: { hi: 'SOS / QR', dogri: 'SOS / QR', en: 'SOS & QR' },
  },
};

export function localOfflineAssistant(query: string): {
  answer_en: string;
  answer_hi: string;
  source: 'local_offline';
} {
  const q = query.toLowerCase();
  if (q.includes('katra') || q.includes('vaishno') || q.includes('कटरा')) {
    return {
      answer_en:
        'Jammu Tawi to Katra: Take JKSRTC / Smart City E-Bus outside Gate 1 (₹70–₹110, warn >₹180) or DMU Train (₹30–₹65). Carry physical Aadhaar for free RFID Yatra Parchi.',
      answer_hi:
        'जम्मू तवी से कटरा के लिए गेट 1 से सरकारी ई-बस (₹70–₹110) या ट्रेन (₹30–₹65) लें। असली आधार से कटरा में मुफ्त RFID पर्ची बनेगी।',
      source: 'local_offline',
    };
  }
  if (q.includes('sim') || q.includes('jio') || q.includes('airtel') || q.includes('wifi') || q.includes('सिम')) {
    return {
      answer_en:
        'Prepaid SIMs stop at Lakhanpur. Jio Store is at Bahu Plaza (1 km from Station) & Airtel Store at Gandhi Nagar (bring Aadhaar + hotel slip). Station Platform 1 has RailWire Free Wi-Fi.',
      answer_hi:
        'लखनपुर के बाद प्रीपेड सिम बंद हो जाता है। बहू प्लाजा में जियो स्टोर और गांधी नगर में एयरटेल स्टोर है (आधार + होटल स्लिप ले जाएं)। स्टेशन पर RailWire फ्री वाई-फाई है।',
      source: 'local_offline',
    };
  }
  if (q.includes('112') || q.includes('sos') || q.includes('emergency') || q.includes('पुलिस')) {
    return {
      answer_en:
        'Dial 112 (Police/Fire/Medical) or 108 (Ambulance) — 112 works even with NO SIM! Katra Helpline: 1800-180-7212.',
      answer_hi:
        'बिना सिम के भी 112 और 108 पर कॉल लगेगा! कटरा हेल्पलाइन: 1800-180-7212।',
      source: 'local_offline',
    };
  }
  if (q.includes('cash') || q.includes('atm') || q.includes('upi') || q.includes('पैसे')) {
    return {
      answer_en:
        'UPI fails without internet. Keep ₹1,500–₹3,000 cash + ₹10/₹20/₹50 small notes. ATMs are inside Jammu Tawi Station & Bahu Plaza.',
      answer_hi:
        'बिना इंटरनेट UPI नहीं चलेगा। ₹1,500–₹3,000 नकद और छोटे नोट रखें। स्टेशन के अंदर SBI और J&K बैंक एटीएम हैं।',
      source: 'local_offline',
    };
  }
  return {
    answer_en:
      'Tap the big picture cards below: 🚌 Fair Fare Meter (Katra E-Bus ₹70–₹110, City Matador ₹15–₹25), 📶 Jio/Airtel/Wi-Fi hubs, 🗣️ Dogri Voice Cards, and 🆘 112 Emergency + Offline QR.',
    answer_hi:
      'नीचे बड़े कार्ड दबाएं: 🚌 सही किराया (कटरा ई-बस ₹70–₹110, मेटाडोर ₹15–₹25), 📶 जियो/एयरटेल/वाई-फाई, 🗣️ डोगरी बोलचाल और 🆘 112 + QR कार्ड।',
    source: 'local_offline',
  };
}
