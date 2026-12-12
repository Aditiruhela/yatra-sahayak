/**
 * Translations for the 22 Scheduled Official Languages of India
 * (Eighth Schedule of the Constitution of India).
 * Each language provides authentic translations for brand, navigation, hero,
 * darshan slots, guidelines, booking, my bookings, and login portal.
 */

export const SA_LOCALE = {
  brand: { title: 'यात्रा सहायकः', subtitle: 'श्री कृष्ण जन्मभूमिः • मथुरा' },
  nav: {
    home: 'गृहम्',
    book: 'दर्शनं आरक्षयतु',
    guidelines: 'नियमावली',
    myBookings: 'मम आरक्षणाणि',
    help: 'साहाय्यम्',
    checkin: 'द्वार प्रवेशः',
    counter: 'काउन्टर पटलम्',
    insights: 'व्यवस्थापक फलकम्',
    assistant: 'एआई सहायकः',
    loginSignup: 'प्रवेशः / पञ्जीकरणम्',
    logout: 'निर्गमनम्'
  },
  hero: {
    badge: 'प्रामाणिकं दर्शन आरक्षण पोर्टलम्',
    title: 'श्री कृष्ण जन्मभूमि दर्शनम्',
    location: 'मथुरा, उत्तर प्रदेशः',
    description: 'श्री कृष्ण जन्मभूमि मन्दिराय स्वस्य दर्शन समयं आरक्षयतु, सुखदं सुरक्षितं च दर्शनम् प्राप्नोतु।',
    primaryCta: 'अधुना दर्शनं आरक्षयतु',
    secondaryCta: 'उपलब्धतां पश्यतु'
  },
  features: {
    onlineBooking: { title: 'ऑनलाइन आरक्षणम्', subtitle: 'सरलं त्वरितं च' },
    verifiedSecure: { title: 'प्रमाणितं सुरक्षितं च', subtitle: 'प्रामाणिकं पोर्टलम्' },
    qrPass: { title: 'डिजिटल QR पत्रम्', subtitle: 'सुगम प्रवेशः' },
    crowdForecast: { title: 'जनसंमर्द अनुमानम्', subtitle: 'यात्रा योजनां रचयतु' }
  },
  slotsSection: {
    heading: 'उपलब्धाः दर्शन अवसराः',
    morning: { title: 'प्रातःकाल दर्शनम्', subtitle: 'प्रातः', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'सायङ्काल दर्शनम्', subtitle: 'सायम्', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'विशेष पर्वाणि उत्सवाः च', subtitle: 'रात्रौ पर्यन्तम्', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '५-दिवसीय संमर्द अनुमानम्', subtitle: 'भीड़ अनुमान व समय सलाह' }
  },
  guidelines: {
    pageTitle: 'यात्री दर्शन नियमावली',
    pageIntro: 'श्री कृष्ण जन्मभूमि मन्दिरे प्रवेश नियमाः, सुरक्षा व्यवस्था, वरिष्ठ नागरिक साहाय्यम् आरती समयः च।',
    bookNow: 'दर्शन आरक्षणाया गच्छतु',
    aartiHeading: 'दैनिक मन्दिर आरती समय-सारिणी',
    aartiList: [
      { name: 'मङ्गला आरती', time: '05:30 AM', session: 'प्रातः' },
      { name: 'शृङ्गार आरती', time: '08:00 AM', session: 'प्रातः' },
      { name: 'राजभोग आरती', time: '11:45 AM', session: 'प्रातः' },
      { name: 'सन्ध्या आरती', time: '06:30 PM', session: 'सायम्' },
      { name: 'शयन आरती', time: '09:15 PM', session: 'सायम्' }
    ]
  },
  login: {
    pageTitle: 'पोर्टल प्रवेशः',
    pageIntro: 'श्री कृष्ण जन्मभूमि दर्शन यात्रा सहायक पोर्टलम्',
    devoteeTab: 'भक्तः / यात्री',
    staffTab: 'कर्मचारी / व्यवस्थापकः',
    familyCodeTab: 'कुटुम्ब संकेतेन प्रवेशः',
    otpTab: 'चलभाष OTP द्वारा प्रवेशः',
    familyCodeLabel: 'कुटुम्ब संकेत संख्या (६ अक्षराणि)',
    phoneLabel: 'पञ्जीकृत चलभाष संख्या',
    signInDevotee: 'भक्त रूपेण प्रविशतु',
    signingIn: 'प्रवेशः क्रियते...',
    otpPhoneLabel: '१०-अङ्कीया चलभाष संख्या',
    sendOtp: 'OTP प्रेषयतु',
    sendingOtp: 'प्रेष्यते...',
    otpCodeLabel: '६-अङ्कीय OTP लिखतु',
    verifyOtp: 'सत्याप्य प्रविशतु',
    verifying: 'सत्याप्यते...',
    staffUsernameLabel: 'कर्मचारी नाम',
    staffPasswordLabel: 'कूटशब्दः (Password)',
    signInStaff: 'कर्मचारी प्रवेशः'
  },
  booking: {
    pageTitle: 'स्वस्य दर्शनं आरक्षयतु',
    pageIntro: 'श्री कृष्ण जन्मभूमि दर्शनार्थं तिथिं समयं च चिनोतु, कुटुम्ब विवरणं योजयतु डिजिटल पत्रं लभतु च।',
    timeSlotSection: '२. दर्शन समय अवसरः',
    confirmCta: 'आरक्षणं पुष्टीकरोतु QR पत्रं प्राप्नोतु च',
    confirmingCta: 'आरक्षणं क्रियते...',
    guestBanner: 'कुटुम्ब विवरणं स्वयमेव पूरयितुं प्रविशतु।'
  },
  myBookings: {
    pageTitle: 'मम आरक्षणाणि दर्शन पत्रं च',
    pageIntro: 'पञ्जीकृत चलभाष संख्या अथवा कुटुम्ब संकेतेन स्वस्य दर्शन पत्राणि पश्यतु।',
    refreshBtn: 'नवीकरोतु',
    findBtn: 'मम आरक्षणाणि पश्यतु',
    upcomingHeading: 'आगामी दर्शन पत्राणि',
    previousHeading: 'पूर्वाणि / निरस्तीकृतानि पत्राणि',
    noBookings: 'किमपि आरक्षणं न लब्धम्।',
    cancelBtn: 'आरक्षणं निरसयतु',
    viewQrBtn: 'QR पत्रं पश्यतु'
  }
};

export const TE_LOCALE = {
  brand: { title: 'యాత్రా సహాయక్', subtitle: 'శ్రీ కృష్ణ జన్మభూమి • మథుర' },
  nav: {
    home: 'హోమ్',
    book: 'దర్శనం బుక్ చేయండి',
    guidelines: 'మార్గదర్శకాలు',
    myBookings: 'నా బుకింగ్స్',
    help: 'సహాయం',
    checkin: 'గేట్ చెక్-ఇన్',
    counter: 'కౌంటర్ డెస్క్',
    insights: 'అడ్మిన్ డ్యాష్‌బోర్డ్',
    assistant: 'AI సహాయక్',
    loginSignup: 'లాగిన్ / సైన్ అప్',
    logout: 'లాగౌట్'
  },
  hero: {
    badge: 'అధికారిక దర్శన బుకింగ్ పోర్టల్',
    title: 'శ్రీ కృష్ణ జన్మభూమి దర్శనం',
    location: 'మథుర, ఉత్తర ప్రదేశ్',
    description: 'శ్రీ కృష్ణ జన్మభూమి ఆలయం కోసం ఆన్‌లైన్ దర్శన స్లాట్‌ను బుక్ చేసుకోండి మరియు సౌకర్యవంతమైన, సురక్షితమైన దర్శనాన్ని పొందండి.',
    primaryCta: 'ఇప్పుడే దర్శనం బుక్ చేయండి',
    secondaryCta: 'లభ్యతను తనిఖీ చేయండి'
  },
  features: {
    onlineBooking: { title: 'ఆన్‌లైన్ స్లాట్ బుకింగ్', subtitle: 'సులభం & వేగవంతం' },
    verifiedSecure: { title: 'ధృవీకరించబడిన & సురక్షితం', subtitle: 'అధికారిక పోర్టల్' },
    qrPass: { title: 'డిజిటల్ QR పాస్', subtitle: 'సులభతర ప్రవేశం' },
    crowdForecast: { title: 'రద్దీ అంచనా', subtitle: 'యాత్రను ప్లాన్ చేయండి' }
  },
  slotsSection: {
    heading: 'అందుబాటులో ఉన్న దర్శన స్లాట్లు',
    morning: { title: 'ప్రాతఃకాల దర్శనం', subtitle: 'ఉదయం', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'సాయంకాల దర్శనం', subtitle: 'సాయంత్రం', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'విశేష పర్వదినాలు & పండుగలు', subtitle: 'రాత్రి వరకు', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '5-రోజుల రద్దీ అంచనా', subtitle: 'రద్దీ అంచనా & స్లాట్ సలహా' }
  },
  guidelines: {
    pageTitle: 'యాత్రికుల దర్శన మార్గదర్శకాలు',
    pageIntro: 'శ్రీ కృష్ణ జన్మభూమి ఆలయ ప్రవేశ నియమాలు, లాకర్ సదుపాయం, సీనియర్ సిటిజన్ సహాయం మరియు హారతి సమయాలు.',
    bookNow: 'దర్శన బుకింగ్‌కు వెళ్లండి',
    aartiHeading: 'రోజువారీ ఆలయ హారతి సమయాలు',
    aartiList: [
      { name: 'మంగళ హారతి', time: '05:30 AM', session: 'ఉదయం' },
      { name: 'శృంగార హారతి', time: '08:00 AM', session: 'ఉదయం' },
      { name: 'రాజభోగ హారతి', time: '11:45 AM', session: 'ఉదయం' },
      { name: 'సంధ్యా హారతి', time: '06:30 PM', session: 'సాయంత్రం' },
      { name: 'శయన హారతి', time: '09:15 PM', session: 'సాయంత్రం' }
    ]
  },
  login: {
    pageTitle: 'పోర్టల్ లాగిన్',
    pageIntro: 'శ్రీ కృష్ణ జన్మభూమి దర్శన యాత్రా సహాయక్ పోర్టల్',
    devoteeTab: 'భక్తులు / యాత్రికులు',
    staffTab: 'సిబ్బంది / అడ్మిన్',
    familyCodeTab: 'ఫ్యామిలీ కోడ్ లాగిన్',
    otpTab: 'మొబైల్ OTP లాగిన్',
    familyCodeLabel: 'ఫ్యామిలీ కోడ్ (6 అక్షరాలు)',
    phoneLabel: 'రిజిస్టర్డ్ మొబైల్ నంబర్',
    signInDevotee: 'భక్తుడిగా లాగిన్ చేయండి',
    signingIn: 'లాగిన్ అవుతోంది...',
    otpPhoneLabel: '10-అంకెల మొబైల్ నంబర్',
    sendOtp: 'OTP పంపండి',
    sendingOtp: 'పంపుతోంది...',
    otpCodeLabel: '6-అంకెల OTP నమోదు చేయండి',
    verifyOtp: 'OTP ధృవీకరించి లాగిన్ అవ్వండి',
    verifying: 'ధృవీకరిస్తోంది...',
    staffUsernameLabel: 'సిబ్బంది యూజర్‌నేమ్',
    staffPasswordLabel: 'పాస్‌వర్డ్',
    signInStaff: 'సిబ్బంది లాగిన్'
  },
  booking: {
    pageTitle: 'మీ దర్శనం బుక్ చేసుకోండి',
    pageIntro: 'తేదీ మరియు సమయం ఎంచుకోండి, కుటుంబ సభ్యుల వివరాలు నమోదు చేయండి మరియు డిజిటల్ QR పాస్ పొందండి.',
    timeSlotSection: '2. దర్శన సమయ స్లాట్',
    confirmCta: 'బుకింగ్ నిర్ధారించండి & QR పాస్ పొందండి',
    confirmingCta: 'నిర్ధారిస్తోంది...',
    guestBanner: 'వివరాలు ఆటో-ఫిల్ కావడానికి లాగిన్ అవ్వండి.'
  },
  myBookings: {
    pageTitle: 'నా బుకింగ్స్ & దర్శన పాస్',
    pageIntro: 'మీ రిజిస్టర్డ్ మొబైల్ లేదా ఫ్యామిలీ కోడ్ ద్వారా మీ దర్శన పాస్‌లను చూడండి.',
    refreshBtn: 'రిఫ్రెష్ చేయండి',
    findBtn: 'నా బుకింగ్స్ చూడండి',
    upcomingHeading: 'రాబోయే దర్శన పాస్‌లు',
    previousHeading: 'గత / రద్దు చేసిన పాస్‌లు',
    noBookings: 'ఎలాంటి బుకింగ్స్ కనుగొనబడలేదు.',
    cancelBtn: 'రద్దు చేయండి',
    viewQrBtn: 'QR పాస్ చూడండి'
  }
};

