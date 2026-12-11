/**
 * Government forms that can be reviewed with the form OCR review workflow (#2755).
 *
 * Each entry is a Civic Help Setu intake form, written for this app. It is NOT a copy of an
 * official government form and must not be presented as one. Every form says which existing
 * service workflow of the app receives the corrected values (`workflow`):
 *
 *   certificate-application  -> certificate readiness checker (#1400,
 *                               src/services/certificateReadinessService.js, /certificate-readiness)
 *   civil-record-correction  -> birth and death record correction case builder (#1404,
 *                               src/services/birthDeathCorrectionCaseService.js, /birth-death-correction)
 *
 * The field definitions use the schema format of the merged review core
 * (src/services/formOcrCorrectionService.js, PR #2888): key, type, required, options,
 * maxLength. `toCoreSchema()` turns an entry into that schema for one language. The option
 * codes of the workflow fields are the ids those services already use, so the hand-off maps
 * values without guessing.
 *
 * `retain: 'last4'` marks a text field of which only the last four characters are stored
 * after submission (identity-number fields of type `aadhaar` are always stored that way).
 *
 * Labels, help text and option labels are given in the four languages the app supports
 * (English, Hindi, Bengali, Tamil). The Hindi, Bengali and Tamil text has not been reviewed
 * by native speakers yet.
 *
 * SAMPLE_OCR_RESULTS are SYNTHETIC: invented names and places, a made-up engine name, no
 * identity number. They let the review screen be tried without an OCR engine.
 */
import { CERTIFICATE_JURISDICTIONS, CERTIFICATE_TYPES } from '../services/certificateReadinessService.js';
import { COMPETENT_REGISTRARS, CORRECTION_CATEGORIES } from '../services/birthDeathCorrectionCaseService.js';

export const FORM_REVIEW_LANGUAGES = Object.freeze(['en', 'hi', 'bn', 'ta']);

const t = (en, hi, bn, ta) => Object.freeze({ en, hi, bn, ta });

/** Certificate types the readiness checker knows, minus birth and death (those are registrations, not applications here). */
const CERTIFICATE_OPTIONS = ['income', 'domicile', 'caste', 'residence'].filter((id) => CERTIFICATE_TYPES.some((c) => c.id === id));
const STATE_OPTIONS = CERTIFICATE_JURISDICTIONS.map((j) => j.id);
const REGISTRAR_OPTIONS = Object.keys(COMPETENT_REGISTRARS);
const CORRECTION_OPTIONS = CORRECTION_CATEGORIES.map((c) => c.id);

const STATE_LABELS = Object.freeze({
  'IN-DL': t('Delhi', 'दिल्ली', 'দিল্লি', 'டெல்லி'),
  'IN-KA': t('Karnataka', 'कर्नाटक', 'কর্ণাটক', 'கர்நாடகா'),
  'IN-UP': t('Uttar Pradesh', 'उत्तर प्रदेश', 'উত্তরপ্রদেশ', 'உத்தரப் பிரதேசம்'),
  'IN-UNVERIFIED': t('Other state or local body', 'अन्य राज्य या स्थानीय निकाय', 'অন্য রাজ্য বা স্থানীয় সংস্থা', 'பிற மாநிலம் அல்லது உள்ளாட்சி'),
});

const FIELDS = {
  stateCode: {
    key: 'stateCode', type: 'enum', required: true, options: STATE_OPTIONS,
    label: t('State or local body', 'राज्य या स्थानीय निकाय', 'রাজ্য বা স্থানীয় সংস্থা', 'மாநிலம் அல்லது உள்ளாட்சி'),
    help: t('Decides which office and which document list apply.', 'इससे तय होता है कि कौन सा कार्यालय और कौन सी दस्तावेज़ सूची लागू होगी।', 'কোন অফিস ও কোন নথির তালিকা প্রযোজ্য তা এটি ঠিক করে।', 'எந்த அலுவலகம், எந்த ஆவணப் பட்டியல் பொருந்தும் என்பதை இது தீர்மானிக்கிறது.'),
    optionLabels: STATE_LABELS,
  },
  mobile: {
    key: 'mobile', type: 'phone', required: false,
    label: t('Mobile number', 'मोबाइल नंबर', 'মোবাইল নম্বর', 'கைபேசி எண்'),
    help: t('10 digits, optional. Used only by the office handling the form.', '10 अंक, वैकल्पिक। केवल फ़ॉर्म देखने वाला कार्यालय उपयोग करेगा।', '১০ অঙ্ক, ঐচ্ছিক। শুধু ফর্মটি দেখা অফিস ব্যবহার করবে।', '10 இலக்கங்கள், விருப்பத்தேர்வு. படிவத்தைக் கையாளும் அலுவலகம் மட்டுமே பயன்படுத்தும்.'),
  },
};

