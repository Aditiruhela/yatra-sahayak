export default {
  brand: {
    title: 'Yatra Sahayak',
    subtitle: 'Shri Krishna Janmabhoomi • Mathura'
  },
  nav: {
    home: 'Home',
    book: 'Book Darshan',
    guidelines: 'Guidelines',
    myBookings: 'My Bookings',
    help: 'Help',
    checkin: 'Gate Check-in',
    counter: 'Counter Desk',
    insights: 'Admin Insights',
    assistant: 'AI Sahayak',
    loginSignup: 'Login / Sign Up',
    logout: 'Logout'
  },
  hero: {
    badge: 'Official Darshan Booking Portal',
    title: 'Shri Krishna Janmabhoomi Darshan',
    location: 'Mathura, Uttar Pradesh',
    description:
      'Book your online darshan slot for Shri Krishna Janmabhoomi Temple and get a smooth, convenient and secure darshan experience.',
    primaryCta: 'Book Darshan Now',
    secondaryCta: 'Check Availability'
  },
  features: {
    onlineBooking: { title: 'Online Slot Booking', subtitle: 'Easy & Quick' },
    verifiedSecure: { title: 'Verified & Secure', subtitle: 'Official Portal' },
    qrPass: { title: 'Digital QR Pass', subtitle: 'Hassle-free Entry' },
    crowdForecast: { title: 'Crowd Forecast', subtitle: 'Plan Your Visit' }
  },
  slotsSection: {
    heading: 'Available Darshan Slots',
    morning: {
      title: 'Pratahkaal Darshan',
      subtitle: 'Morning',
      time: '05:30 AM – 12:00 PM'
    },
    evening: {
      title: 'Saayankaal Darshan',
      subtitle: 'Evening',
      time: '04:00 PM – 09:30 PM'
    },
    festival: {
      title: 'Vishesh Parv & Tyohar',
      subtitle: 'Raat tak',
      time: '07:00 AM – 02:00 AM'
    },
    forecastCard: {
      title: '5-Day Crowd Forecast',
      subtitle: 'Bheed Anuman & Slot Salah'
    }
  },
  bookingFlow: {
    heading: 'Book Your Darshan',
    cta: 'Start Darshan Booking',
    steps: [
      { number: 1, title: 'Select Date', description: 'Choose your darshan date.' },
      { number: 2, title: 'Choose Slot', description: 'Choose available darshan timing.' },
      { number: 3, title: 'Add Visitors', description: 'Enter yatri details.' },
      { number: 4, title: 'Confirm Booking', description: 'Review and complete booking.' }
    ]
  },
  forecastSection: {
    heading: '5-Day Crowd Forecast',
    subheading: 'Estimated devotee turnout based on verified festival calendar, weekday patterns, and Mathura weather (not a live visitor count).',
    liveWeather: 'Weather Forecast Live (IST)',
    fallbackWeather: 'Baseline Estimate Active',
    loading: 'Loading crowd forecast...',
    empty: 'Crowd forecast unavailable right now.',
    suggestedLabel: 'Best slot:',
    suggestedCalm: '05:30 AM – 09:00 AM',
    suggestedModerate: '05:30 AM – 07:00 AM',
    suggestedRush: 'Early 05:30 AM or 03:30 PM',
    devoteesUnit: 'estimated devotees',
    levelLow: 'Low Crowd',
    levelModerate: 'Moderate Crowd',
    levelHigh: 'High Crowd',
    levelVeryHigh: 'Very High Crowd',
    bookCta: 'Reserve Slot'
  },
  guidelinesPreview: {
    heading: 'Darshan Guidelines',
    viewAll: 'View All Guidelines',
    items: [
      'Arrive before your selected slot.',
      'Keep Digital QR Pass ready.',
      'Carry valid ID.',
      'Follow temple security instructions.',
      'Check restricted items before arrival.'
    ]
  },
  guidelines: {
    pageTitle: 'Pilgrim Darshan Guidelines',
    pageIntro: 'Essential entry protocol, locker rules, senior citizen assistance, and timings for Shri Krishna Janmabhoomi Temple.',
    bookNow: 'Proceed to Book Darshan',
    aartiHeading: 'Daily Temple Aarti Schedule',
    rules: [
      {
        id: 'entry-timing',
        category: 'Arrival & Reporting',
        title: 'Report 15 Minutes Before Slot Time',
        description: 'Arrive at the designated temple entry gate at least 15 minutes prior to your reserved slot window to pass security smoothly.'
      },
      {
        id: 'qr-pass',
        category: 'Digital Entry Pass',
        title: 'Carry Digital QR Pass & Access PIN',
        description: 'Save your QR Pass screenshot or keep your 6-character Family Code ready. All members listed under the pass should enter together.'
      },
      {
        id: 'prohibited-items',
        category: 'Security & Locker Facility',
        title: 'Deposit Electronics Before Entry',
        description: 'Mobile phones, smartwatches, cameras, leather belts/wallets, and power banks are not permitted inside the sanctum. Free/nominal cloakrooms are available near Gate 1 & Gate 3.'
      },
      {
        id: 'accessibility',
        category: 'Senior Citizen & Divyang Support',
        title: 'Wheelchair & E-Rickshaw Desk',
        description: 'Senior citizens and differently-abled devotees can avail complimentary wheelchair and battery cart assistance at Gate 1 and Gate 3 assistance counters.'
      },
      {
        id: 'quota-fairness',
        category: 'Fairness Policy',
        title: '65% Online + 35% Counter Allocation',
        description: 'Every darshan hour reserves 65% seats for online booking and 35% strictly for walk-in counter devotees to guarantee fair offline and online access.'
      },
      {
        id: 'cancellation',
        category: 'Slot Modification',
        title: 'Responsible Cancellation',
        description: 'If your travel plan changes, cancel your slot from "My Bookings" so your reserved seats immediately open for fellow pilgrims.'
      }
    ],
    aartiList: [
      { name: 'Mangala Aarti', time: '05:30 AM', session: 'Morning' },
      { name: 'Shringar Aarti', time: '08:00 AM', session: 'Morning' },
      { name: 'Rajbhog Aarti', time: '11:45 AM', session: 'Morning' },
      { name: 'Sandhya Aarti', time: '06:30 PM', session: 'Evening' },
      { name: 'Shayan Aarti', time: '09:15 PM', session: 'Evening' }
    ]
  },
  login: {
    pageTitle: 'Portal Sign In',
    pageIntro: 'Shri Krishna Janmabhoomi Darshan Yatra Sahayak Portal',
    devoteeTab: 'Devotee / Pilgrim',
    staffTab: 'Staff / Admin',
    familyCodeTab: 'Family Code Login',
    otpTab: 'Mobile OTP Login',
    emailOtpTab: 'Email OTP Login',
    familyCodeLabel: 'Family Code (6 Characters)',
    familyCodePlaceholder: 'e.g. 44TJ2M',
    phoneLabel: 'Registered Mobile Number',
    phonePlaceholder: 'e.g. 9876543210',
    signInDevotee: 'Sign In as Devotee',
    signingIn: 'Signing in...',
    otpPhoneLabel: '10-Digit Mobile Number',
    emailLabel: 'Email Address (Gmail, Outlook, Yahoo, etc.)',
    emailPlaceholder: 'e.g. devotee@gmail.com',
    sendOtp: 'Send Verification OTP',
    sendEmailOtp: 'Send Email OTP',
    sendingOtp: 'Sending OTP...',
    otpCodeLabel: 'Enter 6-Digit OTP',
    otpCodePlaceholder: 'e.g. 123456',
    verifyOtp: 'Verify OTP & Sign In',
    verifyEmailOtp: 'Verify Code & Sign In',
    verifying: 'Verifying OTP...',
    resendIn: 'Resend in',
    resendNow: 'Resend OTP Now',
    staffUsernameLabel: 'Staff Username',
    staffPasswordLabel: 'Password',
    signInStaff: 'Sign In as Staff',
    loginSuccess: 'Login successful!',
    otpSentSuccess: 'OTP sent to'
  },
  booking: {
    pageTitle: 'Book Your Darshan',
    pageIntro: 'Select date and slot for Shri Krishna Janmabhoomi darshan, register family members, and receive instant Digital QR Pass.',
    stepDateSlot: '1. Date & Slot',
    stepVisitors: '2. Visitor Details',
    stepReview: '3. Review & Pass',
    timeSlotSection: '2. Visit Time Slot',
    confirmCta: 'Confirm Booking & Generate QR Pass',
    confirmingCta: 'Confirming Reservation...',
    guestBanner: 'Sign in to auto-fill member details and access bookings.',
    loginAction: 'Login / Sign Up',
    stepper: {
      step1: 'Date & Slot',
      step2: 'Visitor Details',
      step3: 'Review & Pass',
      stepWord: 'Step',
      ariaLabel: 'Booking progress steps'
    },
    visitDateHeading: 'Visit Date (Darshan ki Taarikh)',
    selectStep1Hint: 'Select a valid date and open time slot to continue.',
    continueBtn: 'Continue',
    previousBtn: 'Previous',
    continueToReviewBtn: 'Continue to Review',
    bookingConfirmedBadge: 'Booking Confirmed',
    passReadyHeading: 'Your Digital Darshan QR Pass is Ready',
    passReadySub: 'Present this QR code or your Family Code at the temple entry gate 15 minutes before your slot.',
    downloadPassBtn: 'Download Pass',
    preparingPass: 'Preparing Pass...',
    viewMyBookingsBtn: 'View My Bookings',
    bookAnotherBtn: 'Book Another Darshan',
    slotPicker: {
      selectDatePrompt: 'Select a date from the calendar above to view live hourly darshan slots.',
      loadingSlots: 'Checking live slot availability...',
      festivalNotice: '★ Vishesh Tyohar Slot Schedule: Mandir open until 02:00 AM.',
      left: 'left',
      closed: 'CLOSED',
      full: 'FULL'
    },
    visitorForm: {
      familyNameLabel: 'Family / Group Name (Parivar ka Naam)',
      familyNamePlaceholder: 'e.g. Sharma Parivar or Personal Visit',
      leadPhoneLabel: 'Lead Mobile Number (10 digits)',
      leadPhonePlaceholder: 'e.g. 9876543210',
      leadPhoneHint: 'Used as emergency contact and for booking confirmation.',
      memberCountLabel: 'Number of Visitors (Max 15)',
      quickSelect: 'Quick select:',
      pilgrimNamesHeading: 'Visitor Details',
      memberNamePlaceholder: 'Visitor Name',
      addVisitorBtn: 'Add Visitor',
      removeVisitorBtn: 'Remove',
      hasPhone: 'Has a Phone',
      belongingsTitle: 'Cloakroom Item Declaration (Optional Estimate)',
      phonesCount: 'Phones',
      backpacksCount: 'Backpacks',
      otherLuggageCount: 'Other Luggage',
      suitcasesCount: 'Large Suitcases',
      noBelongingsBtn: 'No Belongings',
      accessPinLabel: 'Create Personal Access PIN (4-6 digits to view or cancel pass)',
      accessPinRequiredLabel: 'Create Personal Access PIN (4-6 digits to view or cancel pass)',
      accessPinOptionalLabel: 'Optional Recovery Access PIN (4-6 digits, optional when signed in)',
      accessPinRequiredHint: 'Choose a private 4-6 digit PIN you will remember to retrieve or cancel this booking.',
      accessPinOptionalHint: 'Signed-in bookings appear automatically in My Bookings. Adding a PIN is optional.',
      accessPinPlaceholder: 'Create 4-6 digit PIN',
      accessPinOptionalPlaceholder: 'Optional 4-6 digit PIN',
      showPin: 'Show',
      hidePin: 'Hide'
    },
    review: {
      heading: 'Booking Summary Review',
      editDateBtn: 'Edit Date & Slot',
      editVisitorsBtn: 'Edit Visitors',
      dateLabel: 'Visit Date',
      slotLabel: 'Time Slot',
      seatsLeft: 'seats available',
      pilgrimsLabel: 'Visitors',
      totalVisitorsLabel: 'Total Visitors',
      personsUnit: 'person(s)',
      leadLabel: 'Family / Group Name',
      visitorsHeading: 'Registered Visitor Names',
      carriesPhone: 'Carrying phone',
      crowdLabel: 'Estimated Crowd Level',
      crowdLow: 'Low / Calm Crowd',
      crowdModerate: 'Moderate Crowd',
      crowdHigh: 'High / Festival Crowd',
      guidelinesHeading: 'Applicable Temple Entry Guidelines',
      belongingsHeading: 'Estimated Cloakroom Item Declaration',
      estimateDisclaimer: 'Declaration is an estimate only. Actual deposited items & applicable locker allocations are confirmed physically by cloakroom staff.',
      freeGraceLabel: 'Free Storage Window:',
      termsAckLabel: 'I acknowledge that declared items are an estimate only and overstay fees (after free slot + grace period) apply based on staff-verified belongings.'
    },
    calendar: {
      legendCalm: 'Shanti Darshan (<1.3x)',
      legendModerate: 'Madhya Bheed (1.3x - 1.8x)',
      legendRush: 'Ati Bheed (Special / Weekend)'
    }
  },
  myBookings: {
    pageTitle: 'My Bookings & Darshan Pass',
    pageIntro: 'View bookings linked to your account or verify an existing booking using your phone / Family Code and personal Access PIN.',
    guestBanner: 'Sign in with Email OTP, Mobile OTP, or Family Code to load your bookings automatically.',
    refreshBtn: 'Refresh Bookings',
    refreshingBtn: 'Refreshing...',
    loadingAccount: 'Loading your darshan bookings...',
    emptyTitle: 'No Bookings on Your Account Yet',
    emptyDesc: 'Book a new darshan slot now or use "Find an existing booking" below to retrieve an older reservation.',
    bookNowCta: 'Book Darshan Now',
    findExistingToggle: 'Find an existing booking',
    findExistingTitle: 'Find an existing booking',
    findExistingSub: 'Retrieve an earlier reservation using your mobile number or Family Code and personal Access PIN.',
    openSearchBtn: 'Find Existing Booking',
    hideSearchBtn: 'Hide Lookup',
    orFamilyCodeDivider: '— OR enter Family Code directly with PIN —',
    familyCodeLabel: 'Family Code (6 Characters)',
    searchHeading: 'Find Your Bookings',
    phoneLabel: 'Registered Mobile Number',
    pinLabel: 'Access PIN (4-6 digits)',
    pinPlaceholder: 'Enter your Access PIN',
    findBtn: 'Verify & View Booking',
    searching: 'Verifying booking...',
    upcomingHeading: 'Upcoming Bookings',
    completedHeading: 'Completed Visits',
    cancelledHeading: 'Cancelled Bookings',
    previousHeading: 'Past / Cancelled Bookings',
    noUpcoming: 'No upcoming confirmed bookings.',
    noBookings: 'No bookings found.',
    cancelBtn: 'Cancel Booking',
    cancelling: 'Cancelling...',
    viewQrBtn: 'View QR Pass',
    downloadQrBtn: 'Download Pass',
    linkBookingBtn: 'Save to My Account',
    visitorsCountLabel: 'Visitors',
    personsUnit: 'member(s)',
    statusConfirmed: 'Confirmed',
    statusCheckedIn: 'Checked In',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled'
  },
  help: {
    pageTitle: 'Pilgrim Help & AI Yatra Sahayak',
    pageIntro: 'Ask questions in English, Hindi, or regional languages about live slot availability, crowd levels, aarti timings, or your family pass.',
    faqsHeading: 'Frequently Asked Questions',
    assistantHeading: 'Yatra Sahayak AI Chat',
    helpdeskTitle: 'Temple Helpdesk',
    locationLabel: 'Location:',
    gatesLabel: 'Entry Gates:',
    hoursLabel: 'Hours:',
    locationVal: 'Shri Krishna Janmasthan Complex, Mathura, Uttar Pradesh 281001',
    gatesVal: 'Gate 1 (Main Entry & Seniors Desk) · Gate 3 (Cloakroom & Counter Passes)',
    hoursVal: 'Helpdesk active daily during darshan hours (05:30 AM – 09:30 PM)'
  },
  assistantFabLabel: 'AI Sahayak',
  footer: {
    templeLine: 'Yatra Sahayak · Shri Krishna Janmabhoomi Temple, Mathura',
    timingsLine: 'Daily Darshan: 05:30 AM – 12:00 PM | 04:00 PM – 09:30 PM · Nitya Aarti: 05:30 AM, 08:00 AM, 06:30 PM & 09:15 PM',
    copyright: 'Official Temple Devotee Facilitation & Queue Fairness Portal'
  }
};