export const TA_LOCALE = {
  brand: { title: 'யாத்ரா சஹாயக்', subtitle: 'ஸ்ரீ கிருஷ்ண ஜென்மபூமி • மதுரா' },
  nav: {
    home: 'முகப்பு',
    book: 'தரிசனம் முன்பதிவு',
    guidelines: 'வழிகாட்டுதல்கள்',
    myBookings: 'எனது முன்பதிவுகள்',
    help: 'உதவி',
    checkin: 'நுழைவு சரிபார்ப்பு',
    counter: 'கவுண்டர் தளம்',
    insights: 'நிர்வாக பலகை',
    assistant: 'AI உதவியாளர்',
    loginSignup: 'உள்நுழை / பதிவு செய்',
    logout: 'வெளியேறு'
  },
  hero: {
    badge: 'அதிகாரப்பூர்வ தரிசன முன்பதிவு தளம்',
    title: 'ஸ்ரீ கிருஷ்ண ஜென்மபூமி தரிசனம்',
    location: 'மதுரா, உத்தரப் பிரதேசம்',
    description: 'ஸ்ரீ கிருஷ்ண ஜென்மபூமி கோயிலுக்கு ஆன்லைன் தரிசன நேரத்தை முன்பதிவு செய்து இனிமையான, பாதுகாப்பான தரிசன அனுபவத்தைப் பெறுங்கள்.',
    primaryCta: 'இப்போதே முன்பதிவு செய்யுங்கள்',
    secondaryCta: 'இருப்புநிலையை பார்க்க'
  },
  features: {
    onlineBooking: { title: 'ஆன்லைன் முன்பதிவு', subtitle: 'எளிதானது & விரைவானது' },
    verifiedSecure: { title: 'பாதுகாப்பானது', subtitle: 'அதிகாரப்பூர்வ தளம்' },
    qrPass: { title: 'டிஜிட்டல் QR பாஸ்', subtitle: 'சிரமமற்ற நுழைவு' },
    crowdForecast: { title: 'கூட்ட நெரிசல் கணிப்பு', subtitle: 'பயணத்தை திட்டமிடுங்கள்' }
  },
  slotsSection: {
    heading: 'கிடைக்கும் தரிசன நேரங்கள்',
    morning: { title: 'காலை தரிசனம்', subtitle: 'காலை', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'மாலை தரிசனம்', subtitle: 'மாலை', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'சிறப்பு திருவிழாக்கள்', subtitle: 'இரவு வரை', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '5-நாள் கூட்ட கணிப்பு', subtitle: 'கூட்ட கணிப்பு & ஆலோசனை' }
  },
  guidelines: {
    pageTitle: 'பக்தர்களுக்கான தரிசன வழிகாட்டுதல்கள்',
    pageIntro: 'ஸ்ரீ கிருஷ்ண ஜென்மபூமி கோயில் நுழைவு விதிகள், லாக்கர் வசதி, முதியோர் உதவி மற்றும் ஆரத்தி நேரங்கள்.',
    bookNow: 'தரிசனம் முன்பதிவு செய்க',
    aartiHeading: 'தினசரி கோயில் ஆரத்தி அட்டவணை',
    aartiList: [
      { name: 'மங்கள ஆரத்தி', time: '05:30 AM', session: 'காலை' },
      { name: 'சிருங்கார ஆரத்தி', time: '08:00 AM', session: 'காலை' },
      { name: 'ராஜபோக ஆரத்தி', time: '11:45 AM', session: 'காலை' },
      { name: 'சந்தியா ஆரத்தி', time: '06:30 PM', session: 'மாலை' },
      { name: 'சயன ஆரத்தி', time: '09:15 PM', session: 'மாலை' }
    ]
  },
  login: {
    pageTitle: 'போர்ட்டல் உள்நுழைவு',
    pageIntro: 'ஸ்ரீ கிருஷ்ண ஜென்மபூமி தரிசன யாத்ரா சஹாயக் தளம்',
    devoteeTab: 'பக்தர்கள் / யாத்ரீகர்கள்',
    staffTab: 'பணியாளர்கள் / நிர்வாகம்',
    familyCodeTab: 'குடும்பக் குறியீடு உள்நுழைவு',
    otpTab: 'மொபைல் OTP உள்நுழைவு',
    familyCodeLabel: 'குடும்பக் குறியீடு (6 எழுத்துகள்)',
    phoneLabel: 'பதிவுசெய்த மொபைல் எண்',
    signInDevotee: 'பக்தராக உள்நுழையவும்',
    signingIn: 'உள்நுழைகிறது...',
    otpPhoneLabel: '10-இலக்க மொபைல் எண்',
    sendOtp: 'OTP அனுப்புக',
    sendingOtp: 'அனுப்பப்படுகிறது...',
    otpCodeLabel: '6-இலக்க OTP ஐ உள்ளிடவும்',
    verifyOtp: 'சரிபார்த்து உள்நுழையவும்',
    verifying: 'சரிபார்க்கிறது...',
    staffUsernameLabel: 'பணியாளர் பயனர் பெயர்',
    staffPasswordLabel: 'கடவுச்சொல்',
    signInStaff: 'பணியாளர் உள்நுழைவு'
  },
  booking: {
    pageTitle: 'உங்கள் தரிசனத்தை முன்பதிவு செய்யுங்கள்',
    pageIntro: 'தேதி மற்றும் நேரத்தைத் தேர்வுசெய்து, குடும்ப விவரங்களை உள்ளிட்டு டிஜிட்டல் QR பாஸைப் பெறுங்கள்.',
    timeSlotSection: '2. தரிசன நேரம்',
    confirmCta: 'முன்பதிவை உறுதிசெய்து QR பாஸ் பெறவும்',
    confirmingCta: 'உறுதிப்படுத்தப்படுகிறது...',
    guestBanner: 'விவரங்களை தானாக நிரப்ப உள்நுழையவும்.'
  },
  myBookings: {
    pageTitle: 'எனது முன்பதிவுகள் & தரிசன பாஸ்',
    pageIntro: 'உங்கள் பதிவுசெய்த மொபைல் எண் அல்லது குடும்பக் குறியீடு மூலம் தரிசன பாஸ்களைக் காண்க.',
    refreshBtn: 'புதுப்பிக்கவும்',
    findBtn: 'முன்பதிவுகளைப் பார்க்கவும்',
    upcomingHeading: 'வரவிருக்கும் தரிசன பாஸ்கள்',
    previousHeading: 'கடந்த / ரத்துசெய்யப்பட்ட பாஸ்கள்',
    noBookings: 'முன்பதிவுகள் எதுவும் இல்லை.',
    cancelBtn: 'ரத்து செய்',
    viewQrBtn: 'QR பாஸ் பார்க்கவும்'
  }
};

