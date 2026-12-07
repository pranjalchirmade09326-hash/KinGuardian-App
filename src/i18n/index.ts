import { en, TranslationType } from './en';

type RecursivePartial<T> = {
  [P in keyof T]?: RecursivePartial<T[P]>;
};

// Stub dictionaries for the requested Indian languages to show architecture preparedness
const ta: RecursivePartial<TranslationType> = {
  parentHome: {
    greeting: 'காலை வணக்கம் ❤️',
    syncReassurance: 'அனைத்தும் குடும்பத்துடன் ஒத்திசைக்கப்பட்டுள்ளது',
    howAreYouFeeling: 'இன்று நீங்கள் எப்படி உணருகிறீர்கள்?',
    feelingGood: 'நன்று',
    feelingOkay: 'பரவாயில்லை',
    feelingNotWell: 'சரியில்லை',
    medicinesLabel: 'இன்றைய மருந்துகள்',
    appointmentLabel: 'அடுத்த சந்திப்பு',
    talkToKinGuardian: 'KinGuardian உடன் பேசுங்கள்',
    sendUpdate: 'புதுப்பிப்பை அனுப்பு',
    checkInAgain: 'மீண்டும் சரிபார்க்கவும்',
    quickMedicines: 'மருந்துகள்',
    quickAppointments: 'சந்திப்புகள்',
    quickCheckIn: 'நலன் பதிவு',
    quickAsk: 'கேளுங்கள்',
    healthDevicesLabel: 'என் மருத்துவ சாதனங்கள்'
  }
};

const hi: RecursivePartial<TranslationType> = {
  parentHome: {
    greeting: 'नमस्ते ❤️',
    howAreYouFeeling: 'आज आप कैसा महसूस कर रहे हैं?',
    feelingGood: 'अच्छा',
    feelingOkay: 'ठीक',
    feelingNotWell: 'तबीयत ठीक नहीं',
    medicinesLabel: 'आज की दवाइयाँ',
    appointmentLabel: 'अगली डॉक्टर विज़िट',
    talkToKinGuardian: 'KinGuardian से बात करें',
    sendUpdate: 'अपडेट भेजें',
    checkInAgain: 'फिर से जाँच करें',
    quickMedicines: 'दवाइयाँ',
    quickAppointments: 'अपॉइंटमेंट',
    quickCheckIn: 'चेक-इन',
    quickAsk: 'पूछें',
    healthDevicesLabel: 'मेरे हेल्थ डिवाइस'
  }
};

const mr: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'आज तुम्हाला कसे वाटत आहे?',
    feelingGood: 'छान',
    feelingOkay: 'ठीक आहे',
    feelingNotWell: 'बरे वाटत नाही',
    medicinesLabel: 'आजची औषधे',
    appointmentLabel: 'पुढची डॉक्टर भेट',
    quickMedicines: 'औषधे',
    quickAppointments: 'अपॉइंटमेंट',
    quickCheckIn: 'चेक-इन',
    quickAsk: 'विचारा',
    healthDevicesLabel: 'माझी आरोग्य उपकरणे'
  }
};

const te: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'ఈరోజు మీరు ఎలా ఉన్నారు?',
    feelingGood: 'బాగుంది',
    feelingOkay: 'పర్వాలేదు',
    feelingNotWell: 'బాగోలేదు',
    medicinesLabel: 'ఈరోజు మందులు',
    appointmentLabel: 'తదుపరి అపాయింట్‌మెంట్',
    quickMedicines: 'మందులు',
    quickAppointments: 'అపాయింట్‌మెంట్లు',
    quickCheckIn: 'చెక్-ఇన్',
    quickAsk: 'అడగండి',
    healthDevicesLabel: 'నా ఆరోగ్య పరికరాలు'
  }
};

const bn: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'আজ আপনার কেমন লাগছে?',
    feelingGood: 'ভালো',
    feelingOkay: 'ঠিক আছে',
    feelingNotWell: 'ভালো নেই',
    medicinesLabel: 'আজকের ওষুধ',
    appointmentLabel: 'পরবর্তী অ্যাপয়েন্টমেন্ট',
    quickMedicines: 'ওষুধ',
    quickAppointments: 'অ্যাপয়েন্টমেন্ট',
    quickCheckIn: 'চেক-ইন',
    quickAsk: 'জিজ্ঞাসা করুন',
    healthDevicesLabel: 'আমার হেলথ ডিভাইস'
  }
};