export const GOVERNMENT_FORMS = Object.freeze([
  Object.freeze({
    id: 'certificate-application',
    version: 1,
    title: t('Certificate application (income, domicile, caste, residence)', 'प्रमाणपत्र आवेदन (आय, अधिवास, जाति, निवास)', 'শংসাপত্রের আবেদন (আয়, স্থায়ী বাসিন্দা, জাতি, বাসস্থান)', 'சான்றிதழ் விண்ணப்பம் (வருமானம், இருப்பிடம், சாதி, குடியிருப்பு)'),
    summary: t(
      'Review the details read from your filled certificate form. The corrected form is checked against the document list of the certificate readiness checker.',
      'अपने भरे हुए प्रमाणपत्र फ़ॉर्म से पढ़े गए विवरण जाँचें। सुधारा गया फ़ॉर्म प्रमाणपत्र तैयारी जाँचकर्ता की दस्तावेज़ सूची से मिलाया जाता है।',
      'আপনার পূরণ করা শংসাপত্র ফর্ম থেকে পড়া তথ্য যাচাই করুন। সংশোধিত ফর্মটি শংসাপত্র প্রস্তুতি পরীক্ষকের নথির তালিকার সঙ্গে মেলানো হয়।',
      'நிரப்பிய சான்றிதழ் படிவத்திலிருந்து படிக்கப்பட்ட விவரங்களைச் சரிபாருங்கள். திருத்திய படிவம் சான்றிதழ் தயார்நிலை சரிபார்ப்பின் ஆவணப் பட்டியலுடன் ஒப்பிடப்படும்.',
    ),
    workflow: Object.freeze({ id: 'certificate-readiness', route: '/certificate-readiness' }),
    jurisdictionField: 'stateCode',
    fields: Object.freeze([
      {
        key: 'certificateType', type: 'enum', required: true, options: CERTIFICATE_OPTIONS,
        label: t('Certificate type', 'प्रमाणपत्र का प्रकार', 'শংসাপত্রের ধরন', 'சான்றிதழ் வகை'),
        help: t('Which certificate you are applying for.', 'आप किस प्रमाणपत्र के लिए आवेदन कर रहे हैं।', 'আপনি কোন শংসাপত্রের জন্য আবেদন করছেন।', 'எந்தச் சான்றிதழுக்கு விண்ணப்பிக்கிறீர்கள்.'),
        optionLabels: {
          income: t('Income certificate', 'आय प्रमाणपत्र', 'আয়ের শংসাপত্র', 'வருமானச் சான்றிதழ்'),
          domicile: t('Domicile certificate', 'अधिवास प्रमाणपत्र', 'স্থায়ী বাসিন্দা শংসাপত্র', 'இருப்பிடச் சான்றிதழ்'),
          caste: t('Caste or community certificate', 'जाति या समुदाय प्रमाणपत्र', 'জাতি বা সম্প্রদায় শংসাপত্র', 'சாதி அல்லது சமூகச் சான்றிதழ்'),
          residence: t('Residence certificate', 'निवास प्रमाणपत्र', 'বাসস্থান শংসাপত্র', 'குடியிருப்புச் சான்றிதழ்'),
        },
      },
      FIELDS.stateCode,
      {
        key: 'applicantName', type: 'text', required: true, maxLength: 100,
        label: t('Applicant name', 'आवेदक का नाम', 'আবেদনকারীর নাম', 'விண்ணப்பதாரர் பெயர்'),
        help: t('As written on your identity document.', 'जैसा आपके पहचान दस्तावेज़ पर लिखा है।', 'আপনার পরিচয়পত্রে যেমন লেখা আছে।', 'உங்கள் அடையாள ஆவணத்தில் உள்ளபடி.'),
      },
      {
        key: 'guardianName', type: 'text', required: false, maxLength: 100,
        label: t("Father's, mother's or spouse's name", 'पिता, माता या पति/पत्नी का नाम', 'বাবা, মা বা স্বামী/স্ত্রীর নাম', 'தந்தை, தாய் அல்லது வாழ்க்கைத்துணை பெயர்'),
        help: t('Optional.', 'वैकल्पिक।', 'ঐচ্ছিক।', 'விருப்பத்தேர்வு.'),
      },
      {
        key: 'dateOfBirth', type: 'date', required: true,
        label: t('Date of birth', 'जन्म तिथि', 'জন্ম তারিখ', 'பிறந்த தேதி'),
        help: t('Day, month, year, for example 05/08/1990.', 'दिन, महीना, वर्ष, जैसे 05/08/1990।', 'দিন, মাস, বছর, যেমন 05/08/1990।', 'நாள், மாதம், ஆண்டு, எ.கா. 05/08/1990.'),
      },
      {
        key: 'age', type: 'number', required: false, maxLength: 3,
        label: t('Age in years', 'आयु (वर्ष)', 'বয়স (বছর)', 'வயது (ஆண்டுகள்)'),
        help: t('Optional. Checked against the date of birth.', 'वैकल्पिक। जन्म तिथि से मिलाई जाती है।', 'ঐচ্ছিক। জন্ম তারিখের সঙ্গে মেলানো হয়।', 'விருப்பத்தேர்வு. பிறந்த தேதியுடன் ஒப்பிடப்படும்.'),
      },
      FIELDS.mobile,
      {
        key: 'email', type: 'email', required: false, maxLength: 120,
        label: t('E-mail', 'ई-मेल', 'ই-মেল', 'மின்னஞ்சல்'),
        help: t('Optional.', 'वैकल्पिक।', 'ঐচ্ছিক।', 'விருப்பத்தேர்வு.'),
      },
      {
        key: 'addressLine', type: 'text', required: true, maxLength: 200,
        label: t('Address', 'पता', 'ঠিকানা', 'முகவரி'),
        help: t('House, street, locality and town.', 'मकान, गली, मोहल्ला और शहर।', 'বাড়ি, রাস্তা, এলাকা ও শহর।', 'வீடு, தெரு, பகுதி, ஊர்.'),
      },
      {
        key: 'pincode', type: 'pincode', required: true,
        label: t('PIN code', 'पिन कोड', 'পিন কোড', 'அஞ்சல் குறியீடு'),
        help: t('6 digits.', '6 अंक।', '৬ অঙ্ক।', '6 இலக்கங்கள்.'),
      },
      {
        key: 'residenceType', type: 'enum', required: false, options: ['owned', 'rented', 'family'],
        label: t('Type of residence', 'निवास का प्रकार', 'বাসস্থানের ধরন', 'குடியிருப்பு வகை'),
        help: t('A rented home adds the rent agreement to the document list.', 'किराये के घर पर दस्तावेज़ सूची में किराया अनुबंध जुड़ता है।', 'ভাড়া বাড়ি হলে নথির তালিকায় ভাড়ার চুক্তি যোগ হয়।', 'வாடகை வீடு என்றால் ஆவணப் பட்டியலில் வாடகை ஒப்பந்தம் சேரும்.'),
        optionLabels: {
          owned: t('Own home', 'अपना घर', 'নিজের বাড়ি', 'சொந்த வீடு'),
          rented: t('Rented', 'किराये का', 'ভাড়া', 'வாடகை'),
          family: t('Family home', 'परिवार का घर', 'পরিবারের বাড়ি', 'குடும்ப வீடு'),
        },
      },
      {
        key: 'annualFamilyIncome', type: 'number', required: false, maxLength: 12,
        label: t('Annual family income (rupees)', 'वार्षिक पारिवारिक आय (रुपये)', 'বার্ষিক পারিবারিক আয় (টাকা)', 'ஆண்டு குடும்ப வருமானம் (ரூபாய்)'),
        help: t('Digits only, for an income certificate.', 'केवल अंक, आय प्रमाणपत्र के लिए।', 'শুধু অঙ্ক, আয়ের শংসাপত্রের জন্য।', 'இலக்கங்கள் மட்டும், வருமானச் சான்றிதழுக்கு.'),
      },
      {
        key: 'identityNumber', type: 'aadhaar', required: false,
        label: t('12-digit identity number (optional)', '12 अंकों की पहचान संख्या (वैकल्पिक)', '১২ অঙ্কের পরিচয় নম্বর (ঐচ্ছিক)', '12 இலக்க அடையாள எண் (விருப்பத்தேர்வு)'),
        help: t(
          'Optional. Only the last four digits are kept. The checksum check is a format check, not proof of identity.',
          'वैकल्पिक। केवल अंतिम चार अंक रखे जाते हैं। चेकसम जाँच केवल प्रारूप की जाँच है, पहचान का प्रमाण नहीं।',
          'ঐচ্ছিক। শুধু শেষ চারটি অঙ্ক রাখা হয়। চেকসাম যাচাই কেবল বিন্যাসের যাচাই, পরিচয়ের প্রমাণ নয়।',
          'விருப்பத்தேர்வு. கடைசி நான்கு இலக்கங்கள் மட்டுமே வைக்கப்படும். சரிபார்ப்பு எண் சோதனை வடிவச் சோதனை மட்டுமே, அடையாளச் சான்று அல்ல.',
        ),
      },
    ]),
    crossChecks: Object.freeze([{ id: 'age-dob', type: 'age_matches_dob', dob: 'dateOfBirth', age: 'age' }]),
  }),
  Object.freeze({
    id: 'civil-record-correction',
    version: 1,
    title: t('Birth or death record correction', 'जन्म या मृत्यु रिकॉर्ड में सुधार', 'জন্ম বা মৃত্যু রেকর্ড সংশোধন', 'பிறப்பு அல்லது இறப்புப் பதிவுத் திருத்தம்'),
    summary: t(
      'Review the details read from your filled correction request. The corrected form becomes a correction case packet from the record correction case builder.',
      'अपने भरे हुए सुधार अनुरोध से पढ़े गए विवरण जाँचें। सुधारा गया फ़ॉर्म रिकॉर्ड सुधार केस बिल्डर का केस पैकेट बनता है।',
      'আপনার পূরণ করা সংশোধনের অনুরোধ থেকে পড়া তথ্য যাচাই করুন। সংশোধিত ফর্মটি রেকর্ড সংশোধন কেস বিল্ডারের কেস প্যাকেট হয়।',
      'நிரப்பிய திருத்தக் கோரிக்கையிலிருந்து படிக்கப்பட்ட விவரங்களைச் சரிபாருங்கள். திருத்திய படிவம் பதிவுத் திருத்த வழக்குத் தொகுப்பாக மாறும்.',
    ),
    workflow: Object.freeze({ id: 'birth-death-correction', route: '/birth-death-correction' }),
    jurisdictionField: 'stateCode',
    fields: Object.freeze([
      {
        key: 'recordType', type: 'enum', required: true, options: ['birth', 'death'],
        label: t('Record type', 'रिकॉर्ड का प्रकार', 'রেকর্ডের ধরন', 'பதிவு வகை'),
        help: t('Birth record or death record.', 'जन्म रिकॉर्ड या मृत्यु रिकॉर्ड।', 'জন্ম রেকর্ড বা মৃত্যু রেকর্ড।', 'பிறப்புப் பதிவு அல்லது இறப்புப் பதிவு.'),
        optionLabels: {
          birth: t('Birth record', 'जन्म रिकॉर्ड', 'জন্ম রেকর্ড', 'பிறப்புப் பதிவு'),
          death: t('Death record', 'मृत्यु रिकॉर्ड', 'মৃত্যু রেকর্ড', 'இறப்புப் பதிவு'),
        },
      },
      FIELDS.stateCode,
      {
        key: 'registrarId', type: 'enum', required: true, options: REGISTRAR_OPTIONS,
        label: t('Registrar', 'रजिस्ट्रार', 'রেজিস্ট্রার', 'பதிவாளர்'),
        help: t('The office that holds the record.', 'वह कार्यालय जिसके पास रिकॉर्ड है।', 'যে অফিসে রেকর্ডটি আছে।', 'பதிவை வைத்திருக்கும் அலுவலகம்.'),
        optionLabels: {
          CRS_NATIONAL_URBAN: t('Municipal or urban local body', 'नगर निगम या शहरी स्थानीय निकाय', 'পৌরসভা বা শহুরে স্থানীয় সংস্থা', 'மாநகராட்சி அல்லது நகர உள்ளாட்சி'),
          UP_RURAL_PANCHAYAT: t('Uttar Pradesh gram panchayat', 'उत्तर प्रदेश ग्राम पंचायत', 'উত্তরপ্রদেশ গ্রাম পঞ্চায়েত', 'உத்தரப் பிரதேச கிராமப் பஞ்சாயத்து'),
          HOSPITAL_INSTITUTIONAL: t('Government or approved hospital', 'सरकारी या मान्यता प्राप्त अस्पताल', 'সরকারি বা অনুমোদিত হাসপাতাল', 'அரசு அல்லது அங்கீகரிக்கப்பட்ட மருத்துவமனை'),
          UNVERIFIED_LOCAL: t('Other or not sure', 'अन्य या पता नहीं', 'অন্য বা নিশ্চিত নই', 'பிற அல்லது தெரியவில்லை'),
        },
      },
      {
        key: 'correctionCategory', type: 'enum', required: true, options: CORRECTION_OPTIONS,
        label: t('What needs correcting', 'क्या सुधारना है', 'কী সংশোধন করতে হবে', 'எதைத் திருத்த வேண்டும்'),
        help: t('Decides the evidence list and whether a magistrate order may be needed.', 'इससे सबूतों की सूची तय होती है और यह भी कि मजिस्ट्रेट आदेश की ज़रूरत हो सकती है या नहीं।', 'এটি প্রমাণের তালিকা এবং ম্যাজিস্ট্রেটের আদেশ লাগতে পারে কি না তা ঠিক করে।', 'ஆதாரப் பட்டியலையும் நீதிபதி உத்தரவு தேவைப்படுமா என்பதையும் இது தீர்மானிக்கிறது.'),
        optionLabels: {
          clerical_spelling: t('Spelling or clerical error', 'वर्तनी या लिपिकीय त्रुटि', 'বানান বা করণিক ত্রুটি', 'எழுத்துப்பிழை அல்லது எழுத்தர் பிழை'),
          parent_details: t("Parent's name or details", 'माता-पिता का नाम या विवरण', 'বাবা-মায়ের নাম বা বিবরণ', 'பெற்றோர் பெயர் அல்லது விவரம்'),
          date_or_place: t('Date or place of the event', 'घटना की तिथि या स्थान', 'ঘটনার তারিখ বা স্থান', 'நிகழ்வின் தேதி அல்லது இடம்'),
          delayed_registration: t('Late registration', 'देर से पंजीकरण', 'দেরিতে নিবন্ধন', 'தாமதப் பதிவு'),
        },
      },
      {
        key: 'registrationNumber', type: 'text', required: true, maxLength: 40, retain: 'last4',
        label: t('Registration number on the record', 'रिकॉर्ड पर पंजीकरण संख्या', 'রেকর্ডে নিবন্ধন নম্বর', 'பதிவில் உள்ள பதிவு எண்'),
        help: t('Only the last four characters are kept after submission.', 'जमा करने के बाद केवल अंतिम चार अक्षर रखे जाते हैं।', 'জমা দেওয়ার পরে শুধু শেষ চারটি অক্ষর রাখা হয়।', 'சமர்ப்பித்த பின் கடைசி நான்கு எழுத்துகள் மட்டுமே வைக்கப்படும்.'),
      },
      {
        key: 'personName', type: 'text', required: true, maxLength: 100,
        label: t('Name on the record', 'रिकॉर्ड पर नाम', 'রেকর্ডে নাম', 'பதிவில் உள்ள பெயர்'),
        help: t('As it is written now, even if it is wrong.', 'जैसा अभी लिखा है, भले ही गलत हो।', 'এখন যেমন লেখা আছে, ভুল হলেও।', 'இப்போது எழுதியுள்ளபடி, தவறாக இருந்தாலும்.'),
      },
      {
        key: 'eventDate', type: 'date', required: true,
        label: t('Date of birth or death', 'जन्म या मृत्यु की तिथि', 'জন্ম বা মৃত্যুর তারিখ', 'பிறப்பு அல்லது இறப்புத் தேதி'),
        help: t('Day, month, year.', 'दिन, महीना, वर्ष।', 'দিন, মাস, বছর।', 'நாள், மாதம், ஆண்டு.'),
      },
      {
        key: 'registrationDate', type: 'date', required: false,
        label: t('Date of registration', 'पंजीकरण की तिथि', 'নিবন্ধনের তারিখ', 'பதிவு செய்த தேதி'),
        help: t('Optional. Used to work out a registration delay.', 'वैकल्पिक। पंजीकरण में देरी निकालने के लिए।', 'ঐচ্ছিক। নিবন্ধনে দেরি হিসাব করতে।', 'விருப்பத்தேர்வு. பதிவுத் தாமதத்தைக் கணக்கிட.'),
      },
      {
        key: 'eventPlace', type: 'text', required: false, maxLength: 120,
        label: t('Place of birth or death', 'जन्म या मृत्यु का स्थान', 'জন্ম বা মৃত্যুর স্থান', 'பிறப்பு அல்லது இறப்பு இடம்'),
        help: t('Hospital, village or town.', 'अस्पताल, गाँव या शहर।', 'হাসপাতাল, গ্রাম বা শহর।', 'மருத்துவமனை, கிராமம் அல்லது ஊர்.'),
      },
      {
        key: 'fatherName', type: 'text', required: false, maxLength: 100,
        label: t("Father's name", 'पिता का नाम', 'বাবার নাম', 'தந்தை பெயர்'),
        help: t('Optional.', 'वैकल्पिक।', 'ঐচ্ছিক।', 'விருப்பத்தேர்வு.'),
      },
      {
        key: 'motherName', type: 'text', required: false, maxLength: 100,
        label: t("Mother's name", 'माता का नाम', 'মায়ের নাম', 'தாய் பெயர்'),
        help: t('Optional.', 'वैकल्पिक।', 'ঐচ্ছিক।', 'விருப்பத்தேர்வு.'),
      },
      {
        key: 'requestedChange', type: 'text', required: true, maxLength: 300,
        label: t('Correction requested', 'माँगा गया सुधार', 'অনুরোধ করা সংশোধন', 'கோரப்படும் திருத்தம்'),
        help: t('What is wrong and what it should say. At least 10 characters.', 'क्या गलत है और क्या होना चाहिए। कम से कम 10 अक्षर।', 'কী ভুল এবং কী হওয়া উচিত। অন্তত ১০টি অক্ষর।', 'எது தவறு, எப்படி இருக்க வேண்டும். குறைந்தது 10 எழுத்துகள்.'),
      },
      FIELDS.mobile,
    ]),
    crossChecks: Object.freeze([{ id: 'event-before-registration', type: 'order', a: 'eventDate', b: 'registrationDate' }]),
  }),
]);