export const KN_LOCALE = {
  brand: { title: 'ಯಾತ್ರಾ ಸಹಾಯಕ', subtitle: 'ಶ್ರೀ ಕೃಷ್ಣ ಜನ್ಮಭೂಮಿ • ಮಥುರಾ' },
  nav: {
    home: 'ಮುಖಪುಟ',
    book: 'ದರ್ಶನ ಬುಕ್ ಮಾಡಿ',
    guidelines: 'ಮಾರ್ಗಸೂಚಿಗಳು',
    myBookings: 'ನನ್ನ ಬುಕಿಂಗ್ಸ್',
    help: 'ಸಹಾಯ',
    checkin: 'ಗೇಟ್ ತಪಾಸಣೆ',
    counter: 'ಕೌಂಟರ್ ಡೆಸ್ಕ್',
    insights: 'ಆಡಳಿತ ಮಂಡಳಿ',
    assistant: 'AI ಸಹಾಯಕ',
    loginSignup: 'ಲಾಗಿನ್ / ಸೈನ್ ಅಪ್',
    logout: 'ಲಾಗೌಟ್'
  },
  hero: {
    badge: 'ಅಧಿಕೃತ ದರ್ಶನ ಬುಕಿಂಗ್ ಪೋರ್ಟಲ್',
    title: 'ಶ್ರೀ ಕೃಷ್ಣ ಜನ್ಮಭೂಮಿ ದರ್ಶನ',
    location: 'ಮಥುರಾ, ಉತ್ತರ ಪ್ರದೇಶ',
    description: 'ಶ್ರೀ ಕೃಷ್ಣ ಜನ್ಮಭೂಮಿ ಮಂದಿರಕ್ಕಾಗಿ ಆನ್‌ಲೈನ್ ದರ್ಶನ ಸಮಯ ಕಾಯ್ದಿರಿಸಿ ಮತ್ತು ಸುಗಮ ದರ್ಶನ ಪಡೆಯಿರಿ.',
    primaryCta: 'ಈಗಲೇ ದರ್ಶನ ಬುಕ್ ಮಾಡಿ',
    secondaryCta: 'ಲಭ್ಯತೆ ಪರಿಶೀಲಿಸಿ'
  },
  features: {
    onlineBooking: { title: 'ಆನ್‌ಲೈನ್ ಬುಕಿಂಗ್', subtitle: 'ಸುಲಭ ಮತ್ತು ತ್ವರಿತ' },
    verifiedSecure: { title: 'ದೃಢೀಕೃತ & ಸುರಕ್ಷಿತ', subtitle: 'ಅಧಿಕೃತ ಪೋರ್ಟಲ್' },
    qrPass: { title: 'ಡಿಜಿಟಲ್ QR ಪಾಸ್', subtitle: 'ಸುಲಭ ಪ್ರವೇಶ' },
    crowdForecast: { title: 'ಜನಸಂದಣಿ ಮುನ್ಸೂಚನೆ', subtitle: 'ಯಾತ್ರೆ ಯೋಜಿಸಿ' }
  },
  slotsSection: {
    heading: 'ಲಭ್ಯವಿರುವ ದರ್ಶನ ಸಮಯಗಳು',
    morning: { title: 'ಪ್ರಾತಃಕಾಲ ದರ್ಶನ', subtitle: 'ಬೆಳಗ್ಗೆ', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'ಸಾಯಂಕಾಲ ದರ್ಶನ', subtitle: 'ಸಂಜೆ', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'ವಿಶೇಷ ಹಬ್ಬಗಳು & ಉತ್ಸವಗಳು', subtitle: 'ರಾತ್ರಿಯವರೆಗೆ', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '5-ದಿನಗಳ ಜನಸಂದಣಿ ಅಂದಾಜು', subtitle: 'ಜನಸಂದಣಿ ಅಂದಾಜು & ಸಲಹೆ' }
  },
  guidelines: {
    pageTitle: 'ಯಾತ್ರಿಕರ ದರ್ಶನ ಮಾರ್ಗಸೂಚಿಗಳು',
    pageIntro: 'ಶ್ರೀ ಕೃಷ್ಣ ಜನ್ಮಭೂಮಿ ಮಂದಿರ ಪ್ರವೇಶ ನಿಯಮಗಳು, ಲಾಕರ್ ಸೌಲಭ್ಯ, ಹಿರಿಯ ನಾಗರಿಕರ ನೆರವು ಮತ್ತು ಆರತಿ ಸಮಯ.',
    bookNow: 'ದರ್ಶನ ಬುಕಿಂಗ್‌ಗೆ ಮುಂದುವರಿಯಿರಿ',
    aartiHeading: 'ದೈನಂದಿನ ಮಂದಿರ ಆರತಿ ವೇಳಾಪಟ್ಟಿ',
    aartiList: [
      { name: 'ಮಂಗಳಾ ಆರತಿ', time: '05:30 AM', session: 'ಬೆಳಗ್ಗೆ' },
      { name: 'ಶೃಂಗಾರ ಆರತಿ', time: '08:00 AM', session: 'ಬೆಳಗ್ಗೆ' },
      { name: 'ರಾಜಭೋಗ ಆರತಿ', time: '11:45 AM', session: 'ಬೆಳಗ್ಗೆ' },
      { name: 'ಸಂಧ್ಯಾ ಆರತಿ', time: '06:30 PM', session: 'ಸಂಜೆ' },
      { name: 'ಶಯನ ಆರತಿ', time: '09:15 PM', session: 'ಸಂಜೆ' }
    ]
  },
  login: {
    pageTitle: 'ಪೋರ್ಟಲ್ ಲಾಗಿನ್',
    pageIntro: 'ಶ್ರೀ ಕೃಷ್ಣ ಜನ್ಮಭೂಮಿ ದರ್ಶನ ಯಾತ್ರಾ ಸಹಾಯಕ ಪೋರ್ಟಲ್',
    devoteeTab: 'ಭಕ್ತರು / ಯಾತ್ರಿಕರು',
    staffTab: 'ಸಿಬ್ಬಂದಿ / ನಿರ್ವಾಹಕರು',
    familyCodeTab: 'ಫ್ಯಾಮಿಲಿ ಕೋಡ್ ಲಾಗಿನ್',
    otpTab: 'ಮೊಬೈಲ್ OTP ಲಾಗಿನ್',
    familyCodeLabel: 'ಫ್ಯಾಮಿಲಿ ಕೋಡ್ (6 ಅಕ್ಷರಗಳು)',
    phoneLabel: 'ನೋಂದಾಯಿತ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    signInDevotee: 'ಭಕ್ತರಾಗಿ ಲಾಗಿನ್ ಮಾಡಿ',
    signingIn: 'ಲಾಗಿನ್ ಆಗುತ್ತಿದೆ...',
    otpPhoneLabel: '10-ಅಂಕಿಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    sendOtp: 'OTP ಕಳುಹಿಸಿ',
    sendingOtp: 'ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ...',
    otpCodeLabel: '6-ಅಂಕಿಯ OTP ನಮೂದಿಸಿ',
    verifyOtp: 'ದೃಢೀಕರಿಸಿ ಲಾಗಿನ್ ಮಾಡಿ',
    verifying: 'ದೃಢೀಕರಿಸಲಾಗುತ್ತಿದೆ...',
    staffUsernameLabel: 'ಸಿಬ್ಬಂದಿ ಬಳಕೆದಾರ ಹೆಸರು',
    staffPasswordLabel: 'ಗುಪ್ತಪದ',
    signInStaff: 'ಸಿಬ್ಬಂದಿ ಲಾಗಿನ್'
  },
  booking: {
    pageTitle: 'ನಿಮ್ಮ ದರ್ಶನ ಬುಕ್ ಮಾಡಿ',
    pageIntro: 'ದಿನಾಂಕ ಮತ್ತು ಸಮಯ ಆಯ್ಕೆಮಾಡಿ, ಕುಟುಂಬ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ ಮತ್ತು ಡಿಜಿಟಲ್ QR ಪಾಸ್ ಪಡೆಯಿರಿ.',
    timeSlotSection: '2. ದರ್ಶನ ಸಮಯ',
    confirmCta: 'ಬುಕಿಂಗ್ ದೃಢೀಕರಿಸಿ & QR ಪಾಸ್ ಪಡೆಯಿರಿ',
    confirmingCta: 'ದೃಢೀಕರಿಸಲಾಗುತ್ತಿದೆ...',
    guestBanner: 'ವಿವರಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ತುಂಬಲು ಲಾಗಿನ್ ಮಾಡಿ.'
  },
  myBookings: {
    pageTitle: 'ನನ್ನ ಬುಕಿಂಗ್ಸ್ & ದರ್ಶನ ಪಾಸ್',
    pageIntro: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಅಥವಾ ಫ್ಯಾಮಿಲಿ ಕೋಡ್ ಮೂಲಕ ದರ್ಶನ ಪಾಸ್‌ಗಳನ್ನು ವೀಕ್ಷಿಸಿ.',
    refreshBtn: 'ನವೀಕರಿಸಿ',
    findBtn: 'ಬುಕಿಂಗ್ಸ್ ವೀಕ್ಷಿಸಿ',
    upcomingHeading: 'ಮುಂಬರುವ ದರ್ಶನ ಪಾಸ್‌ಗಳು',
    previousHeading: 'ಹಿಂದಿನ / ರದ್ದುಗೊಂಡ ಪಾಸ್‌ಗಳು',
    noBookings: 'ಯಾವುದೇ ಬುಕಿಂಗ್ ಕಂಡುಬಂದಿಲ್ಲ.',
    cancelBtn: 'ರದ್ದುಮಾಡಿ',
    viewQrBtn: 'QR ಪಾಸ್ ವೀಕ್ಷಿಸಿ'
  }
};

export const ML_LOCALE = {
  brand: { title: 'യാത്രാ സഹായക്', subtitle: 'ശ്രീ കൃഷ്ണ ജന്മഭൂമി • മഥുര' },
  nav: {
    home: 'ഹോം',
    book: 'ദർശനം ബുക്ക് ചെയ്യുക',
    guidelines: 'മാർഗ്ഗനിർദ്ദേശങ്ങൾ',
    myBookings: 'എന്റെ ബുക്കിംഗുകൾ',
    help: 'സഹായം',
    checkin: 'ഗേറ്റ് ചെക്ക്-ഇൻ',
    counter: 'കൗണ്ടർ ഡെസ്ക്',
    insights: 'അഡ്മിൻ ഡാഷ്‌ബോർഡ്',
    assistant: 'AI സഹായി',
    loginSignup: 'ലോഗിൻ / സൈൻ അപ്പ്',
    logout: 'ലോഗൗട്ട്'
  },
  hero: {
    badge: 'ഔദ്യോഗിക ദർശന ബുക്കിംഗ് പോർട്ടൽ',
    title: 'ശ്രീ കൃഷ്ണ ജന്മഭൂമി ദർശനം',
    location: 'മഥുര, ഉത്തർപ്രദേശ്',
    description: 'ശ്രീ കൃഷ്ണ ജന്മഭൂമി ക്ഷേത്രത്തിലേക്ക് ഓൺലൈൻ ദർശന സമയം ബുക്ക് ചെയ്ത് സുരക്ഷിതമായ അനുഭവം നേടുക.',
    primaryCta: 'ഇപ്പോൾ ദർശനം ബുക്ക് ചെയ്യുക',
    secondaryCta: 'ലഭ്യത പരിശോധിക്കുക'
  },
  features: {
    onlineBooking: { title: 'ഓൺലൈൻ ബുക്കിംഗ്', subtitle: 'എളുപ്പവും വേഗതയേറിയതും' },
    verifiedSecure: { title: 'സുരക്ഷിതം', subtitle: 'ഔദ്യോഗിക പോർട്ടൽ' },
    qrPass: { title: 'ഡിജിറ്റൽ QR പാസ്', subtitle: 'സുഗമമായ പ്രവേശനം' },
    crowdForecast: { title: 'തിരക്ക് പ്രവചനം', subtitle: 'യാത്ര ആസൂത്രണം ചെയ്യുക' }
  },
  slotsSection: {
    heading: 'ലഭ്യമായ ദർശന സമയങ്ങൾ',
    morning: { title: 'പ്രഭാത ദർശനം', subtitle: 'രാവിലെ', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'സന്ധ്യാ ദർശനം', subtitle: 'വൈകുന്നേരം', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'പ്രത്യേക ഉത്സവങ്ങൾ', subtitle: 'രാത്രി വരെ', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '5-ദിവസത്തെ തിരക്ക് പ്രവചനം', subtitle: 'തിരക്ക് നിലയും നിർദ്ദേശങ്ങളും' }
  },
  guidelines: {
    pageTitle: 'തീർത്ഥാടക ദർശന മാർഗ്ഗനിർദ്ദേശങ്ങൾ',
    pageIntro: 'ശ്രീ കൃഷ്ണ ജന്മഭൂമി ക്ഷേത്ര പ്രവേശന നിയമങ്ങൾ, ലോക്കർ സൗകര്യം, ആരതി സമയങ്ങൾ എന്നിവ.',
    bookNow: 'ദർശനം ബുക്ക് ചെയ്യുക',
    aartiHeading: 'ദൈനംദിന ക്ഷേത്ര ആരതി സമയം',
    aartiList: [
      { name: 'മംഗള ആരതി', time: '05:30 AM', session: 'രാവിലെ' },
      { name: 'ശൃംഗാര ആരതി', time: '08:00 AM', session: 'രാവിലെ' },
      { name: 'രാജഭോഗ ആരതി', time: '11:45 AM', session: 'രാവിലെ' },
      { name: 'സന്ധ്യാ ആരതി', time: '06:30 PM', session: 'വൈകുന്നേരം' },
      { name: 'ശയന ആരതി', time: '09:15 PM', session: 'വൈകുന്നേരം' }
    ]
  },
  login: {
    pageTitle: 'പോർട്ടൽ ലോഗിൻ',
    pageIntro: 'ശ്രീ കൃഷ്ണ ജന്മഭൂമി ദർശന യാത്രാ സഹായക് പോർട്ടൽ',
    devoteeTab: 'ഭക്തർ / തീർത്ഥാടകർ',
    staffTab: 'ജീവനക്കാർ / അഡ്മിൻ',
    familyCodeTab: 'ഫാമിലി കോഡ് ലോഗിൻ',
    otpTab: 'മൊബൈൽ OTP ലോഗിൻ',
    familyCodeLabel: 'ഫാമിലി കോഡ് (6 അക്ഷരങ്ങൾ)',
    phoneLabel: 'രജിസ്റ്റർ ചെയ്ത മൊബൈൽ നമ്പർ',
    signInDevotee: 'ഭക്തനായി ലോഗിൻ ചെയ്യുക',
    signingIn: 'ലോഗിൻ ചെയ്യുന്നു...',
    otpPhoneLabel: '10-അക്ക മൊബൈൽ നമ്പർ',
    sendOtp: 'OTP അയക്കുക',
    sendingOtp: 'അയക്കുന്നു...',
    otpCodeLabel: '6-അക്ക OTP നൽകുക',
    verifyOtp: 'പരിശോധിച്ച് ലോഗിൻ ചെയ്യുക',
    verifying: 'പരിശോധിക്കുന്നു...',
    staffUsernameLabel: 'ഉപയോക്തൃനാമം',
    staffPasswordLabel: 'പാസ്‌വേഡ്',
    signInStaff: 'ജീവനക്കാരുടെ ലോഗിൻ'
  },
  booking: {
    pageTitle: 'നിങ്ങളുടെ ദർശനം ബുക്ക് ചെയ്യുക',
    pageIntro: 'തീയതിയും സമയവും തിരഞ്ഞെടുത്ത് ഡിജിറ്റൽ QR പാസ് നേടുക.',
    timeSlotSection: '2. ദർശന സമയം',
    confirmCta: 'ബുക്കിംഗ് സ്ഥിരീകരിക്കുക & QR പാസ് നേടുക',
    confirmingCta: 'സ്ഥിരീകരിക്കുന്നു...',
    guestBanner: 'വിവരങ്ങൾ സ്വയം പൂരിപ്പിക്കാൻ ലോഗിൻ ചെയ്യുക.'
  },
  myBookings: {
    pageTitle: 'എന്റെ ബുക്കിംഗുകൾ & ദർശന പാസ്',
    pageIntro: 'നിങ്ങളുടെ രജിസ്റ്റർ ചെയ്ത മൊബൈൽ നമ്പർ അല്ലെങ്കിൽ ഫാമിലി കോഡ് ഉപയോഗിച്ച് പാസുകൾ കാണുക.',
    refreshBtn: 'പുതുക്കുക',
    findBtn: 'ബുക്കിംഗുകൾ കാണുക',
    upcomingHeading: 'വരാനിരിക്കുന്ന ദർശന പാസുകൾ',
    previousHeading: 'മുമ്പത്തെ / റദ്ദാക്കിയ പാസുകൾ',
    noBookings: 'ബുക്കിംഗുകളൊന്നും കണ്ടെത്തിയില്ല.',
    cancelBtn: 'റദ്ദാക്കുക',
    viewQrBtn: 'QR പാസ് കാണുക'
  }
};