const gu: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'આજે તમને કેવું લાગે છે?',
    feelingGood: 'સારું',
    feelingOkay: 'ઠીક છે',
    feelingNotWell: 'સારું નથી',
    medicinesLabel: 'આજની દવાઓ',
    appointmentLabel: 'આગામી મુલાકાત',
    quickMedicines: 'દવાઓ',
    quickAppointments: 'મુલાકાત',
    quickCheckIn: 'ચેક-ઇન',
    quickAsk: 'પૂછો',
    healthDevicesLabel: 'મારા હેલ્થ ડિવાઇસ'
  }
};

const kn: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಅನಿಸುತ್ತಿದೆ?',
    feelingGood: 'ಚೆನ್ನಾಗಿದೆ',
    feelingOkay: 'ಪರವಾಗಿಲ್ಲ',
    feelingNotWell: 'ಸರಿಯಿಲ್ಲ',
    medicinesLabel: 'ಇಂದಿನ ಔಷಧಿಗಳು',
    appointmentLabel: 'ಮುಂದಿನ ಭೇಟಿ',
    quickMedicines: 'ಔಷಧಿಗಳು',
    quickAppointments: 'ಭೇಟಿಗಳು',
    quickCheckIn: 'ಚೆಕ್-ಇನ್',
    quickAsk: 'ಕೇಳಿ',
    healthDevicesLabel: 'ನನ್ನ ಆರೋಗ್ಯ ಸಾಧನಗಳು'
  }
};

const ml: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'ഇന്ന് നിങ്ങൾക്ക് എങ്ങനെ തോന്നുന്നു?',
    feelingGood: 'നന്ന്',
    feelingOkay: 'കുഴപ്പമില്ല',
    feelingNotWell: 'സുഖമില്ല',
    medicinesLabel: 'ഇന്നത്തെ മരുന്നുകൾ',
    appointmentLabel: 'അടുത്ത സന്ദർശനം',
    quickMedicines: 'മരുന്നുകൾ',
    quickAppointments: 'അപ്പോയിന്റ്മെന്റ്',
    quickCheckIn: 'ചെക്ക്-ഇൻ',
    quickAsk: 'ചോദിക്കൂ',
    healthDevicesLabel: 'എന്റെ ഹെൽത്ത് ഉപകരണങ്ങൾ'
  }
};

const pa: RecursivePartial<TranslationType> = {
  parentHome: {
    howAreYouFeeling: 'ਅੱਜ ਤੁਸੀਂ ਕਿਵੇਂ ਮਹਿਸੂਸ ਕਰ ਰਹੇ ਹੋ?',
    feelingGood: 'ਵਧੀਆ',
    feelingOkay: 'ਠੀਕ ਹੈ',
    feelingNotWell: 'ਠੀਕ ਨਹੀਂ',
    medicinesLabel: 'ਅੱਜ ਦੀਆਂ ਦਵਾਈਆਂ',
    appointmentLabel: 'ਅਗਲੀ ਮੁਲਾਕਾਤ',
    quickMedicines: 'ਦਵਾਈਆਂ',
    quickAppointments: 'ਅਪਾਇੰਟਮੈਂਟ',
    quickCheckIn: 'ਚੈੱਕ-ਇਨ',
    quickAsk: 'ਪੁੱਛੋ',
    healthDevicesLabel: 'ਮੇਰੇ ਹੈਲਥ ਡਿਵਾਈਸ'
  }
};

const dictionaries: Record<string, any> = {
  en,
  ta,
  hi,
  te,
  kn,
  ml,
  mr,
  bn,
  gu,
  pa
};

let currentLanguage = 'en';
const listeners = new Set<(lang: string) => void>();

export function setLanguage(lang: string) {
  if (dictionaries[lang]) {
    currentLanguage = lang;
    listeners.forEach((cb) => cb(lang));
  }
}

export function subscribeLanguage(cb: (lang: string) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getLanguage(): string {
  return currentLanguage;
}

/**
 * Lightweight resolver function for localized strings
 * Supports dot-notation, e.g. t('parentHome.greeting')
 */
export function t(key: string): string {
  const parts = key.split('.');

  // Resolve key path in current language dictionary
  let currentObj = dictionaries[currentLanguage];
  for (const part of parts) {
    if (currentObj && typeof currentObj === 'object') {
      currentObj = currentObj[part];
    } else {
      currentObj = undefined;
    }
  }

  // Fallback to English dictionary if not found in target language
  if (currentObj === undefined && currentLanguage !== 'en') {
    let fallbackObj = dictionaries['en'];
    for (const part of parts) {
      if (fallbackObj && typeof fallbackObj === 'object') {
        fallbackObj = fallbackObj[part];
      } else {
        fallbackObj = undefined;
      }
    }
    return typeof fallbackObj === 'string' ? fallbackObj : key;
  }

  return typeof currentObj === 'string' ? currentObj : key;
}