const BY_ID = new Map(GOVERNMENT_FORMS.map((f) => [f.id, f]));

export function getGovernmentForm(formId) {
  return typeof formId === 'string' ? BY_ID.get(formId) || null : null;
}

export function pickFormLanguage(code) {
  return FORM_REVIEW_LANGUAGES.includes(code) ? code : 'en';
}

/** Text in the chosen language, falling back to English. */
export function localized(text, language = 'en') {
  if (!text || typeof text !== 'object') return typeof text === 'string' ? text : '';
  return text[pickFormLanguage(language)] || text.en || '';
}

/** Label of an enum option in the chosen language, or the code itself. */
export function optionLabel(field, option, language = 'en') {
  const labels = field && field.optionLabels && field.optionLabels[option];
  return labels ? localized(labels, language) : option;
}

/** The schema in the format of formOcrCorrectionService.validateSchema, with labels in one language. */
export function toCoreSchema(form, language = 'en') {
  return {
    id: form.id,
    version: form.version,
    title: localized(form.title, language),
    fields: form.fields.map((f) => ({
      key: f.key,
      label: localized(f.label, language),
      type: f.type,
      required: f.required === true,
      ...(f.options ? { options: f.options.slice() } : {}),
      ...(f.maxLength ? { maxLength: f.maxLength } : {}),
    })),
    crossChecks: form.crossChecks.map((c) => ({ ...c })),
  };
}