export const PA_LOCALE = {
  brand: { title: 'ਯਾਤਰਾ ਸਹਾਇਕ', subtitle: 'ਸ਼੍ਰੀ ਕ੍ਰਿਸ਼ਨ ਜਨਮਭੂਮੀ • ਮਥੁਰਾ' },
  nav: {
    home: 'ਮੁੱਖ ਪੰਨਾ',
    book: 'ਦਰਸ਼ਨ ਬੁੱਕ ਕਰੋ',
    guidelines: 'ਦਿਸ਼ਾ-ਨਿਰਦੇਸ਼',
    myBookings: 'ਮੇਰੀਆਂ ਬੁਕਿੰਗਾਂ',
    help: 'ਮਦਦ',
    checkin: 'ਗੇਟ ਚੈੱਕ-ਇਨ',
    counter: 'ਕਾਊਂਟਰ ਡੈਸਕ',
    insights: 'ਐਡਮਿਨ ਡੈਸ਼ਬੋਰਡ',
    assistant: 'AI ਸਹਾਇਕ',
    loginSignup: 'ਲਾਗਇਨ / ਸਾਈਨ ਅੱਪ',
    logout: 'ਲਾਗਆਊਟ'
  },
  hero: {
    badge: 'ਅਧਿਕਾਰਤ ਦਰਸ਼ਨ ਬੁਕਿੰਗ ਪੋਰਟਲ',
    title: 'ਸ਼੍ਰੀ ਕ੍ਰਿਸ਼ਨ ਜਨਮਭੂਮੀ ਦਰਸ਼ਨ',
    location: 'ਮਥੁਰਾ, ਉੱਤਰ ਪ੍ਰਦੇਸ਼',
    description: 'ਸ਼੍ਰੀ ਕ੍ਰਿਸ਼ਨ ਜਨਮਭੂਮੀ ਮੰਦਿਰ ਲਈ ਆਪਣਾ ਆਨਲਾਈਨ ਦਰਸ਼ਨ ਸਲਾਟ ਬੁੱਕ ਕਰੋ ਅਤੇ ਆਸਾਨ, ਸੁਰੱਖਿਅਤ ਦਰਸ਼ਨ ਕਰੋ।',
    primaryCta: 'ਹੁਣੇ ਦਰਸ਼ਨ ਬੁੱਕ ਕਰੋ',
    secondaryCta: 'ਉਪਲਬਧਤਾ ਦੇਖੋ'
  },
  features: {
    onlineBooking: { title: 'ਆਨਲਾਈਨ ਬੁਕਿੰਗ', subtitle: 'ਆਸਾਨ ਅਤੇ ਤੇਜ਼' },
    verifiedSecure: { title: 'ਤਸਦੀਕਸ਼ੁਦਾ ਤੇ ਸੁਰੱਖਿਅਤ', subtitle: 'ਅਧਿਕਾਰਤ ਪੋਰਟਲ' },
    qrPass: { title: 'ਡਿਜੀਟਲ QR ਪਾਸ', subtitle: 'ਸੌਖੀ ਐਂਟਰੀ' },
    crowdForecast: { title: 'ਭੀੜ ਦਾ ਅੰਦਾਜ਼ਾ', subtitle: 'ਯਾਤਰਾ ਦੀ ਯੋਜਨਾ ਬਣਾਓ' }
  },
  slotsSection: {
    heading: 'ਉਪਲਬਧ ਦਰਸ਼ਨ ਸਲਾਟ',
    morning: { title: 'ਸਵੇਰ ਦਾ ਦਰਸ਼ਨ', subtitle: 'ਸਵੇਰੇ', time: '05:30 AM – 12:00 PM' },
    evening: { title: 'ਸ਼ਾਮ ਦਾ ਦਰਸ਼ਨ', subtitle: 'ਸ਼ਾਮ', time: '04:00 PM – 09:30 PM' },
    festival: { title: 'ਵਿਸ਼ੇਸ਼ ਤਿਉਹਾਰ', subtitle: 'ਰਾਤ ਤੱਕ', time: '07:00 AM – 02:00 AM' },
    forecastCard: { title: '5-ਦਿਨਾਂ ਭੀੜ ਅੰਦਾਜ਼ਾ', subtitle: 'ਭੀੜ ਅੰਦਾਜ਼ਾ ਤੇ ਸਲਾਟ ਸਲਾਹ' }
  },
  guidelines: {
    pageTitle: 'ਦਰਸ਼ਨ ਦਿਸ਼ਾ-ਨਿਰਦੇਸ਼',
    pageIntro: 'ਮੰਦਿਰ ਪ੍ਰਵੇਸ਼ ਨਿਯਮ, ਲਾਕਰ ਸਹੂਲਤ, ਬਜ਼ੁਰਗ ਸਹਾਇਤਾ ਅਤੇ ਆਰਤੀ ਦਾ ਸਮਾਂ।',
    bookNow: 'ਦਰਸ਼ਨ ਬੁਕਿੰਗ ਕਰੋ',
    aartiHeading: 'ਰੋਜ਼ਾਨਾ ਮੰਦਿਰ ਆਰਤੀ ਸਮਾਂ',
    aartiList: [
      { name: 'ਮੰਗਲਾ ਆਰਤੀ', time: '05:30 AM', session: 'ਸਵੇਰੇ' },
      { name: 'ਸ਼੍ਰਿੰਗਾਰ ਆਰਤੀ', time: '08:00 AM', session: 'ਸਵੇਰੇ' },
      { name: 'ਰਾਜਭੋਗ ਆਰਤੀ', time: '11:45 AM', session: 'ਸਵੇਰੇ' },
      { name: 'ਸੰਧਿਆ ਆਰਤੀ', time: '06:30 PM', session: 'ਸ਼ਾਮ' },
      { name: 'ਸ਼ਯਨ ਆਰਤੀ', time: '09:15 PM', session: 'ਸ਼ਾਮ' }
    ]
  },
  login: {
    pageTitle: 'ਪੋਰਟਲ ਲਾਗਇਨ',
    pageIntro: 'ਸ਼੍ਰੀ ਕ੍ਰਿਸ਼ਨ ਜਨਮਭੂਮੀ ਦਰਸ਼ਨ ਯਾਤਰਾ ਸਹਾਇਕ ਪੋਰਟਲ',
    devoteeTab: 'ਸ਼ਰਧਾਲੂ / ਯਾਤਰੀ',
    staffTab: 'ਸਟਾਫ਼ / ਐਡਮਿਨ',
    familyCodeTab: 'ਫੈਮਿਲੀ ਕੋਡ ਲਾਗਇਨ',
    otpTab: 'ਮੋਬਾਈਲ OTP ਲਾਗਇਨ',
    familyCodeLabel: 'ਫੈਮਿਲੀ ਕੋਡ (6 ਅੱਖਰ)',
    phoneLabel: 'ਰਜਿਸਟਰਡ ਮੋਬਾਈਲ ਨੰਬਰ',
    signInDevotee: 'ਸ਼ਰਧਾਲੂ ਵਜੋਂ ਲਾਗਇਨ ਕਰੋ',
    signingIn: 'ਲਾਗਇਨ ਹੋ ਰਿਹਾ ਹੈ...',
    otpPhoneLabel: '10-ਅੰਕਾਂ ਦਾ ਮੋਬਾਈਲ ਨੰਬਰ',
    sendOtp: 'OTP ਭੇਜੋ',
    sendingOtp: 'ਭੇਜਿਆ ਜਾ ਰਿਹਾ ਹੈ...',
    otpCodeLabel: '6-ਅੰਕਾਂ ਦਾ OTP ਦਰਜ ਕਰੋ',
    verifyOtp: 'ਤਸਦੀਕ ਕਰਕੇ ਲਾਗਇਨ ਕਰੋ',
    verifying: 'ਤਸਦੀਕ ਹੋ ਰਿਹਾ ਹੈ...',
    staffUsernameLabel: 'ਯੂਜ਼ਰਨਾਮ',
    staffPasswordLabel: 'ਪਾਸਵਰਡ',
    signInStaff: 'ਸਟਾਫ਼ ਲਾਗਇਨ'
  },
  booking: {
    pageTitle: 'ਆਪਣਾ ਦਰਸ਼ਨ ਬੁੱਕ ਕਰੋ',
    pageIntro: 'ਤਾਰੀਖ ਅਤੇ ਸਲਾਟ ਚੁਣੋ, ਪਰਿਵਾਰਕ ਮੈਂਬਰਾਂ ਦੇ ਵੇਰਵੇ ਭਰੋ ਅਤੇ ਤੁਰੰਤ QR ਪਾਸ ਪ੍ਰਾਪਤ ਕਰੋ।',
    timeSlotSection: '2. ਦਰਸ਼ਨ ਸਲਾਟ',
    confirmCta: 'ਬੁਕਿੰਗ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ ਅਤੇ QR ਪਾਸ ਲਵੋ',
    confirmingCta: 'ਪੁਸ਼ਟੀ ਹੋ ਰਹੀ ਹੈ...',
    guestBanner: 'ਵੇਰਵੇ ਆਪਣੇ-ਆਪ ਭਰਨ ਲਈ ਲਾਗਇਨ ਕਰੋ।'
  },
  myBookings: {
    pageTitle: 'ਮੇਰੀਆਂ ਬੁਕਿੰਗਾਂ ਅਤੇ ਦਰਸ਼ਨ ਪਾਸ',
    pageIntro: 'ਰਜਿਸਟਰਡ ਮੋਬਾਈਲ ਜਾਂ ਫੈਮਿਲੀ ਕੋਡ ਨਾਲ ਆਪਣੇ ਦਰਸ਼ਨ ਪਾਸ ਦੇਖੋ।',
    refreshBtn: 'ਤਾਜ਼ਾ ਕਰੋ',
    findBtn: 'ਬੁਕਿੰਗਾਂ ਦੇਖੋ',
    upcomingHeading: 'ਆਗਾਮੀ ਦਰਸ਼ਨ ਪਾਸ',
    previousHeading: 'ਪਿਛਲੇ / ਰੱਦ ਕੀਤੇ ਪਾਸ',
    noBookings: 'ਕੋਈ ਬੁਕਿੰਗ ਨਹੀਂ ਮਿਲੀ।',
    cancelBtn: 'ਰੱਦ ਕਰੋ',
    viewQrBtn: 'QR ਪਾਸ ਦੇਖੋ'
  }
};

