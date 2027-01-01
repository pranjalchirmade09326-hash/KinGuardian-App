export type ParentLanguageCode = 'en' | 'hi' | 'ta' | 'te' | 'kn' | 'mr' | 'bn';

export interface ParentLanguageOption {
  code: ParentLanguageCode;
  label: string;
  nativeLabel: string;
}

export const PARENT_LANGUAGES: ParentLanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' }
];

export interface ParentStrings {
  greetingMorning: string;
  greetingAfternoon: string;
  greetingEvening: string;
  howFeeling: string;
  good: string;
  okay: string;
  notWell: string;
  medicinesToday: string;
  markTaken: string;
  askAiTitle: string;
  askAiSub: string;
  devicesTitle: string;
  documentsTitle: string;
  callFamily: string;
}

export const PARENT_TRANSLATIONS: Record<ParentLanguageCode, ParentStrings> = {
  en: {
    greetingMorning: 'Good morning',
    greetingAfternoon: 'Good afternoon',
    greetingEvening: 'Good evening',
    howFeeling: 'How are you feeling today?',
    good: 'Good',
    okay: 'Okay',
    notWell: 'Not Well',
    medicinesToday: "Today's Medicines",
    markTaken: 'Taken',
    askAiTitle: 'Ask KinGuardian AI',
    askAiSub: 'Speak or tap a question',
    devicesTitle: 'My Health Devices',
    documentsTitle: 'Send Health Paper',
    callFamily: 'Call Family'
  },
  hi: {
    greetingMorning: 'सुप्रभात',
    greetingAfternoon: 'नमस्कार',
    greetingEvening: 'शुभ संध्या',
    howFeeling: 'आज आप कैसा महसूस कर रहे हैं?',
    good: 'अच्छा',
    okay: 'ठीक है',
    notWell: 'तबीयत ठीक नहीं',
    medicinesToday: 'आज की दवाइयाँ',
    markTaken: 'दवाई ली',
    askAiTitle: 'KinGuardian AI से पूछें',
    askAiSub: 'बोलें या सवाल चुनें',
    devicesTitle: 'मेरे हेल्थ डिवाइस',
    documentsTitle: 'रिपोर्ट भेजें',
    callFamily: 'परिवार को कॉल करें'
  },
  ta: {
    greetingMorning: 'காலை வணக்கம்',
    greetingAfternoon: 'மதிய வணக்கம்',
    greetingEvening: 'மாலை வணக்கம்',
    howFeeling: 'இன்று நீங்கள் எப்படி உணர்கிறீர்கள்?',
    good: 'நன்று',
    okay: 'பரவாயில்லை',
    notWell: 'உடல்நிலை சரியில்லை',
    medicinesToday: 'இன்றைய மருந்துகள்',
    markTaken: 'எடுத்தேன்',
    askAiTitle: 'KinGuardian AI-யிடம் கேளுங்கள்',
    askAiSub: 'பேசுங்கள் அல்லது கேள்வியைத் தட்டுங்கள்',
    devicesTitle: 'என் சுகாதார சாதனங்கள்',
    documentsTitle: 'மருத்துவ அறிக்கை அனுப்பு',
    callFamily: 'குடும்பத்தை அழைக்கவும்'
  },
  te: {
    greetingMorning: 'శుభోదయం',
    greetingAfternoon: 'శుభ మధ్యాహ్నం',
    greetingEvening: 'శుభ సాయంత్రం',
    howFeeling: 'ఈరోజు మీ ఆరోగ్యం ఎలా ఉంది?',
    good: 'బాగుంది',
    okay: 'పర్వాలేదు',
    notWell: 'బాగాలేదు',
    medicinesToday: 'ఈరోజు మందులు',
    markTaken: 'వేసుకున్నాను',
    askAiTitle: 'KinGuardian AI ని అడగండి',
    askAiSub: 'మాట్లాడండి లేదా ప్రశ్న ఎంచుకోండి',
    devicesTitle: 'నా ఆరోగ్య పరికరాలు',
    documentsTitle: 'రిపోర్ట్ పంపండి',
    callFamily: 'కుటుంబానికి కాల్ చేయండి'
  },
  kn: {
    greetingMorning: 'ಶುಭೋದಯ',
    greetingAfternoon: 'ಶುಭ ಮಧ್ಯಾಹ್ನ',
    greetingEvening: 'ಶುಭ ಸಂಜೆ',
    howFeeling: 'ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಅನಿಸುತ್ತಿದೆ?',
    good: 'ಚೆನ್ನಾಗಿದೆ',
    okay: 'ಪರವಾಗಿಲ್ಲ',
    notWell: 'ಸರಿಯಿಲ್ಲ',
    medicinesToday: 'ಇಂದಿನ ಔಷಧಿಗಳು',
    markTaken: 'ತೆಗೆದುಕೊಂಡೆ',
    askAiTitle: 'KinGuardian AI ಕೇಳಿ',
    askAiSub: 'ಮಾತನಾಡಿ ಅಥವಾ ಪ್ರಶ್ನೆ ಆಯ್ಕೆಮಾಡಿ',
    devicesTitle: 'ನನ್ನ ಆರೋಗ್ಯ ಸಾಧನಗಳು',
    documentsTitle: 'ವರದಿ ಕಳುಹಿಸಿ',
    callFamily: 'ಕುಟುಂಬಕ್ಕೆ ಕರೆ ಮಾಡಿ'
  },
  mr: {
    greetingMorning: 'सुप्रभात',
    greetingAfternoon: 'नमस्कार',
    greetingEvening: 'शुभ संध्याकाळ',
    howFeeling: 'आज तुम्हाला कसे वाटत आहे?',
    good: 'छान',
    okay: 'ठीक आहे',
    notWell: 'बरे वाटत नाही',
    medicinesToday: 'आजची औषधे',
    markTaken: 'घेतले',
    askAiTitle: 'KinGuardian AI ला विचारा',
    askAiSub: 'बोला किंवा प्रश्न निवडा',
    devicesTitle: 'माझी आरोग्य उपकरणे',
    documentsTitle: 'रिपोर्ट पाठवा',
    callFamily: 'कुटुंबाला कॉल करा'
  },
  bn: {
    greetingMorning: 'সুপ্রভাত',
    greetingAfternoon: 'শুভ অপরাহ্ণ',
    greetingEvening: 'শুভ সন্ধ্যা',
    howFeeling: 'আজ আপনার কেমন লাগছে?',
    good: 'ভালো',
    okay: 'মোটামুটি',
    notWell: 'ভালো লাগছে না',
    medicinesToday: 'আজকের ওষুধ',
    markTaken: 'খেয়েছি',
    askAiTitle: 'KinGuardian AI-কে জিজ্ঞাসা করুন',
    askAiSub: 'বলুন বা প্রশ্ন বেছে নিন',
    devicesTitle: 'আমার স্বাস্থ্য ডিভাইস',
    documentsTitle: 'রিপোর্ট পাঠান',
    callFamily: 'পরিবারকে কল করুন'
  }
};

export const PARENT_LANG_STORAGE_KEY = '@kinguardian_parent_language';