/** Form metadata for the API config endpoint and the page: no samples, no functions. */
export function publicFormList() {
  return GOVERNMENT_FORMS.map((form) => ({
    id: form.id,
    version: form.version,
    title: { ...form.title },
    summary: { ...form.summary },
    workflow: { ...form.workflow },
    jurisdictionField: form.jurisdictionField,
    fields: form.fields.map((f) => ({
      key: f.key,
      type: f.type,
      required: f.required === true,
      ...(f.options ? { options: f.options.slice() } : {}),
      ...(f.maxLength ? { maxLength: f.maxLength } : {}),
      retain: f.type === 'aadhaar' || f.retain === 'last4' ? 'last4' : 'full',
      label: { ...f.label },
      help: { ...f.help },
    })),
  }));
}

/**
 * SYNTHETIC OCR results in the structured input format of the review core:
 * { engine: { name, version }, fields: [{ key, text, confidence, script? }] }.
 * They include values in each band, a format issue and a missing field, so every part of
 * the review screen can be tried. The engine name is made up.
 */
export const SAMPLE_OCR_RESULTS = Object.freeze({
  'certificate-application': Object.freeze({
    engine: { name: 'sample-structured-ocr', version: 'synthetic-1' },
    fields: [
      { key: 'certificateType', text: 'income', confidence: 0.97, script: 'Latn' },
      { key: 'stateCode', text: 'Delhi', confidence: 0.82, script: 'Latn' },
      { key: 'applicantName', text: 'Asha Demo Kumari', confidence: 0.95, script: 'Latn' },
      { key: 'guardianName', text: 'Ravi Demo Kumar', confidence: 0.64, script: 'Latn' },
      { key: 'dateOfBirth', text: '१४/०२/१९९१', confidence: 0.91, script: 'Deva' },
      { key: 'age', text: '33', confidence: 0.88, script: 'Latn' },
      { key: 'mobile', text: '98765 4321', confidence: 0.58, script: 'Latn' },
      { key: 'addressLine', text: 'House 12, Demo Lane, Sample Nagar', confidence: 0.76, script: 'Latn' },
      { key: 'pincode', text: '110001', confidence: 0.93, script: 'Latn' },
      { key: 'residenceType', text: 'rented', confidence: 0.9, script: 'Latn' },
      { key: 'annualFamilyIncome', text: '180000', confidence: 0.71, script: 'Latn' },
    ],
  }),
  'civil-record-correction': Object.freeze({
    engine: { name: 'sample-structured-ocr', version: 'synthetic-1' },
    fields: [
      { key: 'recordType', text: 'birth', confidence: 0.98, script: 'Latn' },
      { key: 'stateCode', text: 'IN-UP', confidence: 0.92, script: 'Latn' },
      { key: 'registrarId', text: 'UP_RURAL_PANCHAYAT', confidence: 0.74, script: 'Latn' },
      { key: 'correctionCategory', text: 'clerical_spelling', confidence: 0.9, script: 'Latn' },
      { key: 'registrationNumber', text: 'DEMO-REG-0042', confidence: 0.86, script: 'Latn' },
      { key: 'personName', text: 'Meera Demo Devi', confidence: 0.69, script: 'Latn' },
      { key: 'eventDate', text: '03/11/2015', confidence: 0.94, script: 'Latn' },
      { key: 'registrationDate', text: '01/11/2015', confidence: 0.61, script: 'Latn' },
      { key: 'eventPlace', text: 'Demo District Hospital', confidence: 0.88, script: 'Latn' },
      { key: 'fatherName', text: 'Sunil Demo', confidence: 0.92, script: 'Latn' },
      { key: 'motherName', text: 'Kavita Demo', confidence: 0.55, script: 'Latn' },
      { key: 'requestedChange', text: 'Name is spelt Mera, it should be Meera.', confidence: 0.8, script: 'Latn' },
    ],
  }),
});