export const OR_LOCALE = {
  brand: { title: 'ଯାତ୍ରା ସହାୟକ', subtitle: 'ଶ୍ରୀ କୃଷ୍ଣ ଜନ୍ମଭୂମି • ମଥୁରା' },
  nav: {
    home: 'ମୁଖ୍ୟ ପୃଷ୍ଠା',
    book: 'ଦର୍ଶନ ବୁକ୍ କରନ୍ତୁ',
    guidelines: 'ମାର୍ଗଦର୍ଶିକା',
    myBookings: 'ମୋର ବୁକିଂ',
    help: 'ସହାୟତା',
    checkin: 'ଗେଟ୍ ଯାଞ୍ଚ',
    counter: 'କାଉଣ୍ଟର ଡେସ୍କ',
    insights: 'ପ୍ରଶାସନିକ ଡ୍ୟାସବୋର୍ଡ',
    assistant: 'AI ସହାୟକ',
    loginSignup: 'ଲଗଇନ୍ / ସାଇନ୍ ଅପ୍',
    logout: 'ଲଗଆଉଟ୍'
  },
  hero: {
    badge: 'ଅଫିସିଆଲ୍ ଦର୍ଶନ ବୁକିଂ ପୋର୍ଟାଲ୍',
    title: 'ଶ୍ରୀ କୃଷ୍ଣ ଜନ୍ମଭୂମି ଦର୍ଶନ',
    location: 'ମଥୁରା, ଉତ୍ତର ପ୍ରଦେଶ',
    description: 'ଶ୍ରୀ କୃଷ୍ଣ ଜନ୍ମଭୂମି ମନ୍ଦିର ପାଇଁ ଅନଲାଇନ୍ ଦର୍ଶନ ସ୍ଲଟ୍ ବୁକ୍ କରନ୍ତୁ ଏବଂ ସୁରକ୍ଷିତ ଅନୁଭୂତି ପାଆନ୍ତୁ।',
    primaryCta: 'ଦର୍ଶନ ବୁକ୍ କରନ୍ତୁ',
    secondaryCta: 'ଉପଲବ୍ଧତା ଯାଞ୍ଚ କରନ୍ତୁ'
  },
  guidelines: {
    pageTitle: 'ତୀର୍ଥଯାତ୍ରୀ ଦର୍ଶନ ମାର୍ଗଦର୍ଶିକା',
    pageIntro: 'ମନ୍ଦିର ପ୍ରବେଶ ନିୟମ, ଲକର ସୁବିଧା, ବରିଷ୍ଠ ନାଗରିକ ସହାୟତା ଏବଂ ଆରତୀ ସମୟ।',
    bookNow: 'ଦର୍ଶନ ବୁକିଂକୁ ଯାଆନ୍ତୁ',
    aartiHeading: 'ଦୈନିକ ମନ୍ଦିର ଆରତୀ ସମୟସାରଣୀ'
  },
  login: {
    pageTitle: 'ପୋର୍ଟାଲ୍ ଲଗଇନ୍',
    pageIntro: 'ଶ୍ରୀ କୃଷ୍ଣ ଜନ୍ମଭୂମି ଦର୍ଶନ ଯାତ୍ରା ସହାୟକ ପୋର୍ଟାଲ୍',
    devoteeTab: 'ଭକ୍ତ / ଯାତ୍ରୀ',
    staffTab: 'କର୍ମଚାରୀ / ପ୍ରଶାସକ',
    familyCodeTab: 'ପରିବାର କୋଡ୍ ଲଗଇନ୍',
    otpTab: 'ମୋବାଇଲ୍ OTP ଲଗଇନ୍',
    familyCodeLabel: 'ପରିବାର କୋଡ୍ (୬ ଅକ୍ଷର)',
    phoneLabel: 'ପଞ୍ଜୀକୃତ ମୋବାଇଲ୍ ନମ୍ବର',
    signInDevotee: 'ଭକ୍ତ ଭାବେ ଲଗଇନ୍ କରନ୍ତୁ',
    otpPhoneLabel: '୧୦-ଅଙ୍କ ମୋବାଇଲ୍ ନମ୍ବର',
    sendOtp: 'OTP ପଠାନ୍ତୁ'
  },
  booking: {
    pageTitle: 'ଆପଣଙ୍କର ଦର୍ଶନ ବୁକ୍ କରନ୍ତୁ',
    pageIntro: 'ତାରିଖ ଏବଂ ସ୍ଲଟ୍ ଚୟନ କରନ୍ତୁ, ପରିବାର ବିବରଣୀ ଦିଅନ୍ତୁ ଏବଂ QR ପାସ୍ ପାଆନ୍ତୁ।',
    timeSlotSection: '୨. ଦର୍ଶନ ସମୟ ସ୍ଲଟ୍',
    confirmCta: 'ବୁକିଂ ନିଶ୍ଚିତ କରନ୍ତୁ & QR ପାସ୍ ପାଆନ୍ତୁ'
  },
  myBookings: {
    pageTitle: 'ମୋର ବୁକିଂ ଏବଂ ଦର୍ଶନ ପାସ୍',
    pageIntro: 'ପଞ୍ଜୀକୃତ ଫୋନ୍ କିମ୍ବା ପରିବାର କୋଡ୍ ବ୍ୟବହାର କରି ପାସ୍ ଦେଖନ୍ତୁ।',
    refreshBtn: 'ରିଫ୍ରେଶ୍ କରନ୍ତୁ',
    findBtn: 'ବୁକିଂ ଦେଖନ୍ତୁ',
    upcomingHeading: 'ଆଗାମୀ ଦର୍ଶନ ପାସ୍',
    previousHeading: 'ପୂର୍ବ / ରଦ୍ଦ ପାସ୍',
    noBookings: 'କୌଣସି ବୁକିଂ ମିଳିଲା ନାହିଁ।'
  }
};

export const AS_LOCALE = {
  brand: { title: 'যাত্ৰা সহায়ক', subtitle: 'শ্ৰী কৃষ্ণ জন্মভূমি • মথুৰা' },
  nav: {
    home: 'মূল পৃষ্ঠা',
    book: 'দৰ্শন বুক কৰক',
    guidelines: 'নিৰ্দেশাৱলী',
    myBookings: 'মোৰ বুকিং',
    help: 'সহায়',
    checkin: 'গেট পৰীক্ষণ',
    counter: 'কাউণ্টাৰ ডেস্ক',
    insights: 'প্ৰশাসনীয় ফলক',
    assistant: 'AI সহায়ক',
    loginSignup: 'লগইন / ছাইন আপ',
    logout: 'লগআউট'
  },
  hero: {
    badge: 'আনুষ্ঠানিক দৰ্শন বুকিং প’ৰ্টেল',
    title: 'শ্ৰী কৃষ্ণ জন্মভূমি দৰ্শন',
    location: 'মথুৰা, উত্তৰ প্ৰদেশ',
    description: 'শ্ৰী কৃষ্ণ জন্মভূমি মন্দিৰৰ বাবে অনলাইন দৰ্শন সময় সংৰক্ষণ কৰক আৰু সুৰক্ষিত দৰ্শন লাভ কৰক।',
    primaryCta: 'দৰ্শন বুক কৰক',
    secondaryCta: 'উপলব্ধতা পৰীক্ষা কৰক'
  },
  guidelines: {
    pageTitle: 'তীৰ্থযাত্ৰী দৰ্শন নিৰ্দেশাৱলী',
    pageIntro: 'মন্দিৰ প্ৰৱেশ নিয়ম, লকাৰ সুবিধা, জ্যেষ্ঠ নাগৰিক সহায় আৰু আৰতি সময়।',
    bookNow: 'দৰ্শন বুকিং কৰক'
  },
  login: {
    pageTitle: 'প’ৰ্টেল লগইন',
    pageIntro: 'শ্ৰী কৃষ্ণ জন্মভূমি দৰ্শন যাত্ৰা সহায়ক প’ৰ্টেল',
    devoteeTab: 'ভক্ত / তীৰ্থযাত্ৰী',
    staffTab: 'কৰ্মচাৰী',
    familyCodeTab: 'পৰিয়াল ক’ড লগইন',
    otpTab: 'ম’বাইল OTP লগইন',
    familyCodeLabel: 'পৰিয়াল ক’ড (৬টা আখৰ)',
    phoneLabel: 'পঞ্জীভুক্ত ম’বাইল নম্বৰ',
    signInDevotee: 'ভক্ত হিচাপে লগইন কৰক'
  },
  booking: {
    pageTitle: 'আপোনাৰ দৰ্শন বুক কৰক',
    pageIntro: 'তাৰিখ আৰু সময় বাছনি কৰক, পৰিয়ালৰ তথ্য দিয়ক আৰু QR পাছ লাভ কৰক।',
    confirmCta: 'বুকিং নিশ্চিত কৰক আৰু QR পাছ লওক'
  },
  myBookings: {
    pageTitle: 'মোৰ বুকিং আৰু দৰ্শন পাছ',
    pageIntro: 'পঞ্জীভুক্ত নম্বৰ বা পৰিয়াল ক’ড ব্যৱহাৰ কৰি পাছ চাওক।',
    upcomingHeading: 'অনাগত দৰ্শন পাছ',
    previousHeading: 'পূৰ্বৰ / বাতিল পাছ',
    noBookings: 'কোনো বুকিং পোৱা নগ’ল।'
  }
};

