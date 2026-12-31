/**
 * The wording a patient is told before agreeing. A record keeps the version and language used, so
 * released wording is never edited: add a version. The Hindi needs a native speaker's review.
 */
import type { ConsentPurpose, NoticeLanguage } from './rules.ts';

export const NOTICE_VERSION = 1;

type Wording = Record<NoticeLanguage, Record<ConsentPurpose, string>>;

export const CONSENT_NOTICES: Record<number, Wording> = {
  1: {
    en: {
      care: 'This clinic will keep your name, phone number, age and medical details, and use them to treat you. You can ask to see or correct them. You can withdraw this consent at any time; records the law requires the clinic to keep will be kept.',
      messages:
        'This clinic will send messages to your phone about appointments, prescriptions, reports, bills and reminders. Others who use this phone may see them. You can ask us to stop at any time.',
      record_sharing:
        'This clinic may share your medical records with other doctors, hospitals, laboratories and insurers involved in your care. You can withdraw this consent at any time; what was already shared cannot be taken back.',
      promotions:
        'This clinic will send you news about health camps, services and offers. Your treatment does not depend on this. You can ask us to stop at any time.',
    },
    hi: {
      care: 'यह क्लिनिक आपका नाम, फ़ोन नंबर, उम्र और इलाज से जुड़ी जानकारी रखेगा और आपके इलाज के लिए इस्तेमाल करेगा। आप इसे देखने या सुधारने के लिए कह सकते हैं। आप अपनी सहमति कभी भी वापस ले सकते हैं; जो रिकॉर्ड क़ानून के अनुसार रखने ज़रूरी हैं, वे रखे जाएँगे।',
      messages:
        'यह क्लिनिक अपॉइंटमेंट, पर्चे, रिपोर्ट, बिल और याद दिलाने के संदेश आपके फ़ोन पर भेजेगा। इस फ़ोन को इस्तेमाल करने वाले दूसरे लोग भी इन्हें देख सकते हैं। आप कभी भी इन्हें बंद करने के लिए कह सकते हैं।',
      record_sharing:
        'यह क्लिनिक आपके इलाज से जुड़े दूसरे डॉक्टरों, अस्पतालों, लैब और बीमा कंपनियों के साथ आपके मेडिकल रिकॉर्ड साझा कर सकता है। आप अपनी सहमति कभी भी वापस ले सकते हैं; जो पहले साझा हो चुका है वह वापस नहीं लिया जा सकता।',
      promotions:
        'यह क्लिनिक आपको हेल्थ कैंप, सेवाओं और ऑफ़र की ख़बर भेजेगा। आपका इलाज इस पर निर्भर नहीं है। आप कभी भी इन्हें बंद करने के लिए कह सकते हैं।',
    },
  },
};