export const MA_LOCALE = {
  brand: { title: 'यात्रा सहायक', subtitle: 'श्री कृष्ण जन्मभूमि • मथुरा' },
  nav: {
    home: 'मुख्य पृष्ठ',
    book: 'दर्शन बुक करू',
    guidelines: 'दिशानिर्देश',
    myBookings: 'हमार बुकिंग',
    help: 'सहायता',
    checkin: 'गेट जाँच',
    counter: 'काउन्टर डेस्क',
    insights: 'व्यवस्थापक फलक',
    assistant: 'एआई सहायक',
    loginSignup: 'लॉगिन / साइन अप',
    logout: 'लॉगआउट'
  },
  hero: {
    badge: 'आधिकारिक दर्शन बुकिंग पोर्टल',
    title: 'श्री कृष्ण जन्मभूमि दर्शन',
    location: 'मथुरा, उत्तर प्रदेश',
    description: 'श्री कृष्ण जन्मभूमि मन्दिर लेल अपन ऑनलाइन दर्शन स्लॉट बुक करू आओर सुखद दर्शन अनुभव प्राप्त करू।',
    primaryCta: 'एखने दर्शन बुक करू',
    secondaryCta: 'उपलब्धता देखू'
  },
  guidelines: {
    pageTitle: 'श्रद्धालु दर्शन दिशानिर्देश',
    pageIntro: 'मन्दिर प्रवेश नियम, लॉकर सुविधा, वरिष्ठ नागरिक सहायता आओर आरती समय।',
    bookNow: 'दर्शन बुकिंग पर जाऊ'
  },
  login: {
    pageTitle: 'पोर्टल साइन इन',
    pageIntro: 'श्री कृष्ण जन्मभूमि दर्शन यात्रा सहायक पोर्टल',
    devoteeTab: 'श्रद्धालु / यात्री',
    staffTab: 'स्टाफ / व्यवस्थापक',
    familyCodeTab: 'फैमिली कोड द्वारा लॉगिन',
    otpTab: 'मोबाइल OTP लॉगिन',
    familyCodeLabel: 'फैमिली कोड (६ अक्षर)',
    phoneLabel: 'पंजीकृत मोबाइल नंबर',
    signInDevotee: 'साइन इन करू'
  },
  booking: {
    pageTitle: 'अपन दर्शन बुक करू',
    pageIntro: 'तिथि आओर समय चुनू, परिवारक सदस्यक विवरण भरू आओर तुरंत QR पास पाबू।',
    confirmCta: 'बुकिंग कन्फर्म करू आओर पास पाबू'
  },
  myBookings: {
    pageTitle: 'हमार बुकिंग आओर दर्शन पास',
    pageIntro: 'पंजीकृत मोबाइल नंबर या फैमिली कोड स अपन पास देखू।',
    upcomingHeading: 'आगामी दर्शन पास',
    previousHeading: 'पहिलाक / रद्द पास',
    noBookings: 'कोनो बुकिंग नहि भेटल।'
  }
};

export const UR_LOCALE = {
  brand: { title: 'یاترا سہایک', subtitle: 'شری کرشنا جنم بھومی • متھرا' },
  nav: {
    home: 'مرکزی صفحہ',
    book: 'درشن بک کریں',
    guidelines: 'ہدایات',
    myBookings: 'میری بکنگ',
    help: 'مدد',
    checkin: 'گیٹ چیک ان',
    counter: 'کاؤنٹر ڈیسک',
    insights: 'ایڈمن ڈیش بورڈ',
    assistant: 'AI سہایک',
    loginSignup: 'لاگ ان / سائن اپ',
    logout: 'لاگ آؤٹ'
  },
  hero: {
    badge: 'سرکاری درشن بکنگ پورٹل',
    title: 'شری کرشنا جنم بھومی درشن',
    location: 'متھرا، اتر پردیش',
    description: 'شری کرشنا جنم بھومی مندر کے لیے اپنا آن لائن درشن سلاٹ بک کریں اور پرامن اور محفوظ درشن کا تجربہ حاصل کریں۔',
    primaryCta: 'ابھی درشن بک کریں',
    secondaryCta: 'دستیابی چیک کریں'
  },
  guidelines: {
    pageTitle: 'زائرین کے لیے درشن کی ہدایات',
    pageIntro: 'مندر میں داخلے کے قواعد، لاکر کی سہولت، بزرگ شہریوں کی مدد اور آرتی کے اوقات۔',
    bookNow: 'درشن بکنگ پر جائیں'
  },
  login: {
    pageTitle: 'پورٹل سائن ان',
    pageIntro: 'شری کرشنا جنم بھومی درشن یاترا سہایک پورٹل',
    devoteeTab: 'زائرین / عقیدت مند',
    staffTab: 'اسٹاف / ایڈمن',
    familyCodeTab: 'فیملی کوڈ لاگ ان',
    otpTab: 'موبائل او ٹی پی لاگ ان',
    familyCodeLabel: 'فیملی کوڈ (6 حروف)',
    phoneLabel: 'رجسٹرڈ موبائل نمبر',
    signInDevotee: 'سائن ان کریں'
  },
  booking: {
    pageTitle: 'اپنا درشن سلاٹ بک کریں',
    pageIntro: 'تاریخ اور وقت منتخب کریں، فیملی ممبرز کی تفصیلات درج کریں اور ڈیجیٹل QR پاس حاصل کریں۔',
    confirmCta: 'بکنگ کنفرم کریں اور QR پاس حاصل کریں'
  },
  myBookings: {
    pageTitle: 'میری بکنگ اور درشن پاس',
    pageIntro: 'اپنے رجسٹرڈ موبائل نمبر یا فیملی کوڈ سے اپنے پاس دیکھیں اور ڈاؤن لوڈ کریں۔',
    upcomingHeading: 'آنے والے درشن پاس',
    previousHeading: 'پچھلے / منسوخ شدہ پاس',
    noBookings: 'کوئی بکنگ نہیں ملی۔'
  }
};

export const NE_LOCALE = {
  brand: { title: 'यात्रा सहायक', subtitle: 'श्री कृष्ण जन्मभूमि • मथुरा' },
  nav: {
    home: 'गृहपृष्ठ',
    book: 'दर्शन बुक गर्नुहोस्',
    guidelines: 'दिशानिर्देश',
    myBookings: 'मेरो बुकिङ',
    help: 'सहयोग',
    checkin: 'गेट चेक-इन',
    counter: 'काउन्टर डेस्क',
    insights: 'प्रशासनिक ड्यासबோர 선',
    assistant: 'एआई सहायक',
    loginSignup: 'लगइन / साइन अप',
    logout: 'लगआउट'
  },
  hero: {
    badge: 'आधिकारिक दर्शन बुकिङ पोर्टल',
    title: 'श्री कृष्ण जन्मभूमि दर्शन',
    location: 'मथुरा, उत्तर प्रदेश',
    description: 'श्री कृष्ण जन्मभूमि मन्दिरका लागि आफ्नो अनलाइन दर्शन समय बुक गर्नुहोस् र सहज दर्शन प्राप्त गर्नुहोस्।',
    primaryCta: 'अहिले दर्शन बुक गर्नुहोस्',
    secondaryCta: 'उपलब्धता हेर्नुहोस्'
  },
  guidelines: {
    pageTitle: 'तीर्थयात्री दर्शन दिशानिर्देश',
    pageIntro: 'मन्दिर प्रवेश नियम, लकर सुविधा, ज्येष्ठ नागरिक सहायता र आरती समय।',
    bookNow: 'दर्शन बुकिङमा जानुहोस्'
  },
  login: {
    pageTitle: 'पोर्टल लगइन',
    pageIntro: 'श्री कृष्ण जन्मभूमि दर्शन यात्रा सहायक पोर्टल',
    devoteeTab: 'भक्तजन / यात्री',
    staffTab: 'कर्मचारी / व्यवस्थापक',
    familyCodeTab: 'पारिवारिक कोडबाट लगइन',
    otpTab: 'मोबाइल OTP लगइन',
    familyCodeLabel: 'पारिवारिक कोड (६ अक्षर)',
    phoneLabel: 'दर्ता गरिएको मोबाइल नम्बर',
    signInDevotee: 'लगइन गर्नुहोस्'
  },
  booking: {
    pageTitle: 'आफ्नो दर्शन बुक गर्नुहोस्',
    pageIntro: 'मिति र समय छान्नुहोस्, परिवार विवरण भर्नुहोस् र डिजिटल QR पास प्राप्त गर्नुहोस्।',
    confirmCta: 'बुकिङ पुष्टि गर्नुहोस् र पास पाउनुहोस्'
  },
  myBookings: {
    pageTitle: 'मेरो बुकिङ र दर्शन पास',
    pageIntro: 'दर्ता गरिएको मोबाइल वा पारिवारिक कोडबाट पास हेर्नुहोस्।',
    upcomingHeading: 'आगामी दर्शन पास',
    previousHeading: 'अघिल्ला / रद्द गरिएका पास',
    noBookings: 'कुनै बुकिङ भेटिएन।'
  }
};

export const KOK_LOCALE = {
  brand: { title: 'यात्रा सहायक', subtitle: 'श्री कृष्ण जन्मभूमी • मथुरा' },
  nav: {
    home: 'घर',
    book: 'दर्शन बुक करात',
    guidelines: 'मार्गदर्शक तत्वां',
    myBookings: 'म्हजी बुकींग',
    help: 'मदत',
    checkin: 'गेट चेकींग',
    counter: 'कावन्टर कक्ष',
    insights: 'अॅडमिन डॅशबोर्ड',
    assistant: 'एआय सहायक',
    loginSignup: 'लॉगिन / साइन अप',
    logout: 'भायर सरात'
  },
  hero: {
    badge: 'अधिकृत दर्शन बुकींग पोर्टल',
    title: 'श्री कृष्ण जन्मभूमी दर्शन',
    location: 'मथुरा, उत्तर प्रदेश',
    description: 'श्री कृष्ण जन्मभूमी मंदिरा खातीर तुमचो ऑनलाइन दर्शन स्लॉट बुक करात आनी सुरक्षित दर्शन घेयात.',
    primaryCta: 'आताच दर्शन बुक करात',
    secondaryCta: 'उपलब्धता पळयात'
  },
  guidelines: {
    pageTitle: 'यात्री दर्शन मार्गदर्शक तत्वां',
    pageIntro: 'मंदिर प्रवेश नेम, लॉकर सुविधा, जाण्ट्या नागरिकांक आदार आनी आरती वेळ.',
    bookNow: 'दर्शन बुकींगार वचात'
  },
  login: {
    pageTitle: 'पोर्टल लॉगिन',
    pageIntro: 'श्री कृष्ण जन्मभूमी दर्शन यात्रा सहायक पोर्टल',
    devoteeTab: 'भक्त / यात्री',
    staffTab: 'कर्मचारी',
    familyCodeTab: 'कुटुंब कोड लॉगिन',
    otpTab: 'मोबाईल OTP लॉगिन',
    familyCodeLabel: 'कुटुंब कोड (६ अक्षरां)',
    phoneLabel: 'नोंदणी केल्लो मोबाईल नंबर',
    signInDevotee: 'लॉगिन करात'
  },
  booking: {
    pageTitle: 'तुमचें दर्शन बुक करात',
    pageIntro: 'तारीख आनी वेळ वेचून काडात, कुटुंबाची म्हायती भरात आनी डिजिटल QR पास मेळयात.',
    confirmCta: 'बुकींग निश्चित करात आनी पास मेळयात'
  },
  myBookings: {
    pageTitle: 'म्हजी बुकींग आनी दर्शन पास',
    pageIntro: 'नोंदणी केल्ल्या मोबायला वयल्यान वा कुटुंब कोडा वयल्यान पास पळयात.',
    upcomingHeading: 'मुखेल दर्शन पास',
    previousHeading: 'फाटले / रद्द जाल्ले पास',
    noBookings: 'कसलीच बुकींग मेळ्ळी ना.'
  }
};

export const KS_LOCALE = {
  brand: { title: 'یاترا سہایک', subtitle: 'شری کرشنا جنم بھومی • متھرا' },
  nav: {
    home: 'گھر',
    book: 'درشن بُک کریو',
    guidelines: 'ہدایات',
    myBookings: 'میٲنی بُکنگ',
    help: 'مدد',
    checkin: 'گیٹ چيک اِن',
    counter: 'کاؤنٹر',
    insights: 'ایڈمن',
    assistant: 'AI سہایک',
    loginSignup: 'لاگ اِن / سائن اَپ',
    logout: 'لاگ آوٹ'
  },
  hero: {
    badge: 'سرکاری درشن بُکنگ پورٹل',
    title: 'شری کرشنا جنم بھومی درشن',
    location: 'متھرا، اتر پردیش',
    description: 'شری کرشنا جنم بھومی مندر خٲطرٕ کریو آن لائن درشن سلاٹ بُک تہٕ کٔریو پرامن درشن۔',
    primaryCta: 'درشن بُک کریو',
    secondaryCta: 'دستیابی وچھِو'
  },
  guidelines: {
    pageTitle: 'درشن خٲطرٕ ہدایات',
    pageIntro: 'مندر انز نیَم، لاکر سہولیت، بزرگن خٲطرٕ مدد تہٕ آرتی ہُنٛد وقت۔',
    bookNow: 'درشن بُکنگس پیٹھ گژھِو'
  },
  login: {
    pageTitle: 'پورٹل لاگ اِن',
    pageIntro: 'شری کرشنا جنم بھومی درشن یاترا سہایک',
    devoteeTab: 'عقیدت مند / یاتری',
    staffTab: 'سٹاف',
    familyCodeTab: 'فیملی کوڈ لاگ اِن',
    otpTab: 'موبائل OTP لاگ اِن',
    familyCodeLabel: 'فیملی کوڈ (6 حروف)',
    phoneLabel: 'موبائل نمبر',
    signInDevotee: 'لاگ اِن کریو'
  },
  booking: {
    pageTitle: 'پنُن درشن بُک کریو',
    pageIntro: 'تاریخ تہٕ وقت کٔریو منتخب تہٕ حٲصل کریو ڈیجیٹل QR پاس۔',
    confirmCta: 'بُکنگ پختہ کریو'
  },
  myBookings: {
    pageTitle: 'میٲنی بُکنگ تہٕ درشن پاس',
    pageIntro: 'پننہِ رجسٹرڈ موبائل نمبر سٟتؠ وچھِو پاس۔',
    upcomingHeading: 'آنے وٲلؠ درشن پاس',
    previousHeading: 'پٔتمؠ / منسوخ پاس',
    noBookings: 'کانٛہہ بُکنگ نہ مِلیو۔'
  }
};

export const SD_LOCALE = {
  brand: { title: 'ياترا سھائڪ', subtitle: 'شري ڪرشن جنم ڀومي • مٿرا' },
  nav: {
    home: 'مکيه صفحو',
    book: 'درشن بڪ ڪريو',
    guidelines: 'ھدايتون',
    myBookings: 'منھنجي بڪنگ',
    help: 'مدد',
    loginSignup: 'لاگ ان / سائن اپ',
    logout: 'لاگ آئوٽ'
  },
  hero: {
    badge: 'سرڪاري درشن بڪنگ پورٽل',
    title: 'شري ڪرشن جنم ڀومي درشن',
    location: 'مٿرا، اتر پرديش',
    description: 'شري ڪرشن جنم ڀومي مندر لاءِ آن لائن درشن سلاٽ بڪ ڪريو ۽ پرامن درشن جو تجربو حاصل ڪريو.',
    primaryCta: 'هاڻي درشن بڪ ڪريو',
    secondaryCta: 'دستيابي چيڪ ڪريو'
  },
  guidelines: {
    pageTitle: 'ياترين لاءِ درشن ھدايتون',
    pageIntro: 'مندر ۾ داخلا جا قاعدا، لاڪر سھولت، بزرگن جي مدد ۽ آر تي جا وقت.',
    bookNow: 'درشن بڪنگ ڏانھن وڃو'
  },
  login: {
    pageTitle: 'پورٽل سائن ان',
    devoteeTab: 'عقيدتمند / ياتري',
    staffTab: 'اسٽاف',
    familyCodeTab: 'فئملي ڪوڊ لاگ ان',
    otpTab: 'موبائل او ٽي پي لاگ ان',
    familyCodeLabel: 'فئملي ڪوڊ (6 اکر)',
    phoneLabel: 'رجسٽرڊ موبائل نمبر',
    signInDevotee: 'سائن ان ڪريو'
  },
  booking: {
    pageTitle: 'پنهنجو درشن بڪ ڪريو',
    pageIntro: 'تاريخ ۽ وقت چونڊيو ۽ فوري QR پاس حاصل ڪريو.',
    confirmCta: 'بڪنگ پڪي ڪريو ۽ QR پاس وٺو'
  },
  myBookings: {
    pageTitle: 'منھنجي بڪنگ ۽ درشن پاس',
    pageIntro: 'پنھنجي موبائل نمبر يا فئملي ڪوڊ سان پاس ڏسو.',
    upcomingHeading: 'ايندڙ درشن پاس',
    previousHeading: 'پوئين / رد ٿيل پاس',
    noBookings: 'ڪابه بڪنگ نه ملي.'
  }
};

export const DOI_LOCALE = {
  brand: { title: 'यात्रा सहायक', subtitle: 'श्री कृष्ण जन्मभूमि • मथुरा' },
  nav: {
    home: 'मुक्ख पन्ना',
    book: 'दर्शन बुक करो',
    guidelines: 'दिशानिर्देश',
    myBookings: 'मेरी बुकिंग',
    help: 'मदद',
    loginSignup: 'लागिन / साइन अप',
    logout: 'लागआउट'
  },
  hero: {
    badge: 'सरकारी दर्शन बुकिंग पोर्टल',
    title: 'श्री कृष्ण जन्मभूमि दर्शन',
    location: 'मथुरा, उत्तर प्रदेश',
    description: 'श्री कृष्ण जन्मभूमि मंदर लेई ऑनलाइन दर्शन स्लॉट बुक करो ते सुखद दर्शन करो।',
    primaryCta: 'हुने दर्शन बुक करो',
    secondaryCta: 'उपलब्धता दिक्खो'
  },
  guidelines: {
    pageTitle: 'श्रद्धालु दर्शन दिशानिर्देश',
    pageIntro: 'मंदर प्रवेश नियम, लॉकर सुविधा, बुजुर्गें दी सहायता ते आरती दा समां।',
    bookNow: 'दर्शन बुकिंग पर जाओ'
  },
  login: {
    pageTitle: 'पोर्टल साइन इन',
    devoteeTab: 'श्रद्धालु / यात्री',
    staffTab: 'स्टाफ',
    familyCodeTab: 'फैमिली कोड कन्नै लागिन',
    otpTab: 'मोबाइल OTP कन्नै लागिन',
    familyCodeLabel: 'फैमिली कोड (६ अक्षर)',
    phoneLabel: 'रजिस्टर्ड मोबाइल नंबर',
    signInDevotee: 'साइन इन करो'
  },
  booking: {
    pageTitle: 'अपन दर्शन बुक करो',
    pageIntro: 'तारीख ते समां चुनो, परिवार दा ब्यौरा भरो ते तुरंत QR पास लैओ।',
    confirmCta: 'बुकिंग पक्की करो ते पास लैओ'
  },
  myBookings: {
    pageTitle: 'मेरी बुकिंग ते दर्शन पास',
    pageIntro: 'रजिस्टर्ड मोबाइल नंबर कन्नै अपन पास दिक्खो।',
    upcomingHeading: 'आने आले दर्शन पास',
    previousHeading: 'पिछ्ले / रद्द पास',
    noBookings: 'कोई बुकिंग नी लब्भी।'
  }
};

export const MNI_LOCALE = {
  brand: { title: 'য়াত্ৰা সহায়ক', subtitle: 'শ্রী কৃষ্ণ জন্মভূমি • মথুরা' },
  nav: {
    home: 'য়ুম',
    book: 'দর্শন বুক তৌবিয়ু',
    guidelines: 'লমজিং পথাপ',
    myBookings: 'ঐগী বুকিং',
    help: 'মতেং',
    loginSignup: 'লোগিন / সাইন অপ',
    logout: 'লোগআউট'
  },
  hero: {
    badge: 'অফিসিয়েল দর্শন বুকিং পোর্টেল',
    title: 'শ্রী কৃষ্ণ জন্মভূমি দর্শন',
    location: 'মথুরা, উত্তর প্রদেশ',
    description: 'শ্রী কৃষ্ণ জন্মভূমি লাইশঙগী ওনলাইন দর্শন স্লট বুক তৌবিয়ু অমসুং নুঙাইবা দর্শন ফংবিয়ু।',
    primaryCta: 'হৌজিক দর্শন বুক তৌবিয়ু',
    secondaryCta: 'ফংলিব্রা য়েংবিয়ু'
  },
  guidelines: {
    pageTitle: 'তীৰ্থযাত্রী দর্শন লমজিং পথাপ',
    pageIntro: 'লাইশঙদা চঙবগী নিয়ম, লোকর খুদোংচাবা, অহলশিংগী মতেং অমসুং আরতিগী মতম।',
    bookNow: 'দর্শন বুকিংদা চৎলু'
  },
  login: {
    pageTitle: 'পোর্টেল সাইন ইন',
    devoteeTab: 'ভক্ত / তীর্থযাত্রী',
    staffTab: 'ষ্ট্াফ',
    familyCodeTab: 'ইমুং কোড লোগিন',
    otpTab: 'মোবাইল OTP লোগিন',
    familyCodeLabel: 'ইমুং কোড (ময়েক ৬)',
    phoneLabel: 'রেজিষ্টার তৌরবা মোবাইল নম্বর',
    signInDevotee: 'সাইন ইন তৌবিয়ু'
  },
  booking: {
    pageTitle: 'নহাক্কী দর্শন বুক তৌবিয়ু',
    pageIntro: 'তারিখ অমসুং মতম খনবিয়ু অমসুং ডিজিটাল QR পাস লৌবিয়ু।',
    confirmCta: 'বুকিং শেন্নবিয়ু অমসুং QR পাস লৌবিয়ু'
  },
  myBookings: {
    pageTitle: 'ঐগী বুকিং অমসুং দর্শন পাস',
    pageIntro: 'রেজিষ্টার তৌরবা ফোন নত্রগা ইমুং কোডনা পাস য়েংবিয়ু।',
    upcomingHeading: 'লাক্কদৌরিবা দর্শন পাস',
    previousHeading: 'হান্নগী / কেন্সেল তৌরবা পাস',
    noBookings: 'বুকিং অমত্তা ফংদে।'
  }
};

export const SAT_LOCALE = {
  brand: { title: 'ᱡᱟᱛᱨᱟ ᱜᱚᱲᱚ', subtitle: 'ᱥᱨᱤ ᱠᱨᱤᱥᱱᱟ ᱡᱟᱱᱟᱢ ᱴᱷᱟᱶ • ᱢᱟᱛᱷᱩᱨᱟ' },
  nav: {
    home: 'ᱚᱲᱟᱜ',
    book: 'ᱫᱚᱨᱥᱚᱱ ᱵᱩᱠ',
    guidelines: 'ᱫᱤᱥᱟᱹ-ᱩᱫᱩᱜ',
    myBookings: 'ᱤᱧᱟᱜ ᱵᱩᱠᱤᱝ',
    help: 'ᱜᱚᱲᱚ',
    loginSignup: 'ᱞᱚᱜᱤᱱ / ᱥᱟᱭᱤᱱ ᱟᱯ',
    logout: 'ᱞᱚᱜᱽ ᱟᱣᱩᱴ'
  },
  hero: {
    badge: 'ᱚᱯᱷᱤᱥᱤᱭᱟᱞ ᱫᱚᱨᱥᱚᱱ ᱵᱩᱠᱤᱝ ᱯᱚᱨᱴᱟᱞ',
    title: 'ᱥᱨᱤ ᱠᱨᱤᱥᱱᱟ ᱡᱟᱱᱟᱢ ᱴᱷᱟᱶ ᱫᱚᱨᱥᱚᱱ',
    location: 'ᱢᱟᱛᱷᱩᱨᱟ, ᱩᱛᱛᱚᱨ ᱯᱨᱚᱫᱮᱥ',
    description: 'ᱥᱨᱤ ᱠᱨᱤᱥᱱᱟ ᱡᱟᱱᱟᱢ ᱴᱷᱟᱶ ᱢᱩᱸᱫᱤᱞ ᱞᱟᱹᱜᱤᱫ ᱚᱱᱞᱟᱭᱤᱱ ᱫᱚᱨᱥᱚᱱ ᱥᱞᱚᱴ ᱵᱩᱠ ᱢᱮ ᱟᱨ ᱥᱩᱞᱩᱠ ᱫᱚᱨᱥᱚᱱ ᱧᱟᱢ ᱢᱮ᱾',
    primaryCta: 'ᱱᱤᱛᱚᱜ ᱫᱚᱨᱥᱚᱱ ᱵᱩᱠ ᱢᱮ',
    secondaryCta: 'ᱢᱮᱱᱟᱜ-ᱟ ᱥᱮ ᱵᱟᱝ ᱧᱮᱞ ᱢᱮ'
  },
  guidelines: {
    pageTitle: 'ᱛᱤᱨᱛᱷᱚᱡᱟᱛᱨᱤ ᱫᱚᱨᱥᱚᱱ ᱫᱤᱥᱟᱹ-ᱩᱫᱩᱜ',
    pageIntro: 'ᱢᱩᱸᱫᱤᱞ ᱵᱚᱞᱚᱱ ᱱᱤᱭᱚᱢ, ᱞᱚᱠᱟᱨ ᱥᱩᱵᱤᱫᱷᱟ, ᱩᱢᱮᱨᱟᱱ ᱠᱚ ᱞᱟᱹᱜᱤᱫ ᱜᱚᱲᱚ ᱟᱨ ᱟᱨᱚᱛᱤ ᱚᱠᱛᱚ᱾',
    bookNow: 'ᱫᱚᱨᱥᱚᱱ ᱵᱩᱠᱤᱝ ᱥᱮᱱᱚᱜ ᱢᱮ'
  },
  login: {
    pageTitle: 'ᱯᱚᱨᱴᱟᱞ ᱞᱚᱜᱤᱱ',
    devoteeTab: 'ᱵᱷᱚᱠᱛᱚ / ᱡᱟᱛᱨᱤ',
    staffTab: 'ᱠᱟᱹᱢᱤᱭᱟᱹ',
    familyCodeTab: 'ᱜᱷᱟᱨᱚᱸᱡᱽ ᱠᱳᱰ ᱞᱚᱜᱤᱱ',
    otpTab: 'ᱢᱳᱵᱟᱭᱤᱞ OTP ᱞᱚᱜᱤᱱ',
    familyCodeLabel: 'ᱜᱷᱟᱨᱚᱸᱡᱽ ᱠᱳᱰ (᱖ ᱪᱤᱠᱤ)',
    phoneLabel: 'ᱨᱮᱡᱤᱥᱴᱟᱨ ᱢᱳᱵᱟᱭᱤᱞ ᱱᱚᱢᱵᱚᱨ',
    signInDevotee: 'ᱞᱚᱜᱤᱱ ᱢᱮ'
  },
  booking: {
    pageTitle: 'ᱟᱢᱟᱜ ᱫᱚᱨᱥᱚᱱ ᱵᱩᱠ ᱢᱮ',
    pageIntro: 'ᱢᱟᱹᱦᱤᱛ ᱟᱨ ᱚᱠᱛᱚ ᱵᱟᱪᱷᱟᱣ ᱢᱮ ᱟᱨ ᱰᱤᱡᱤᱴᱟᱞ QR ᱯᱟᱥ ᱧᱟᱢ ᱢᱮ᱾',
    confirmCta: 'ᱵᱩᱠᱤᱝ ᱴᱷᱟᱹᱣᱠᱟᱹᱭ ᱢᱮ ᱟᱨ ᱯᱟᱥ ᱧᱟᱢ ᱢᱮ'
  },
  myBookings: {
    pageTitle: 'ᱤᱧᱟᱜ ᱵᱩᱠᱤᱝ ᱟᱨ ᱫᱚᱨᱥᱚᱱ ᱯᱟᱥ',
    pageIntro: 'ᱨᱮᱡᱤᱥᱴᱟᱨ ᱢᱳᱵᱟᱭᱤᱞ ᱛᱮ ᱯᱟᱥ ᱧᱮᱞ ᱢᱮ᱾',
    upcomingHeading: 'ᱦᱤᱡᱩᱜ ᱠᱟᱱ ᱫᱚᱨᱥᱚᱱ ᱯᱟᱥ',
    previousHeading: 'ᱢᱟᱲᱟᱝ / ᱵᱟᱹᱛᱤᱞ ᱟᱠᱟᱱ ᱯᱟᱥ',
    noBookings: 'ᱡᱟᱦᱟᱱ ᱵᱩᱠᱤᱝ ᱵᱟᱝ ᱧᱟᱢ ᱞᱮᱱᱟ᱾'
  }
};

export const BRX_LOCALE = {
  brand: { title: 'जात्रा हेफाजाबग्रा', subtitle: 'श्री कृष्ण जन्मभूमि • मथुरा' },
  nav: {
    home: 'नखर',
    book: 'दर्शन बुक खालाम',
    guidelines: 'बिथोनफोर',
    myBookings: 'आंनि बुकिंग',
    help: 'हेफाजाब',
    loginSignup: 'लॉगिन / साइन अप',
    logout: 'लॉगआउट'
  },
  hero: {
    badge: 'अफिसियेल दर्शन बुकिंग पोर्टल',
    title: 'श्री कृष्ण जन्मभूमि दर्शन',
    location: 'मथुरा, उत्तर प्रदेश',
    description: 'श्री कृष्ण जन्मभूमि मन्दिरनि थाखाय अनलाइन दर्शन स्लॉट बुक खालाम आरो मोजां दर्शन मोन।',
    primaryCta: 'दा दर्शन बुक खालाम',
    secondaryCta: 'दं ना गैया नाय'
  },
  guidelines: {
    pageTitle: 'जाथ्रिफोरनि दर्शन बिथोनफोर',
    pageIntro: 'मन्दिर हाबनायनि नियम, लकार सुबिदा, बैसो गोरा सुबुंफोरनि हेफाजाब आरो आरतिनि सम।',
    bookNow: 'दर्शन बुकिंगआव थां'
  },
  login: {
    pageTitle: 'पोर्टल लॉगिन',
    devoteeTab: 'भक्त / जाथ्रि',
    staffTab: 'स्टाफ',
    familyCodeTab: 'नखर कोड लॉगिन',
    otpTab: 'मोबाइल OTP लॉगिन',
    familyCodeLabel: 'नखर कोड (६ हांखो)',
    phoneLabel: 'रेजिस्टार मोबाइल नम्बर',
    signInDevotee: 'लॉगिन खालाम'
  },
  booking: {
    pageTitle: 'नोंनि दर्शन बुक खालाम',
    pageIntro: 'अक्त आरो सम सायख’ आरो दिजितेल QR पास मोन।',
    confirmCta: 'बुकिंग थि खालाम आरो पास ला'
  },
  myBookings: {
    pageTitle: 'आंनि बुकिंग आरो दर्शन पास',
    pageIntro: 'रेजिस्टार मोबाइल नम्बराव पास नाय।',
    upcomingHeading: 'फैगौ दर्शन पास',
    previousHeading: 'सिगांनि / बातिल पास',
    noBookings: 'जेबो बुकिंग मोनाखै।'
  }
};
