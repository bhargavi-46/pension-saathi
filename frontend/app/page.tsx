"use client";

/**
 * Pension Saathi — voice-first companion for widows in India.
 *
 *   1 Tell your story  →  2 Share any papers (optional)  →  3 Your money & career plan
 *
 * The landing page explains the whole idea in one look: a big mic, three
 * one-tap demo stories, and a preview of what Saathi finds. The plan is a
 * two-tab hub: "My Money & Schemes" and "My Second Innings" (jobs).
 * Agent logs live in a slide-over "AI Agent Brain" drawer, out of her way.
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bars, Icon, Spinner, type IconName } from "@/components/Icon";
import { FloatChip, Marquee, MiniBar, MiniChips, MiniTicket, Reveal, Tile } from "@/components/Landing";
import PhoneDemo, { CountUp } from "@/components/PhoneDemo";
import { useRecorder } from "@/hooks/useRecorder";
import { useVoice, type VoiceLang } from "@/hooks/useVoice";
import { API_URL } from "@/lib/api";
import PERSONA_DATA from "@/lib/personas.json";
import UI_EXTRA from "@/lib/ui-extra.json";

type Lang = "hi" | "te" | "en" | "ta" | "kn" | "mr" | "bn";
type Core = "hi" | "te" | "en";
type Step = "home" | "talk" | "papers" | "plan";
type Expect = "yes_no" | "number" | "children" | "free";
type Tab = "money" | "career";

const LANGS: { code: Lang; voice: VoiceLang; label: string; more?: boolean }[] = [
  { code: "hi", voice: "hi-IN", label: "हिंदी" },
  { code: "te", voice: "te-IN", label: "తెలుగు" },
  { code: "en", voice: "en-IN", label: "English" },
  { code: "ta", voice: "ta-IN", label: "தமிழ்", more: true },
  { code: "kn", voice: "kn-IN", label: "ಕನ್ನಡ", more: true },
  { code: "mr", voice: "mr-IN", label: "मराठी", more: true },
  { code: "bn", voice: "bn-IN", label: "বাংলা", more: true },
];
type Extra = { ui?: Record<string, string>; answer?: Record<string, string>; doc?: Record<string, string> };
const EXTRA = UI_EXTRA as Record<string, Extra>;
const isCore = (l: Lang): l is Core => l === "hi" || l === "te" || l === "en";

const UI = {
  hi: {
    h1a: "हर रुपया जो आपका हक़ है।", h1b: "हर दरवाज़ा जो अब भी खुला है।",
    lede: "अपनी बात अपनी भाषा में बोलिए। साथी 69 सरकारी योजनाओं में आपकी पेंशन, बीमा और बच्चों की मदद ढूँढती है — और आपकी पढ़ाई के हिसाब से नौकरी के रास्ते भी।",
    tapSpeak: "दबाइए और अपनी भाषा में बोलिए", self: "अपने लिए", family: "किसी की मदद (परिवार)",
    familyHint: "आप परिवार की ओर से बोल रहे हैं — उनकी बात उनके शब्दों में बताइए।",
    try: "या एक नमूना कहानी आज़माइए — एक क्लिक में", brain: "AI एजेंट ब्रेन",
    s1: "अपनी बात बताइए", s2: "कागज़ दिखाइए (ज़रूरी नहीं)", s3: "आपका पैसा और करियर प्लान",
    listening: "सुन रही हूँ… बोलिए", speaking: "साथी बोल रही है", thinking: "सोच रही हूँ…", tap: "बोलने के लिए दबाइए",
    heard: "आपने कहा", send: "भेजें", again: "फिर से बोलें", sayHint: "या बोलिए “भेजो” / “मिटाओ”",
    yes: "हाँ", no: "नहीं", dunno: "पता नहीं", replay: "फिर से सुनें", type: "लिखकर बताएँ",
    yearly: "हर साल", lump: "एक बार में", paths: "करियर रास्ते", tabMoney: "मेरा पैसा और योजनाएँ", tabCareer: "मेरी दूसरी पारी",
    sure: "पक्का हक़", maybe: "जाँच के बाद मिल सकता है", forKids: "बच्चों के लिए", check: "जाँचना है",
    online: "ऑनलाइन (CSC)", office: "दफ़्तर जाना होगा", perYear: "हर साल", oneTime: "एक बार",
    mismatch: "नाम मेल नहीं खाता", affidavit: "शपथ-पत्र बनाएँ", packet: "क्लेम पैकेट (PDF)", forms: "भरे हुए फ़ॉर्म",
    code: "आपका केस कोड", codeSub: "CSC / दफ़्तर के काउंटर पर यह कोड दिखाइए", where: "कहाँ जाएँ",
    track: "मेरे आवेदन", notFiled: "अभी काउंटर पर जमा नहीं हुआ", came: "पैसा आया", notYet: "अभी नहीं",
    ack: "रसीद", expected: "उम्मीद", late: "देर हो रही है", letter: "शिकायत पत्र", refresh: "ताज़ा करें",
    papersTitle: "कागज़ दिखाइए", papersSub: "नाम की गलती पहले ही पकड़ लें — ताकि दफ़्तर आवेदन न लौटाए।",
    dl: "DigiLocker से लाएँ", dlSub: "आधार, मृत्यु प्रमाण पत्र, राशन कार्ड", dlAsk: "क्या आप अनुमति देती हैं कि साथी DigiLocker से आपके कागज़ ले?",
    allow: "हाँ, अनुमति है", notNow: "अभी नहीं", sim: "डेमो: DigiLocker अभी नकली (simulated) है",
    photo: "फ़ोटो लें", sample: "नमूना कागज़ (डेमो)", verified: "सरकारी रिकॉर्ड", photoLbl: "फ़ोटो", skip: "छोड़ें — मेरा प्लान दिखाएँ",
    seePlan: "मेरा प्लान देखें", addPapers: "कागज़ जोड़ें (ज़रूरी नहीं)", papersNudge: "कागज़ जोड़ने से नाम की गलती पहले ही पकड़ में आ जाती है।",
    eduQ: "आपने कहाँ तक पढ़ाई की?", expQ: "पहले कोई काम किया है?", prefQ: "अब कैसा काम चाहिए?", showJobs: "मेरे रास्ते दिखाएँ",
    careerIntro: "हर विधवा की कहानी अलग है। तीन बातें बताइए — साथी सरकारी नौकरी (उम्र में छूट के साथ), प्राइवेट काम और कर्ज़/ट्रेनिंग योजनाएँ ढूँढेगी।",
    govt: "सरकारी नौकरी — विधवाओं को उम्र में छूट", pvt: "प्राइवेट / घर से काम", support: "ट्रेनिंग और लोन मदद",
    resume: "बोलकर बायोडाटा बनाएँ", resumeSub: "अपने काम के बारे में बोलिए — साथी एक पेज का बायोडाटा बना देगी।",
    makeResume: "बायोडाटा बनाएँ", change: "बदलें", pay: "वेतन", tip: "सलाह", apply: "आवेदन",
    waking: "साथी का AI दिमाग जाग रहा है…", wakingSub: "मुफ़्त सर्वर पहली बार ~1 मिनट लेता है।", down: "सर्वर अभी जवाब नहीं दे रहा।", retry: "फिर कोशिश करें",
    brainEmpty: "बोलना शुरू कीजिए — यहाँ दिखेगा कि साथी क्या सोच रही है।", close: "बंद करें", print: "प्रिंट करें",
    previewT: "साथी 2 मिनट में क्या ढूँढती है", previewSub: "डेमो कहानियों से उदाहरण",
    pv1: "पेंशन और क्लेम", pv2: "कागज़ / नाम की जाँच", pv3: "दूसरी पारी — नौकरी",
    pv1v: "₹42,000/साल + ₹2,00,000", pv2v: "नाम की गलती पकड़ी, शपथ-पत्र तैयार", pv3v: "8 नौकरी और कमाई के रास्ते",
    trust: "आपके शब्द और कागज़ सिर्फ़ आपके आवेदन के लिए। कागज़ों का डेटा एन्क्रिप्टेड रहता है।",
    counter: "CSC / दफ़्तर काउंटर", about: "जानकारी", startOver: "नई शुरुआत", source: "स्रोत", dup: "यह कागज़ किसी और केस में भी है — काउंटर पर जाँच होगी",
    via: "Wispr Flow से सुन रही है", how: "कैसे काम करता है", work: ["बोलिए — Wispr Flow नाम और योजना के शब्द सही सुनता है", "साथी सिर्फ़ वही पूछती है जिससे पैसा तय होता है", "पेंशन, बीमा, बच्चों की मदद और काम — एक प्लान में", "केस कोड से CSC पर आवेदन, फिर पैसा आने तक साथ"],
    steps3: ["आपकी बात समझी", "69 योजनाएँ जाँच रही हूँ", "बच्चों और काम के रास्ते देख रही हूँ"],
    retake: "फ़ोटो साफ़ नहीं आई", personaRun: "कहानी सुनाई जा रही है…",
    forHer: "आपके लिए", nextSteps: "अब आगे क्या करें", ns1: "कागज़ तैयार करें", ns1s: "आधार, मृत्यु प्रमाण पत्र, पासबुक", ns2: "CSC / दफ़्तर जाएँ", ns2s: "केस कोड दिखाएँ — फ़ॉर्म भरे हुए हैं", ns3: "पैसा आने तक साथ", ns3s: "साथी याद दिलाएगी, देर हो तो शिकायत", howGet: "कैसे मिलेगा", showCode: "काउंटर पर यह कोड दिखाइए", ticket: "केस टिकट",
    son: "बेटा", daughter: "बेटी", yrs: "साल", addChild: "जोड़ें", perMonth: "हर महीने",
    cTitle: "शुरू करने से पहले", c1: "आपकी बात और कागज़ सिर्फ़ आपके आवेदनों के लिए", c2: "कागज़ों की जानकारी ताले (एन्क्रिप्शन) में रहती है", c3: "आपका केस सिर्फ़ आपके अपने लिंक से खुलता है", agree: "हाँ, मैं सहमत हूँ", cNo: "अभी नहीं",
    sampleTag: "नमूना (डेमो)",
    confFor: "आपका पक्का हक़", mayAlso: "जाँच के बाद यह भी मिल सकता है", nothingYet: "अभी कुछ पक्का नहीं — कुछ और सवालों के जवाब से पता चलेगा", ofUpTo: "साल में ₹{max} तक में से पक्का", moreQ: "कुछ और सवालों के जवाब दें", moreQs: "{n} योजनाओं के लिए एक-दो जवाब चाहिए", kidsPart: "इसमें बच्चों के लिए", noMore: "अब कोई और सवाल नहीं — यही आपका प्लान है",
    pickMany: "(एक से ज़्यादा चुन सकती हैं)", careerSay: "बोलकर बताइए", careerSayEg: "जैसे: “मैं पढ़ी नहीं हूँ, सिलाई आती है, घर से काम चाहिए”",
    guideBtn: "साथी एक-एक करके पूछे", guideSub: "सवाल सुनिए और बोलकर जवाब दीजिए", qNum: "सवाल", youCanSay: "आप बोल सकती हैं:", gotIt: "ठीक है:", sayAgain: "माफ़ कीजिए, समझ नहीं पाई। फिर से बोलिए, या कार्ड दबाइए।", tapCard: "कृपया अपने जवाब वाला कार्ड दबाइए।", answerNow: "जवाब दीजिए", stopAsk: "रोकें", allDone: "धन्यवाद। अब आपके रास्ते दिखा रही हूँ।",
    fAbout: "साथी क्या करती है और कैसे", fCounter: "CSC / ई-मित्र वालों के लिए: केस कोड से भरे फ़ॉर्म खोलें", fConsole: "एजेंट कंसोल", fConsoleSub: "जजों के लिए: AI हर कदम पर क्या कर रहा है", fData: "योजनाओं की जानकारी myScheme.gov.in और सरकारी विभागों के पेज से — हर योजना पर स्रोत लिंक",
    eyebrow: "पूरे भारत की विधवा बहनों के लिए · 7 भाषाएँ", ctaSub: "मुफ़्त · कोई फ़ॉर्म नहीं · कागज़ सुरक्षित", sWidows: "भारत में विधवा लोग", sSchemes: "योजनाएँ उसके लिए जाँची जाती हैं", sLangs: "भाषाओं में बोल सकती है", sCode: "केस कोड, काउंटर पर दिखाने के लिए", srcCensus: "जनगणना 2011, PIB", chip1T: "Wispr Flow ने सुना", chip1S: "नाम और योजना के शब्द सही", chip2T: "69 योजनाएँ जाँचीं", chip2S: "पक्का बनाम जाँच के बाद", chip3T: "नाम की गलती पकड़ी", chip3S: "शपथ-पत्र तैयार", gets: "को मिलता है", perYr: "हर साल", once: "एक बार", jobs: "काम के रास्ते", whyE: "आवाज़ क्यों", whyT: "पैसा मौजूद है। फ़ॉर्म दीवार हैं।", why1T: "फ़ॉर्म मानते हैं कि वह पढ़ सकती है", why1B: "पेंशन, बीमा, बच्चों की योजनाएँ — सब एक लंबे फ़ॉर्म से शुरू होती हैं, ऐसी भाषा में जो शायद वह न पढ़ पाए।", why2T: "एक अक्षर का फ़र्क, आवेदन वापस", why2B: "पासबुक पर ‘सुनीता’ और आधार पर ‘सुनीता देवी’ — इतना ही काफ़ी है आवेदन लौटने के लिए।", why3T: "कोई नहीं बताता कि उसका हक़ कितना है", why3B: "बच्चों का हिस्सा, पति का बीमा, उसके लिए काम — आमतौर पर कोई जोड़ता ही नहीं।", doT: "एक बातचीत, सब कुछ", d1T: "वह एक बार बोलती है", d1B: "अपनी भाषा में। साथी दोहराती है कि उसने क्या सुना, ताकि वह ठीक कर सके।", d2T: "सिर्फ़ वही सवाल जिनसे पैसा तय होता है", d2B: "40 खाने नहीं — दो-चार सवाल, फिर उसका प्लान।", d3T: "69 योजनाएँ, ईमानदारी से", d3B: "पक्का पैसा गिना जाता है; बाकी में साफ़ लिखा है कि क्या जाँचना है।", d4T: "दफ़्तर से पहले कागज़ों की जाँच", d4B: "नाम की गलती पकड़ी, उसकी भाषा में शपथ-पत्र तैयार।", d5T: "दूसरी पारी", d5B: "विधवाओं को उम्र में छूट वाली नौकरियाँ, घर से काम, मनरेगा, ट्रेनिंग और लोन।", d6T: "काउंटर तक साथ", d6B: "केस कोड से किसी भी CSC पर उसके भरे फ़ॉर्म खुलते हैं।", holdE: "भरोसेमंद", holdT: "हर हाल में काम करे", h1: "Wispr Flow → Sarvam → ब्राउज़र: कोई न कोई ज़रूर सुनता है", h2: "AI व्यस्त? नियम फिर भी 7 भाषाएँ समझते हैं", h3: "धुंधली फ़ोटो? दोबारा माँगती है — कभी कुछ गढ़ती नहीं", h4: "‘पता नहीं’ कहने पर कभी अटकती नहीं", h5: "कागज़ एन्क्रिप्टेड, केस सिर्फ़ उसके लिंक से खुलता है", h6: "43 स्वचालित जाँचें, सब पास", finalT: "दबाइए और बोलिए। साथी सुन रही है।", finalB: "दो मिनट, अपने शब्दों में — और उसे पता चलता है कि उसका हर रुपया कहाँ है।",
    playStory: "उसकी कहानी चलाएँ",
    heardT: "साथी ने यह समझा", heardFix: "गलत है? बोलकर ठीक कीजिए, या उस पर टैप करके बदलिए", fixSave: "ठीक करें", fixCancel: "रहने दें", hearMine: "मेरी बात सुनें",
    guideTap: "दबाइए — पूरा तरीका, कदम-दर-कदम", listenAll: "पूरा तरीका सुनिए", stopAll: "रोकें", have: "आपके पास है", need: "लाना है",
    fast: "जल्दी मिलने वाला काम", kidsTotal: "बच्चों के लिए हर साल",
    packetWhat: "पैकेट = आपके भरे हुए फ़ॉर्म, कागज़ों की सूची, कहाँ जाना है और शपथ-पत्र — सब एक जगह। प्रिंट करके या फ़ोन में दिखाकर काउंटर पर ले जाइए।",
    trackHow: "साथी अभी सरकारी दफ़्तरों से सीधे जुड़ी नहीं है। काउंटर वाले आवेदन जमा करके रसीद नंबर यहाँ जोड़ते हैं। तय दिनों बाद साथी आपसे पूछती है कि पैसा आया या नहीं; देर हो तो शिकायत पत्र बना देती है। बैंक में पैसा pfms.nic.in पर 'Know Your Payments' में भी देख सकती हैं।",
  },
  te: {
    h1a: "మీకు రావాల్సిన ప్రతి రూపాయి.", h1b: "ఇంకా తెరిచి ఉన్న ప్రతి దారి.",
    lede: "మీ భాషలో మీ కథ చెప్పండి. సాథీ 69 ప్రభుత్వ పథకాలలో మీ పెన్షన్, బీమా, పిల్లల సహాయం వెతుకుతుంది — మీ చదువుకు తగ్గ ఉద్యోగ మార్గాలు కూడా.",
    tapSpeak: "నొక్కి మీ భాషలో మాట్లాడండి", self: "నా కోసం", family: "ఎవరికైనా సహాయం (కుటుంబం)",
    familyHint: "మీరు కుటుంబం తరఫున మాట్లాడుతున్నారు — ఆమె కథను ఆమె మాటల్లో చెప్పండి.",
    try: "లేదా ఒక నమూనా కథ ప్రయత్నించండి — ఒక్క క్లిక్‌లో", brain: "AI ఏజెంట్ బ్రెయిన్",
    s1: "మీ కథ చెప్పండి", s2: "కాగితాలు (ఐచ్ఛికం)", s3: "మీ డబ్బు & కెరీర్ ప్లాన్",
    listening: "వింటున్నాను… చెప్పండి", speaking: "సాథీ మాట్లాడుతోంది", thinking: "ఆలోచిస్తున్నాను…", tap: "మాట్లాడటానికి నొక్కండి",
    heard: "మీరు చెప్పింది", send: "పంపండి", again: "మళ్ళీ చెప్పండి", sayHint: "లేదా “పంపు” / “రద్దు” అనండి",
    yes: "అవును", no: "లేదు", dunno: "తెలియదు", replay: "మళ్ళీ వినండి", type: "రాసి చెప్పండి",
    yearly: "ప్రతి సంవత్సరం", lump: "ఒకేసారి", paths: "కెరీర్ మార్గాలు", tabMoney: "నా డబ్బు & పథకాలు", tabCareer: "నా రెండో ఇన్నింగ్స్",
    sure: "ఖచ్చితమైన హక్కు", maybe: "తనిఖీ తర్వాత రావచ్చు", forKids: "పిల్లల కోసం", check: "తనిఖీ చేయాలి",
    online: "ఆన్‌లైన్ (CSC)", office: "ఆఫీసుకు వెళ్ళాలి", perYear: "ప్రతి సంవత్సరం", oneTime: "ఒకసారి",
    mismatch: "పేరు సరిపోలలేదు", affidavit: "అఫిడవిట్ తయారు చేయి", packet: "క్లెయిమ్ ప్యాకెట్ (PDF)", forms: "నింపిన ఫారాలు",
    code: "మీ కేస్ కోడ్", codeSub: "CSC / ఆఫీసు కౌంటర్‌లో ఈ కోడ్ చూపించండి", where: "ఎక్కడికి వెళ్ళాలి",
    track: "నా దరఖాస్తులు", notFiled: "ఇంకా కౌంటర్‌లో సమర్పించలేదు", came: "డబ్బు వచ్చింది", notYet: "ఇంకా లేదు",
    ack: "రసీదు", expected: "అంచనా", late: "ఆలస్యం", letter: "ఫిర్యాదు లేఖ", refresh: "రిఫ్రెష్",
    papersTitle: "కాగితాలు చూపించండి", papersSub: "పేరు తప్పులు ముందే పట్టుకోండి — ఆఫీసు దరఖాస్తు తిరస్కరించకుండా.",
    dl: "DigiLocker నుండి తీసుకురండి", dlSub: "ఆధార్, మరణ ధృవీకరణ, రేషన్ కార్డు", dlAsk: "సాథీ DigiLocker నుండి మీ కాగితాలు తీసుకోవడానికి అనుమతిస్తారా?",
    allow: "అవును, అనుమతిస్తాను", notNow: "ఇప్పుడు కాదు", sim: "డెమో: DigiLocker ప్రస్తుతం అనుకరణ (simulated)",
    photo: "ఫోటో తీయండి", sample: "నమూనా కాగితాలు (డెమో)", verified: "ప్రభుత్వ రికార్డు", photoLbl: "ఫోటో", skip: "దాటవేయి — నా ప్లాన్ చూపించు",
    seePlan: "నా ప్లాన్ చూడండి", addPapers: "కాగితాలు జోడించండి (ఐచ్ఛికం)", papersNudge: "కాగితాలు జోడిస్తే పేరు తప్పులు ముందే తెలుస్తాయి.",
    eduQ: "మీరు ఎంత వరకు చదివారు?", expQ: "ఇంతకు ముందు ఏదైనా పని చేశారా?", prefQ: "ఇప్పుడు ఎలాంటి పని కావాలి?", showJobs: "నా మార్గాలు చూపించు",
    careerIntro: "ప్రతి వితంతువు కథ వేరు. మూడు విషయాలు చెప్పండి — సాథీ ప్రభుత్వ ఉద్యోగాలు (వయో సడలింపుతో), ప్రైవేట్ పని, రుణం/శిక్షణ పథకాలు వెతుకుతుంది.",
    govt: "ప్రభుత్వ ఉద్యోగాలు — వితంతువులకు వయో సడలింపు", pvt: "ప్రైవేట్ / ఇంటి నుండి పని", support: "శిక్షణ & రుణ సహాయం",
    resume: "మాట్లాడి రెజ్యూమ్ తయారు చేయండి", resumeSub: "మీ పని గురించి చెప్పండి — సాథీ ఒక పేజీ రెజ్యూమ్ తయారు చేస్తుంది.",
    makeResume: "రెజ్యూమ్ తయారు చేయి", change: "మార్చు", pay: "జీతం", tip: "సలహా", apply: "దరఖాస్తు",
    waking: "సాథీ AI మేల్కొంటోంది…", wakingSub: "ఉచిత సర్వర్ మొదటిసారి ~1 నిమిషం తీసుకుంటుంది.", down: "సర్వర్ ఇప్పుడు స్పందించడం లేదు.", retry: "మళ్ళీ ప్రయత్నించండి",
    brainEmpty: "మాట్లాడటం మొదలుపెట్టండి — సాథీ ఏమి ఆలోచిస్తుందో ఇక్కడ కనిపిస్తుంది.", close: "మూసివేయి", print: "ప్రింట్",
    previewT: "2 నిమిషాల్లో సాథీ ఏమి కనుగొంటుంది", previewSub: "డెమో కథల నుండి ఉదాహరణలు",
    pv1: "పెన్షన్లు & క్లెయిమ్‌లు", pv2: "కాగితాలు / పేరు తనిఖీ", pv3: "రెండో ఇన్నింగ్స్ — ఉద్యోగాలు",
    pv1v: "₹42,000/సం + ₹2,00,000", pv2v: "పేరు తప్పు పట్టుకుంది, అఫిడవిట్ సిద్ధం", pv3v: "8 ఉద్యోగ & సంపాదన మార్గాలు",
    trust: "మీ మాటలు, కాగితాలు మీ దరఖాస్తుల కోసం మాత్రమే. కాగితాల డేటా ఎన్‌క్రిప్ట్ చేయబడుతుంది.",
    counter: "CSC / ఆఫీసు కౌంటర్", about: "గురించి", startOver: "కొత్తగా మొదలు", source: "మూలం", dup: "ఈ కాగితం వేరే కేసులో కూడా ఉంది — కౌంటర్‌లో తనిఖీ",
    via: "Wispr Flow తో వింటోంది", how: "ఇది ఎలా పనిచేస్తుంది", work: ["మాట్లాడండి — Wispr Flow పేర్లు, పథకాల పదాలు సరిగ్గా వింటుంది", "డబ్బు నిర్ణయించే ప్రశ్నలు మాత్రమే అడుగుతుంది", "పెన్షన్, బీమా, పిల్లల సహాయం, పని — ఒకే ప్లాన్‌లో", "కేస్ కోడ్‌తో CSC లో దరఖాస్తు, డబ్బు వచ్చేవరకు తోడు"],
    steps3: ["మీ మాట అర్థమైంది", "69 పథకాలు చూస్తున్నాను", "పిల్లలు, పని మార్గాలు చూస్తున్నాను"],
    retake: "ఫోటో స్పష్టంగా లేదు", personaRun: "కథ వినిపిస్తోంది…",
    forHer: "మీ కోసం", nextSteps: "ఇప్పుడు ఏమి చేయాలి", ns1: "కాగితాలు సిద్ధం చేయండి", ns1s: "ఆధార్, మరణ ధృవీకరణ, పాస్‌బుక్", ns2: "CSC / ఆఫీసుకు వెళ్ళండి", ns2s: "కేస్ కోడ్ చూపించండి — ఫారాలు నింపి ఉన్నాయి", ns3: "డబ్బు వచ్చే వరకు తోడు", ns3s: "సాథీ గుర్తు చేస్తుంది, ఆలస్యమైతే ఫిర్యాదు", howGet: "ఎలా పొందాలి", showCode: "కౌంటర్‌లో ఈ కోడ్ చూపించండి", ticket: "కేస్ టికెట్",
    son: "అబ్బాయి", daughter: "అమ్మాయి", yrs: "ఏళ్ళు", addChild: "చేర్చండి", perMonth: "నెలకు",
    cTitle: "మొదలుపెట్టే ముందు", c1: "మీ మాటలు, కాగితాలు మీ దరఖాస్తుల కోసం మాత్రమే", c2: "కాగితాల వివరాలు ఎన్‌క్రిప్ట్ చేసి ఉంచుతాం", c3: "మీ కేసు మీ స్వంత లింక్‌తో మాత్రమే తెరుచుకుంటుంది", agree: "అవును, నేను ఒప్పుకుంటున్నాను", cNo: "ఇప్పుడు కాదు",
    sampleTag: "నమూనా (డెమో)",
    confFor: "మీకు ఖచ్చితంగా వచ్చేది", mayAlso: "తనిఖీ తర్వాత ఇది కూడా రావచ్చు", nothingYet: "ఇంకా ఏదీ ఖచ్చితం కాలేదు — మరికొన్ని ప్రశ్నలకు జవాబిస్తే తెలుస్తుంది", ofUpTo: "సంవత్సరానికి ₹{max} వరకు లో ఖచ్చితం", moreQ: "మరికొన్ని ప్రశ్నలకు జవాబివ్వండి", moreQs: "{n} పథకాలకు ఒకటి రెండు జవాబులు కావాలి", kidsPart: "ఇందులో పిల్లలకు", noMore: "ఇంకా ప్రశ్నలు లేవు — ఇదే మీ ప్లాన్",
    pickMany: "(ఒకటి కంటే ఎక్కువ ఎంచుకోవచ్చు)", careerSay: "మాట్లాడి చెప్పండి", careerSayEg: "ఉదా: “నేను చదువుకోలేదు, కుట్టు వచ్చు, ఇంటి నుండి పని కావాలి”",
    guideBtn: "సాథీ ఒక్కొక్కటిగా అడుగుతుంది", guideSub: "ప్రశ్న విని, మాట్లాడి సమాధానం చెప్పండి", qNum: "ప్రశ్న", youCanSay: "మీరు ఇలా చెప్పవచ్చు:", gotIt: "సరే:", sayAgain: "క్షమించండి, అర్థం కాలేదు. మళ్ళీ చెప్పండి, లేదా కార్డు నొక్కండి.", tapCard: "దయచేసి మీ సమాధానం ఉన్న కార్డు నొక్కండి.", answerNow: "సమాధానం చెప్పండి", stopAsk: "ఆపండి", allDone: "ధన్యవాదాలు. ఇప్పుడు మీ మార్గాలు చూపిస్తున్నాను.",
    fAbout: "సాథీ ఏమి చేస్తుంది, ఎలా", fCounter: "CSC / మీసేవ వారి కోసం: కేస్ కోడ్‌తో నింపిన ఫారాలు తెరవండి", fConsole: "ఏజెంట్ కన్సోల్", fConsoleSub: "జడ్జీల కోసం: AI ప్రతి అడుగులో ఏమి చేస్తోంది", fData: "పథకాల సమాచారం myScheme.gov.in మరియు ప్రభుత్వ శాఖల పేజీల నుండి — ప్రతి పథకానికి మూల లింక్",
    eyebrow: "భారతదేశంలోని వితంతు అక్కాచెల్లెళ్ల కోసం · 7 భాషలు", ctaSub: "ఉచితం · ఫారాలు లేవు · కాగితాలు భద్రం", sWidows: "భారతదేశంలో వితంతువులు", sSchemes: "పథకాలు ఆమె కోసం చూస్తారు", sLangs: "భాషల్లో మాట్లాడవచ్చు", sCode: "కేస్ కోడ్, కౌంటర్‌లో చూపించడానికి", srcCensus: "జనగణన 2011, PIB", chip1T: "Wispr Flow విన్నది", chip1S: "పేర్లు, పథకాల పదాలు సరిగ్గా", chip2T: "69 పథకాలు చూసింది", chip2S: "ఖచ్చితం vs తనిఖీ తర్వాత", chip3T: "పేరు తేడా పట్టుకుంది", chip3S: "అఫిడవిట్ సిద్ధం", gets: "కి వస్తుంది", perYr: "ప్రతి సంవత్సరం", once: "ఒకసారి", jobs: "పని మార్గాలు", whyE: "మాట ఎందుకు", whyT: "డబ్బు ఉంది. ఫారాలే గోడ.", why1T: "ఆమె చదవగలదని ఫారాలు అనుకుంటాయి", why1B: "పెన్షన్, బీమా, పిల్లల పథకాలు — అన్నీ పొడవైన ఫారంతో మొదలవుతాయి, ఆమె చదవలేని భాషలో.", why2T: "ఒక అక్షరం తేడా, దరఖాస్తు వెనక్కి", why2B: "పాస్‌బుక్‌లో ‘సునీత’, ఆధార్‌లో ‘సునీత దేవి’ — దరఖాస్తు తిరిగి రావడానికి అంతే చాలు.", why3T: "ఆమెకు ఎంత రావాలో ఎవరూ చెప్పరు", why3B: "పిల్లల వాటా, భర్త కట్టిన బీమా, ఆమె చేయగల పని — సాధారణంగా ఎవరూ లెక్కించరు.", doT: "ఒకే మాటలో అన్నీ", d1T: "ఆమె ఒకసారి మాట్లాడుతుంది", d1B: "తన భాషలో. సాథీ విన్నది తిరిగి చెబుతుంది, ఆమె సరిదిద్దవచ్చు.", d2T: "డబ్బు నిర్ణయించే ప్రశ్నలు మాత్రమే", d2B: "40 గడులు కాదు — రెండు నాలుగు ప్రశ్నలు, తర్వాత ఆమె ప్లాన్.", d3T: "69 పథకాలు, నిజాయితీగా", d3B: "ఖచ్చితమైన డబ్బు మాత్రమే లెక్కిస్తారు; మిగతా వాటికి ఏమి చూడాలో స్పష్టంగా.", d4T: "ఆఫీసు కంటే ముందే కాగితాల తనిఖీ", d4B: "పేరు తేడాలు పట్టుకుంటుంది, ఆమె భాషలో అఫిడవిట్.", d5T: "రెండో ఇన్నింగ్స్", d5B: "వితంతువులకు వయో సడలింపు ఉద్యోగాలు, ఇంటి నుండి పని, ఉపాధి హామీ, శిక్షణ, రుణాలు.", d6T: "కౌంటర్ వరకు తోడు", d6B: "కేస్ కోడ్‌తో ఏ CSC లోనైనా ఆమె నింపిన ఫారాలు తెరుచుకుంటాయి.", holdE: "నమ్మకమైనది", holdT: "ఏ పరిస్థితిలోనైనా పని చేస్తుంది", h1: "Wispr Flow → Sarvam → బ్రౌజర్: ఎవరో ఒకరు తప్పక వింటారు", h2: "AI బిజీనా? నియమాలు 7 భాషలూ అర్థం చేసుకుంటాయి", h3: "ఫోటో స్పష్టంగా లేదా? మళ్ళీ అడుగుతుంది — ఏదీ కల్పించదు", h4: "‘తెలియదు’ అంటే ఎప్పుడూ ఆగిపోదు", h5: "కాగితాలు ఎన్‌క్రిప్ట్, కేసు ఆమె లింక్‌తో మాత్రమే", h6: "43 ఆటోమేటిక్ తనిఖీలు, అన్నీ పాస్", finalT: "నొక్కి మాట్లాడండి. సాథీ వింటోంది.", finalB: "రెండు నిమిషాలు, తన మాటల్లో — ఆమెకు రావాల్సిన ప్రతి రూపాయి తెలుస్తుంది.",
    playStory: "ఆమె కథ వినండి",
    heardT: "సాథీ అర్థం చేసుకున్నది", heardFix: "తప్పుంటే చెప్పి సరిచేయండి, లేదా దానిపై నొక్కి మార్చండి", fixSave: "సరిచేయి", fixCancel: "వద్దు", hearMine: "నా మాట వినండి",
    guideTap: "నొక్కండి — పూర్తి విధానం, అడుగడుగునా", listenAll: "పూర్తి విధానం వినండి", stopAll: "ఆపండి", have: "మీ దగ్గర ఉంది", need: "తీసుకురావాలి",
    fast: "త్వరగా దొరికే పని", kidsTotal: "పిల్లలకు ప్రతి సంవత్సరం",
    packetWhat: "ప్యాకెట్ = నింపిన ఫారాలు, కాగితాల జాబితా, ఎక్కడికి వెళ్ళాలి, అఫిడవిట్ — అన్నీ ఒకే చోట. ప్రింట్ చేసి లేదా ఫోన్‌లో చూపించి కౌంటర్‌కు తీసుకెళ్ళండి.",
    trackHow: "సాథీ ఇంకా ప్రభుత్వ ఆఫీసులతో నేరుగా అనుసంధానం కాలేదు. కౌంటర్ వారు దరఖాస్తు సమర్పించి రసీదు నంబర్ ఇక్కడ చేరుస్తారు. నిర్ణీత రోజుల తర్వాత డబ్బు వచ్చిందా అని సాథీ అడుగుతుంది; ఆలస్యమైతే ఫిర్యాదు లేఖ తయారు చేస్తుంది. బ్యాంకు చెల్లింపులు pfms.nic.in లో 'Know Your Payments' లో కూడా చూడవచ్చు.",
  },
  en: {
    h1a: "Every rupee you're owed.", h1b: "Every door still open.",
    lede: "Speak in your own language. Saathi checks 69 government schemes for your pension, insurance and children's support — and finds job paths that fit your education.",
    tapSpeak: "Tap & speak in your language", self: "For myself", family: "Helping someone (family)",
    familyHint: "You are speaking for a family member — tell her story in her words.",
    try: "Or try a demo story — one click", brain: "AI Agent Brain",
    s1: "Tell your story", s2: "Share any papers (optional)", s3: "Your money & career plan",
    listening: "Listening… please speak", speaking: "Saathi is speaking", thinking: "Thinking…", tap: "Tap to speak",
    heard: "You said", send: "Send", again: "Say again", sayHint: "or say “send” / “cancel”",
    yes: "Yes", no: "No", dunno: "Don't know", replay: "Hear again", type: "Type instead",
    yearly: "every year", lump: "lump sum", paths: "career pathways", tabMoney: "My Money & Schemes", tabCareer: "My Second Innings",
    sure: "Confirmed for you", maybe: "Possible after a check", forKids: "For your children", check: "To check",
    online: "Online ready (CSC)", office: "Visit office", perYear: "every year", oneTime: "one-time",
    mismatch: "Name mismatch", affidavit: "Generate affidavit", packet: "Claim packet (PDF)", forms: "Filled forms",
    code: "Your case code", codeSub: "Show this code at the CSC / office counter", where: "Where to go",
    track: "My applications", notFiled: "Not yet filed at a counter", came: "Money came", notYet: "Not yet",
    ack: "Receipt", expected: "Expected", late: "Running late", letter: "Complaint letter", refresh: "Refresh",
    papersTitle: "Share your papers", papersSub: "Catch name mistakes now — before an office sends the claim back.",
    dl: "Fetch from DigiLocker", dlSub: "Aadhaar, death certificate, ration card", dlAsk: "Do you allow Saathi to fetch your papers from DigiLocker?",
    allow: "Yes, I allow", notNow: "Not now", sim: "Demo: DigiLocker is simulated for now",
    photo: "Take a photo", sample: "Sample papers (demo)", verified: "Govt record", photoLbl: "Photo", skip: "Skip — show my plan",
    seePlan: "See my plan", addPapers: "Add papers (optional)", papersNudge: "Adding papers lets Saathi catch name mistakes early.",
    eduQ: "How far did you study?", expQ: "Have you worked before?", prefQ: "What kind of work do you want now?", showJobs: "Show my pathways",
    careerIntro: "Not every widow's story is the same. Tell Saathi three things — it finds government jobs (with widow age relaxation), private work and loan/skill schemes.",
    govt: "Government jobs — widow age relaxation", pvt: "Private & work-from-home", support: "Skill & loan support",
    resume: "Speak-to-Resume", resumeSub: "Talk about your work — Saathi turns it into a one-page resume.",
    makeResume: "Build my resume", change: "Change", pay: "Pay", tip: "Bridge tip", apply: "Apply",
    waking: "Waking Saathi's AI brain…", wakingSub: "The free server takes about a minute the first time.", down: "The server is not answering right now.", retry: "Try again",
    brainEmpty: "Start speaking — you'll see what Saathi is thinking here.", close: "Close", print: "Print",
    previewT: "What Saathi finds in 2 minutes", previewSub: "Examples from the demo stories",
    pv1: "Pensions & claims owed", pv2: "Papers / name check", pv3: "Second Innings — jobs",
    pv1v: "₹42,000/yr + ₹2,00,000", pv2v: "Name mismatch caught, affidavit drafted", pv3v: "8 job & earning pathways",
    trust: "Your words and papers are used only for your applications. Document data is encrypted.",
    counter: "CSC / office counter", about: "About", startOver: "Start over", source: "Source", dup: "This paper is also in another case — the counter will check it",
    via: "Listening with Wispr Flow", how: "How it works", work: ["Speak — Wispr Flow gets names and scheme words right", "Saathi asks only what decides the money", "Pension, insurance, children's support and work — one plan", "Case code at the CSC, then by her side until the money arrives"],
    steps3: ["Understood you", "Checking 69 schemes", "Looking at children and work"],
    retake: "Photo not clear", personaRun: "Playing the story…",
    forHer: "For you", nextSteps: "What to do next", ns1: "Get papers ready", ns1s: "Aadhaar, death certificate, passbook", ns2: "Go to the CSC / office", ns2s: "Show the case code — forms are filled", ns3: "With you till the money comes", ns3s: "Saathi reminds you, complains if late", howGet: "How to get it", showCode: "Show this code at the counter", ticket: "Case ticket",
    son: "Son", daughter: "Daughter", yrs: "yrs", addChild: "Add", perMonth: "a month",
    cTitle: "Before we start", c1: "Your words and papers are used only for your applications", c2: "Details read from your papers are encrypted", c3: "Your case opens only with your own private link", agree: "Yes, I agree", cNo: "Not now",
    sampleTag: "Sample (demo)",
    confFor: "Confirmed for you", mayAlso: "After a check, you may also get", nothingYet: "Nothing confirmed yet — a few more answers will tell", ofUpTo: "confirmed, of up to ₹{max} a year", moreQ: "Answer a few more questions", moreQs: "{n} schemes need one or two more answers", kidsPart: "of which for your children", noMore: "No more questions — this is your plan",
    pickMany: "(you can choose more than one)", careerSay: "Tell me by voice", careerSayEg: "e.g. “I never went to school, I know sewing, I want work from home”",
    guideBtn: "Saathi asks me, one by one", guideSub: "Listen to each question and answer by voice", qNum: "Question", youCanSay: "You can say:", gotIt: "Got it:", sayAgain: "Sorry, I didn't catch that. Please say it again, or tap a card.", tapCard: "Please tap the card with your answer.", answerNow: "Answer", stopAsk: "Stop", allDone: "Thank you. Now showing your pathways.",
    fAbout: "What Saathi does and how", fCounter: "For CSC / e-Mitra operators: open her filled forms with the case code", fConsole: "Agent console", fConsoleSub: "For judges: what the AI does at every step", fData: "Scheme rules from myScheme.gov.in and government department pages — every scheme links to its source",
    eyebrow: "For widows across India · 7 languages", ctaSub: "Free · no forms · your papers stay locked", sWidows: "widowed people in India", sSchemes: "schemes checked for her", sLangs: "languages she can speak", sCode: "case code to show at the counter", srcCensus: "Census 2011, via PIB", chip1T: "Heard by Wispr Flow", chip1S: "names and scheme words right", chip2T: "69 schemes checked", chip2S: "confirmed vs possible", chip3T: "Name mismatch caught", chip3S: "affidavit drafted", gets: "gets", perYr: "a year", once: "once", jobs: "job paths", whyE: "Why voice", whyT: "The money exists. The forms are the wall.", why1T: "Forms assume she can read", why1B: "Pension, insurance and child schemes all start with a long form in a language she may not read.", why2T: "One spelling difference sends it back", why2B: "‘Sunita’ on the passbook and ‘Sunita Devi’ on Aadhaar is enough for a claim to bounce.", why3T: "No one tells her what she’s owed", why3B: "Her children’s share, the insurance her husband paid for, work she could do — usually nobody adds it up.", doT: "One conversation does all of this", d1T: "She speaks once", d1B: "In her own language. Saathi says back what it heard, so she can correct it.", d2T: "Only the questions that decide money", d2B: "Not 40 fields — two to four questions, then her plan.", d3T: "69 schemes, honestly sorted", d3B: "Confirmed money is counted; the rest says exactly what to check.", d4T: "Papers checked before the office does", d4B: "Name mismatches caught, the affidavit drafted in her language.", d5T: "A second innings", d5B: "Jobs with widow age relaxation, work from home, MGNREGA, training and loans.", d6T: "Handed to the counter", d6B: "A case code opens her filled forms at any CSC.", holdE: "Live reliability", holdT: "Built to hold up — off-script", h1: "Wispr Flow → Sarvam → browser: someone always listens", h2: "AI busy? Built-in rules still understand 7 languages", h3: "Blurry photo? It asks again — never invents", h4: "‘I don’t know’ never traps her", h5: "Papers encrypted, case opens only with her link", h6: "43 automated checks, all passing", finalT: "Tap and speak. Saathi is listening.", finalB: "Two minutes, in her own words — and she knows every rupee she is owed.",
    playStory: "Play her story",
    heardT: "What Saathi understood", heardFix: "Wrong? Say it again, or tap it to change it", fixSave: "Fix it", fixCancel: "Cancel", hearMine: "Hear my words",
    guideTap: "Tap for the full step-by-step way", listenAll: "Hear the full guide", stopAll: "Stop", have: "You have it", need: "Bring this",
    fast: "Work you can get quickly", kidsTotal: "for your children every year",
    packetWhat: "The packet is your filled forms, the list of papers, where to go and the affidavit, all in one place. Print it or show it on the phone at the counter.",
    trackHow: "Saathi is not yet connected directly to government offices. The counter files your application and adds the receipt number here. After the usual number of days Saathi asks whether the money came, and writes a complaint letter if it is late. You can also check bank payments on pfms.nic.in under 'Know Your Payments'.",
  },
} as const;
type T = { [K in keyof (typeof UI)["en"]]: (typeof UI)["en"][K] extends readonly string[] ? readonly string[] : string };

type Persona = {
  icon: IconName; tag: Record<string, string>; name: Record<string, string>; story: Record<string, string>;
  answers: Record<string, string>; career?: Record<string, string | number>;
};
// The three demo widows, in all 7 languages, with the answers each would give
// to Saathi's follow-up questions (shared with the backend tests).
const PERSONAS = Object.entries(PERSONA_DATA as unknown as Record<string, Persona>).map(([id, p]) => ({ id, ...p }));

const DOCS: { id: string; icon: IconName; hi: string; te: string; en: string }[] = [
  { id: "aadhaar", icon: "id", hi: "आधार", te: "ఆధార్", en: "Aadhaar" },
  { id: "death_certificate", icon: "scroll", hi: "मृत्यु प्रमाण पत्र", te: "మరణ ధృవీకరణ", en: "Death certificate" },
  { id: "bank_passbook", icon: "bank", hi: "पासबुक", te: "పాస్‌బుక్", en: "Bank passbook" },
  { id: "ration_card", icon: "card", hi: "राशन कार्ड", te: "రేషన్ కార్డు", en: "Ration card" },
];
const EDU_ICON: Record<string, IconName> = {
  none: "user", below_10: "file", "10th": "file", "12th": "scroll", diploma_iti: "tools",
  graduate: "grad", post_graduate: "grad", bed_nursing: "shield",
};
const EXP_ICON: Record<string, IconName> = {
  none: "home", teaching: "users", accounting: "rupee", healthcare: "shield",
  office_admin: "building", it_bpo: "laptop", tailoring_business: "tools",
  factory_labour: "briefcase",
};
const PREF_ICON: Record<string, IconName> = { wfh: "home", local_govt: "building", part_time: "clock", self_employed: "sparkle" };

const SEND_WORDS = /(भेजो|भेज दो|भेजिए|भेजें|bhejo|bhej do|\bsend\b|పంపు|పంపండి|పంపించు)/i;
const RESET_WORDS = /(मिटाओ|मिटा दो|मिटाइए|फिर से बोल|mitao|mita do|\bcancel\b|\breset\b|\bdelete\b|రద్దు|తొలగించు)/i;
const ANSWER = {
  hi: { yes: "हाँ", no: "नहीं", dunno: "पता नहीं" },
  te: { yes: "అవును", no: "లేదు", dunno: "తెలియదు" },
  en: { yes: "yes", no: "no", dunno: "don't know" },
};
const CATEGORY: Record<string, { icon: IconName; rail: string; chip: string }> = {
  pension: { icon: "wallet", rail: "bg-plum", chip: "bg-soft-pink text-plum" },
  insurance: { icon: "shield", rail: "bg-emerald", chip: "bg-leaf-soft text-emerald" },
  family_benefit: { icon: "users", rail: "bg-marigold", chip: "bg-amber-soft text-amber-800" },
  children: { icon: "child", rail: "bg-marigold", chip: "bg-amber-soft text-amber-800" },
  health: { icon: "heart", rail: "bg-[#b8334a]", chip: "bg-red-50 text-[#b8334a]" },
  worker_death_benefit: { icon: "tools", rail: "bg-plum", chip: "bg-soft-pink text-plum" },
  livelihood: { icon: "briefcase", rail: "bg-emerald", chip: "bg-leaf-soft text-emerald" },
};
const catOf = (c: { category?: string; beneficiary?: string }) =>
  CATEGORY[c.beneficiary === "child" ? "children" : c.category || ""] || { icon: "file" as IconName, rail: "bg-plum", chip: "bg-soft-pink text-plum" };
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;

interface ResultClaim {
  scheme_id: string; name: string; display_name?: string; status: "confirmed" | "possible";
  value: number; one_time: boolean; children: number; beneficiary: string; to_check: string[];
  source_url?: string; benefit?: string; online?: boolean; where?: string; category?: string;
}
interface CareerItem {
  id: string; kind: string; title: string; title_en: string; what: string; notes?: string[]; how?: string;
  link?: string; pay?: string; bridge?: string; warn?: string; wfh?: boolean; age_status?: string;
}
interface Career {
  profile: { education_level?: string; past_experience?: string; work_preference?: string[];
    education_label?: string; experience_label?: string; preference_label?: string };
  complete: boolean; fast?: CareerItem[]; govt: CareerItem[]; private: CareerItem[]; support: CareerItem[]; count: number; note: string;
}
interface Options { education_level: { id: string; label: string }[]; past_experience: { id: string; label: string }[];
  work_preference: { id: string; label: string }[] }
interface Turn {
  widow_id: string; key?: string; case_code?: string; reply: string; stage: "consent" | "story" | "results";
  expect?: Expect; action: "open_packet" | "open_papers" | null; claims?: ResultClaim[];
  confirmed_yearly?: number; confirmed_one_time?: number; career?: Career;
  heard?: { key: string; label: string; value: string }[];
  fixed?: string[];
  asking?: string | null;
  lang?: string;
}
interface Guide {
  scheme_id: string; name: string; status: string; value: number; period: string; benefit: string; online: boolean;
  source_url?: string; speech_parts: string[];
  steps: { kind: string; title: string; items?: string[]; docs?: { doc: string; have: boolean }[]; link?: string }[];
}
interface DocRow { doc_type: string; source: string; verified: number }
interface Issue { doc_a: string; name_a: string; doc_b: string; name_b: string; kind: string }
interface TrackClaim {
  id: number; scheme_id?: string; name: string; status: string; status_label: string; value: number; ack_number?: string;
  office?: string; expected_by?: string; overdue: boolean; grievance?: string | null;
  events: { status: string; source: string; note?: string; at: string }[];
}
interface BrainEvent { id: number; agent_name: string; action: string; created_at: string }

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** Screen text for any language: hand-written for hi/te/en, pre-translated
 *  (and checked) for the others, English for anything missing. */
function uiFor(lang: Lang): T {
  if (isCore(lang)) return UI[lang] as unknown as T;
  const ex = EXTRA[lang]?.ui || {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(UI.en)) {
    if (Array.isArray(v)) out[k] = v.map((x, i) => ex[`${k}#${i}`] || x);
    else out[k] = ex[k] || v;
  }
  return out as T;
}
const answerFor = (lang: Lang) => (isCore(lang) ? ANSWER[lang] : { ...ANSWER.en, ...(EXTRA[lang]?.answer || {}) }) as { yes: string; no: string; dunno: string };
const docLabel = (d: (typeof DOCS)[number], lang: Lang) => (isCore(lang) ? d[lang] : EXTRA[lang]?.doc?.[d.id] || d.en);

/** The plan's first screen. Confirmed money and "possible after a check"
 *  money are never mixed: confirmed is the big number; the bar shows how much
 *  of the yearly money is already confirmed. */
function PlanHero({ t, sums, claims, careerCount, caseCode, codeButton, onCareer, onMore }: {
  t: T; sums: { yearly: number; once: number }; claims: ResultClaim[]; careerCount: number; caseCode: string;
  codeButton: React.ReactNode; onCareer: () => void; onMore: () => void;
}) {
  const poss = claims.filter((c) => c.status === "possible");
  const possYearly = poss.filter((c) => !c.one_time).reduce((a, c) => a + c.value, 0);
  const possOnce = poss.filter((c) => c.one_time).reduce((a, c) => a + c.value, 0);
  const kidsPoss = poss.filter((c) => c.beneficiary === "child" && !c.one_time).reduce((a, c) => a + c.value, 0);
  const upTo = sums.yearly + possYearly;
  const pct = upTo ? Math.max(sums.yearly ? 4 : 0, (sums.yearly / upTo) * 100) : 0;
  const nothing = !sums.yearly && !sums.once;
  return (
    <div className="grid w-full gap-3 lg:grid-cols-[1.6fr_1fr]">
      <div className="paper-grain overflow-hidden rounded-[28px] bg-plum p-6 text-white sm:p-7">
        <div className="text-xs font-semibold uppercase tracking-wider text-white/60">{t.confFor}</div>
        {nothing ? (
          <p className="mt-2 font-serif text-2xl font-semibold leading-snug text-white">{t.nothingYet}</p>
        ) : (
          <div className="mt-1 grid gap-1">
            {sums.yearly > 0 && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-serif text-5xl font-semibold leading-none text-saffron sm:text-6xl"><CountUp to={sums.yearly} run /></span>
                <span className="text-lg text-white/80">{t.perYear}</span>
              </div>
            )}
            {sums.once > 0 && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className={`font-serif font-semibold leading-none text-[#9fe3c9] ${sums.yearly ? "text-3xl" : "text-5xl sm:text-6xl"}`}>
                  {sums.yearly ? "+ " : ""}<CountUp to={sums.once} run /></span>
                <span className="text-lg text-white/80">{t.oneTime}</span>
              </div>
            )}
          </div>
        )}
        {upTo > 0 && (
          <div className="mt-5">
            <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
              <span className="h-full bg-saffron transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1.5 text-sm text-white/75">{inr(sums.yearly)} {t.ofUpTo.replace("{max}", Math.round(upTo).toLocaleString("en-IN"))}</div>
          </div>
        )}
        {(possYearly > 0 || possOnce > 0) && (
          <div className="mt-4 rounded-2xl bg-white/[0.07] p-3.5 ring-1 ring-white/10">
            <div className="text-xs font-semibold uppercase tracking-wider text-white/60">{t.mayAlso}</div>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
              {possYearly > 0 && <span><b className="font-serif text-xl">{inr(possYearly)}</b> <span className="text-sm text-white/70">{t.perYear}</span></span>}
              {possOnce > 0 && <span><b className="font-serif text-xl">{inr(possOnce)}</b> <span className="text-sm text-white/70">{t.oneTime}</span></span>}
            </div>
            {kidsPoss > 0 && <div className="mt-1 flex items-center gap-1.5 text-sm text-white/70"><Icon name="child" className="h-4 w-4 text-saffron" />{t.kidsPart}: {inr(kidsPoss)} {t.perYear}</div>}
            <button onClick={onMore} className="mt-3 inline-flex items-center gap-2 rounded-full bg-saffron px-4 py-2 font-semibold text-plum">
              <Icon name="help" className="h-4 w-4" />{t.moreQ}
            </button>
          </div>
        )}
      </div>
      <div className="grid gap-3">
        {caseCode && (
          <div className="relative overflow-hidden rounded-[24px] bg-ivory p-5 ring-2 ring-dashed ring-plum/25">
            <span className="absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-[#fbf7f0] ring-2 ring-plum/10" aria-hidden="true" />
            <span className="absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-[#fbf7f0] ring-2 ring-plum/10" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">{t.ticket}</div>
                <div className="mt-1 font-mono text-3xl font-bold tracking-[0.28em] text-plum">{caseCode}</div>
                <div className="mt-1 text-sm text-muted">{t.showCode}</div>
              </div>
              <div className="rounded-full bg-plum">{codeButton}</div>
            </div>
          </div>
        )}
        <button onClick={onCareer} className="flex items-center gap-4 rounded-[24px] bg-teal p-5 text-left text-white">
          <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl bg-white/15"><Icon name="briefcase" className="h-6 w-6" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-serif text-3xl font-semibold leading-none">{careerCount}</span>
            <span className="block text-sm text-white/85">{t.paths} · {t.tabCareer}</span>
          </span>
          <Icon name="right" className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

/** Quick answers that fit the question: money ranges for income, age ranges
 *  for ages, small counts for children, and a son/daughter + age picker. Each
 *  range sends a value that sits safely inside it, so scheme limits (e.g. income
 *  up to ₹5,000 a month, husband under 60) come out right. */
function AnswerChips({ asking, expect, t, onSend, onDunno }: {
  asking: string | null; expect: Expect; t: T; onSend: (s: string) => void; onDunno: () => void;
}) {
  const [kids, setKids] = useState<{ girl: boolean; age: number }[]>([]);
  const [girl, setGirl] = useState<boolean | null>(null);
  const chip = "min-h-14 rounded-2xl bg-white px-4 py-2 text-lg font-semibold text-plum ring-1 ring-line hover:ring-2 hover:ring-marigold";
  let options: [string, string][] | null = null;
  if (asking === "annual_income") {
    options = [["₹0", "0"], ["< ₹1,000", "500"], ["₹1,000–3,000", "2000"], ["₹3,000–5,000", "4000"],
      ["₹5,000–10,000", "7500"], ["> ₹10,000", "12000"]];
  } else if (asking === "husband_age") {
    options = [["< 40", "35"], ["40–59", "50"], ["60+", "65"]];
  } else if (asking === "age") {
    options = [["18–29", "25"], ["30–39", "35"], ["40–49", "45"], ["50–59", "55"], ["60+", "65"]];
  } else if (asking === "children_count") {
    options = ["0", "1", "2", "3", "4", "5"].map((n) => [n, n]);
  }
  if (expect === "children" && !options) {
    return (
      <div className="fade-up grid w-full gap-3 rounded-2xl bg-white p-4 ring-1 ring-line">
        <div className="flex flex-wrap gap-2">
          {kids.map((k, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 rounded-xl bg-leaf-soft px-3 py-1.5 font-semibold text-ink">
              <Icon name="child" className="h-4 w-4 text-emerald" />{k.girl ? t.daughter : t.son} · {k.age} {t.yrs}
              <button aria-label="remove" onClick={() => setKids(kids.filter((_, j) => j !== i))} className="ml-1 text-muted"><Icon name="x" className="h-3.5 w-3.5" /></button>
            </span>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((g) => (
            <button key={String(g)} onClick={() => setGirl(g)} aria-pressed={girl === g}
              className={`min-h-14 rounded-2xl text-lg font-semibold ring-2 ${girl === g ? "bg-plum text-white ring-plum" : "bg-white text-plum ring-line"}`}>
              {g ? t.daughter : t.son}</button>
          ))}
        </div>
        {girl !== null && (
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
            {Array.from({ length: 18 }, (_, i) => i).map((age) => (
              <button key={age} onClick={() => { setKids([...kids, { girl, age }]); setGirl(null); }}
                className="h-11 rounded-xl bg-ivory font-semibold text-plum ring-1 ring-line hover:ring-marigold">{age}</button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <button disabled={!kids.length}
            onClick={() => onSend(kids.map((k) => `${k.girl ? "daughter" : "son"} ${k.age} years`).join(", "))}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald py-3.5 text-lg font-semibold text-white disabled:opacity-40">
            <Icon name="send" className="h-5 w-5" />{t.send}</button>
          <button onClick={onDunno} className="rounded-2xl bg-white px-4 text-lg text-muted ring-1 ring-line">{t.dunno}</button>
        </div>
      </div>
    );
  }
  options = options || ["1", "2", "3", "4", "5"].map((n) => [n, n]);
  return (
    <div className="flex w-full flex-wrap justify-center gap-2">
      {options.map(([label, value]) => (
        <button key={label} onClick={() => onSend(value)} className={chip}>
          {label}{asking === "annual_income" && <span className="ml-1 text-sm font-normal text-muted">{t.perMonth}</span>}
        </button>
      ))}
      <button onClick={onDunno} className="min-h-14 rounded-2xl bg-white px-4 text-lg text-muted ring-1 ring-line">{t.dunno}</button>
    </div>
  );
}

/** While Saathi works: three steps that tick off, so waiting feels like progress. */
function ThinkingSteps({ steps }: { steps: readonly string[] }) {
  const [n, setN] = useState(1);
  useEffect(() => {
    const id = setInterval(() => setN((x) => Math.min(steps.length, x + 1)), 900);
    return () => clearInterval(id);
  }, [steps]);
  return (
    <div className="fade-up grid w-full max-w-sm gap-1.5 rounded-2xl bg-white p-3 ring-1 ring-line">
      {steps.map((s, i) => (
        <div key={s} className={`flex items-center gap-2 text-[15px] transition-opacity ${i < n ? "opacity-100" : "opacity-30"}`}>
          <span className={`flex h-5 w-5 items-center justify-center rounded-full ${i < n - 1 ? "bg-emerald" : i === n - 1 ? "bg-marigold" : "bg-line"} text-white`}>
            {i < n - 1 ? <Icon name="check" className="h-3 w-3" strokeWidth={3} /> : i === n - 1 ? <Spinner className="h-3 w-3" /> : null}
          </span>
          {s}
        </div>
      ))}
    </div>
  );
}

export default function SaathiApp() {
  const voice = useVoice("hi-IN");
  const [lang, setLangState] = useState<Lang>("hi");
  const [mode, setMode] = useState<"self" | "family">("self");
  const [server, setServer] = useState<"checking" | "waking" | "up" | "down">("checking");
  const [widowId, setWidowId] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [caseCode, setCaseCode] = useState("");
  const [step, setStep] = useState<Step>("home");
  const [tab, setTab] = useState<Tab>("money");
  const [reply, setReply] = useState("");
  const [expect, setExpect] = useState<Expect>("free");
  const [asking, setAsking] = useState<string | null>(null);
  const [stage, setStage] = useState<Turn["stage"]>("story");
  const [pending, setPending] = useState("");
  const [thinking, setThinking] = useState(false);
  const [personaBusy, setPersonaBusy] = useState<string | null>(null);
  const [claims, setClaims] = useState<ResultClaim[]>([]);
  const [sums, setSums] = useState({ yearly: 0, once: 0 });
  const [resultsReady, setResultsReady] = useState(false);
  const [career, setCareer] = useState<Career | null>(null);
  const [opts, setOpts] = useState<Options | null>(null);
  const [pick, setPick] = useState<{ education_level?: string; past_experience?: string; work_preference?: string[] }>({});
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const [careerVoice, setCareerVoice] = useState(false);
  // Guided career interview: Saathi asks each question aloud and waits for her.
  const [careerStep, setCareerStep] = useState<number | null>(null);
  const careerStepRef = useRef<number | null>(null);
  careerStepRef.current = careerStep;
  const guidedNext = useRef<(() => void) | null>(null);
  const guidedTries = useRef(0);
  const careerVoiceRef = useRef(false);
  careerVoiceRef.current = careerVoice;
  const [editCareer, setEditCareer] = useState(false);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [dups, setDups] = useState<{ doc_type: string }[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [declaration, setDeclaration] = useState<string | null>(null);
  const [declEn, setDeclEn] = useState<string | null>(null);
  const [showDecl, setShowDecl] = useState(false);
  const [askDigi, setAskDigi] = useState(false);
  const [offices, setOffices] = useState<{ office: string; schemes: string[] }[]>([]);
  const [tracking, setTracking] = useState<TrackClaim[]>([]);
  const [letter, setLetter] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [brainOpen, setBrainOpen] = useState(false);
  const [events, setEvents] = useState<BrainEvent[]>([]);
  const [resumeMode, setResumeMode] = useState(false);
  // Who listens: Wispr Flow (best, with conversation context), Sarvam, or the browser.
  const [listenVia, setListenVia] = useState<"wispr" | "sarvam" | "browser">("browser");
  const [transcribing, setTranscribing] = useState(false);
  const rec = useRecorder();
  const [heard, setHeard] = useState<{ key: string; label: string; value: string }[]>([]);
  const [fixed, setFixed] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [guideLoading, setGuideLoading] = useState<string | null>(null);
  const guides = useRef<Record<string, Guide>>({});
  const eventsRef = useRef<BrainEvent[]>([]);
  eventsRef.current = events;

  const t: T = useMemo(() => uiFor(lang), [lang]);
  const langRef = useRef(lang);
  langRef.current = lang;
  const wasListening = useRef(false);
  const emptyTries = useRef(0);
  const sendingRef = useRef(false);
  const pendingRef = useRef("");
  const expectRef = useRef<Expect>("free");
  const resumeRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingDoc = useRef("aadhaar");
  pendingRef.current = pending;
  expectRef.current = expect;
  resumeRef.current = resumeMode;

  // ── cold start: wake the free server, tell her warmly while it wakes
  const ping = useCallback(async () => {
    setServer("checking");
    const slow = setTimeout(() => setServer((s) => (s === "checking" ? "waking" : s)), 1200);
    const started = Date.now();
    while (Date.now() - started < 90_000) {
      try {
        const r = await fetch(`${API_URL}/health`, { cache: "no-store" });
        if (r.ok) {
          clearTimeout(slow);
          setServer("up");
          return true;
        }
      } catch { /* still waking */ }
      await new Promise((res) => setTimeout(res, 3000));
    }
    clearTimeout(slow);
    setServer("down");
    return false;
  }, []);

  useEffect(() => {
    ping().then((ok) => {
      if (!ok) return;
      fetch(`${API_URL}/voice/capabilities`).then((r) => (r.ok ? r.json() : null)).then((c) => {
        if (c) voice.setPreferServer(!!c.server_tts);
        // Record-and-send only for Wispr Flow; otherwise the browser listens live
        // (no lost first answer if a paid provider has run out of credits).
        if (c?.listen_provider === "wispr") setListenVia("wispr");
      }).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!voice.speaking && !voice.loading) setSpeakingId(null);
  }, [voice.speaking, voice.loading]);

  const api = useCallback(async <R,>(path: string, body?: unknown): Promise<R> => {
    const r = await fetch(`${API_URL}${path}`, body === undefined ? { cache: "no-store" } : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!r.ok) {
      let msg = (await r.text()).slice(0, 300);
      try { msg = JSON.parse(msg).detail || msg; } catch { /* plain text */ }
      throw new Error(msg);
    }
    return r.json();
  }, []);

  /** Switching language: same page, no talking — every word on screen is
   *  refreshed in the new language (see the effect on `lang` below). */
  const setLang = (l: Lang) => {
    if (l === langRef.current) return;
    voice.stopSpeaking();
    setSpeakingId(null);
    setLangState(l);
    voice.setLang(LANGS.find((x) => x.code === l)!.voice);
    guides.current = {};
    setGuide(null);
  };

  const say = useCallback((text: string, speak = true) => {
    if (voice.listening) {
      voice.setTranscript("");
      voice.stopListening();
    }
    rec.cancel();
    emptyTries.current = 0;
    setReply(text);
    if (!speak) return;
    setSpeakingId("reply");
    voice.speakNow(text); // a new reply always cuts off anything still playing
  }, [voice]);

  useEffect(() => {
    voice.onDoneSpeakingRef.current = () => {
      const next = guidedNext.current;
      if (next) {
        guidedNext.current = null;
        setTimeout(next, 300);
        return;
      }
      if (voice.supported && !sendingRef.current && emptyTries.current < 2 && step === "talk" && !personaBusy) {
        setTimeout(() => startListenRef.current(), 350);
      }
    };
  }, [voice, step, personaBusy]);

  const applyTurn = useCallback((r: Turn, speak = true, navigate = true) => {
    setWidowId(r.widow_id);
    if (r.key) setKey(r.key);
    if (r.case_code) setCaseCode(r.case_code);
    setExpect(r.expect || "free");
    setAsking(r.asking || null);
    setStage(r.stage);
    // She spoke another language: the whole screen follows her.
    if (navigate && r.lang && r.lang !== langRef.current && LANGS.some((l) => l.code === r.lang)) {
      setLangState(r.lang as Lang);
      voice.setLang(LANGS.find((l) => l.code === r.lang)!.voice);
    }
    if (r.heard) { setHeard(r.heard); setFixed(r.fixed || []); setEditing(null); }
    if (r.claims) {
      setClaims(r.claims);
      setSums({ yearly: r.confirmed_yearly || 0, once: r.confirmed_one_time || 0 });
      setResultsReady(true);
      if (r.career) setCareer(r.career);
      if (navigate) {
        setStep("plan");
        setTab("money");
      }
    }
    say(r.reply, speak);
    if (!navigate) return;
    if (r.action === "open_packet") { setStep("plan"); setTab("money"); }
    if (r.action === "open_papers") setStep("papers");
  }, [say]);

  // Language changed with a case open: fetch Saathi's last words and the plan
  // in the new language — silently, on the same page. A slower answer from an
  // earlier switch is ignored.
  const langSeq = useRef(0);
  useEffect(() => {
    if (!widowId || step === "home" || personaBusy) return;
    const seq = ++langSeq.current;
    api<Turn>("/voice/lang", { widow_id: widowId, k: key, lang })
      .then((r) => { if (seq === langSeq.current && r.lang === langRef.current) applyTurn(r, false, false); })
      .catch(() => {});
    setHeard([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, personaBusy]);

  const begin = async (l: Lang): Promise<Turn | null> => {
    voice.unlockAudio();
    setError(null);
    if (server !== "up" && !(await ping())) return null;
    try {
      const r = await api<Turn>("/voice/start", { lang: l });
      setWidowId(r.widow_id);
      setKey(r.key || "");
      setCaseCode(r.case_code || "");
      setClaims([]); setResultsReady(false); setCareer(null); setDocs([]); setIssues([]); setDeclaration(null);
      setEvents([]); setTracking([]); setOffices([]); setPick({}); setHeard([]); guides.current = {};
      return r;
    } catch {
      setError(t.down);
      return null;
    }
  };

  const startTalking = async () => {
    const r = await begin(lang);
    if (!r) return;
    setStep("talk");
    applyTurn(r);
  };

  const send = useCallback(async (text: string) => {
    if (!widowId || !text.trim()) return;
    sendingRef.current = true;
    setPending("");
    setThinking(true);
    setError(null);
    try {
      applyTurn(await api<Turn>("/voice/turn", { widow_id: widowId, text, lang, k: key }));
    } catch {
      setError(t.down);
    } finally {
      setThinking(false);
      sendingRef.current = false;
    }
  }, [widowId, lang, key, api, applyTurn, t.down]);

  /** She tapped a chip on "What Saathi understood" and typed the right value. */
  const correct = useCallback(async (field: string, value: string) => {
    if (!widowId || !value.trim()) return;
    setThinking(true);
    setError(null);
    try {
      applyTurn(await api<Turn>("/voice/correct", { widow_id: widowId, k: key, lang, field, value: value.trim() }));
    } catch {
      setError(t.down);
    } finally {
      setThinking(false);
    }
  }, [widowId, lang, key, api, applyTurn, t.down]);

  /** "Answer a few more questions": Saathi asks what still decides money
   *  (a daughter under 10, income…) and then updates the plan. */
  const moreQuestions = async () => {
    if (!widowId) return;
    voice.unlockAudio();
    setThinking(true);
    try {
      const r = await api<Turn & { no_more?: boolean }>("/voice/more", { widow_id: widowId, k: key, lang });
      if (r.stage === "story") {
        setStep("talk");
        applyTurn(r);
      } else {
        applyTurn(r, false, false);
        say(t.noMore);
      }
    } catch {
      setError(t.down);
    } finally {
      setThinking(false);
    }
  };

  /** One-click demo, in whatever language is selected: consent, her story,
   *  her honest answers to Saathi's questions, then the plan. */
  const runPersona = async (p: (typeof PERSONAS)[number]) => {
    const L = lang;
    setPersonaBusy(p.id);
    const first = await begin(L);
    if (!first) return setPersonaBusy(null);
    setStep("talk");
    const story = p.story[L] || p.story.en;
    setReply(story);
    try {
      const k = first.key || "";
      const A = answerFor(L);
      const body = (text: string) => ({ widow_id: first.widow_id, text, lang: L, k });
      await api<Turn>("/voice/turn", body(A.yes));
      let r = await api<Turn>("/voice/turn", body(story));
      for (let i = 0; i < 12 && !r.claims; i++) {
        const a = p.answers[r.asking || ""] ?? "dunno";
        r = await api<Turn>("/voice/turn", body(a === "yes" ? A.yes : a === "no" ? A.no : a === "dunno" ? A.dunno : a));
      }
      if (p.career) {
        try {
          r.career = await api<Career>("/career/profile", { widow_id: first.widow_id, k, lang: L, ...p.career });
        } catch { /* the jobs tab will ask */ }
      }
      applyTurn(r);
    } catch {
      setError(t.down);
    } finally {
      setPersonaBusy(null);
    }
  };

  // What she said (from Wispr Flow, Sarvam or the browser): answers to
  // Saathi's questions go straight away; her story waits on screen for Send.
  const handleSaid = (raw: string) => {
    const said = raw.trim();
    if (careerStepRef.current !== null) return void guidedAnswer(said || "");
    if (!said) {
      emptyTries.current += 1;
      return;
    }
    if (resumeRef.current) {
      setResumeMode(false);
      return void buildResume(said);
    }
    if (careerVoiceRef.current) {
      setCareerVoice(false);
      return void api<Career>("/career/profile", { widow_id: widowId, k: key, lang, text: said }).then((c) => {
        setCareer(c);
        setPick({ education_level: c.profile.education_level, past_experience: c.profile.past_experience,
          work_preference: c.profile.work_preference || [] });
        setEditCareer(false);
      }).catch(() => {});
    }
    emptyTries.current = 0;
    const cur = pendingRef.current;
    if (cur && SEND_WORDS.test(said)) send(cur);
    else if (RESET_WORDS.test(said)) setPending("");
    else if (!cur && expectRef.current !== "free") send(said);
    else {
      setPending(cur ? `${cur} ${said}` : said);
      setTimeout(() => startListenRef.current(), 400); // listen for "भेजो" or more
    }
  };

  /** Her recorded answer → Wispr Flow (with what Saathi asked) → text. */
  const transcribe = async (wav: Blob | null) => {
    if (!wav) return handleSaid("");
    setTranscribing(true);
    try {
      const form = new FormData();
      form.append("lang", lang);
      if (widowId) { form.append("widow_id", widowId); form.append("k", key); }
      form.append("file", wav, "answer.wav");
      const r = await fetch(`${API_URL}/voice/listen`, { method: "POST", body: form });
      const out = r.ok ? await r.json() : { text: "", provider: null };
      if (!out.text && !out.provider) {
        // Server listening isn't available right now: use the browser's own.
        setListenVia("browser");
        setError(t.again);
        return;
      }
      handleSaid(out.text);
    } catch {
      setListenVia("browser");
    } finally {
      setTranscribing(false);
    }
  };

  const startListen = () => {
    if (listenVia !== "browser" && rec.supported) {
      voice.setTranscript("");
      return void rec.start(transcribe);
    }
    if (voice.supported) {
      voice.setTranscript("");
      voice.startListening();
    }
  };
  const stopListen = () => {
    if (rec.recording) rec.stop();
    if (voice.listening) voice.stopListening();
  };
  const startListenRef = useRef(startListen);
  startListenRef.current = startListen;

  // Browser recognition finished: hand over what it heard.
  useEffect(() => {
    if (wasListening.current && !voice.listening) handleSaid(voice.transcript);
    wasListening.current = voice.listening;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.listening, voice.transcript, send, voice]);

  const onMic = () => {
    voice.unlockAudio();
    emptyTries.current = 0;
    if (voice.listening || rec.recording) return stopListen();
    voice.stopSpeaking();
    if (voice.supported || (listenVia !== "browser" && rec.supported)) return startListen();
    setTyping(true);
  };

  const answer = (k: "yes" | "no" | "dunno") => {
    voice.unlockAudio();
    voice.stopSpeaking();
    send(answerFor(lang)[k]);
  };

  const schemeLine = (c: ResultClaim) => {
    const name = c.display_name || c.name;
    return c.value ? `${name}: ${inr(c.value)}, ${c.one_time ? t.oneTime : t.perYear}.` : `${name}.`;
  };

  /** Tap-to-hear: one voice at a time. */
  const hear = (id: string, text: string) => {
    voice.unlockAudio();
    if (voice.listening || rec.recording) stopListen();
    if (speakingId === id) {
      voice.stopSpeaking();
      return setSpeakingId(null);
    }
    emptyTries.current = 2;
    setSpeakingId(id);
    voice.speakNow(text);
  };

  // ── one scheme, step by step (tap a card, or its speaker)
  const openGuide = async (c: ResultClaim, play = false) => {
    voice.unlockAudio();
    let g = guides.current[c.scheme_id];
    if (!g) {
      setGuideLoading(c.scheme_id);
      try {
        g = await api<Guide>(`/scheme/${c.scheme_id}/guide?widow_id=${widowId}&lang=${lang}&k=${encodeURIComponent(key)}`);
        guides.current[c.scheme_id] = g;
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setGuideLoading(null);
      }
    }
    setGuide(g);
    if (play) playGuide(g);
  };
  const playGuide = (g: Guide) => {
    if (voice.listening || rec.recording) stopListen();
    emptyTries.current = 2;
    if (speakingId === "guide") {
      voice.stopSpeaking();
      return setSpeakingId(null);
    }
    setSpeakingId("guide");
    voice.speakNow(g.speech_parts[0]);
    g.speech_parts.slice(1).forEach((p) => voice.speak(p, true)); // fetched in parallel, played in order
  };

  // ── papers
  const papersReply = (r: { reply: string; declaration: string | null; documents: DocRow[]; duplicates: { doc_type: string }[]; issues: Issue[] }, speak = true) => {
    setDocs(r.documents);
    setDups(r.duplicates);
    setIssues(r.issues || []);
    setDeclaration(r.declaration); setDeclEn((r as { declaration_en?: string | null }).declaration_en ?? null);
    say(r.reply, speak);
  };
  const papersCall = async (path: string) => {
    setThinking(true);
    setError(null);
    try {
      papersReply(await api(path, { widow_id: widowId, lang, k: key }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setThinking(false);
    }
  };
  const uploadDoc = async (file: File) => {
    if (!widowId) return;
    const form = new FormData();
    form.append("widow_id", widowId);
    form.append("doc_type", pendingDoc.current);
    form.append("k", key);
    form.append("file", file);
    setThinking(true);
    setError(null);
    try {
      const r = await fetch(`${API_URL}/agent/document/upload`, { method: "POST", body: form });
      if (!r.ok) {
        const detail = await r.json().then((j) => j.detail).catch(() => null);
        throw new Error(detail || t.retake);
      }
      papersReply(await api("/voice/papers/check", { widow_id: widowId, lang, k: key }));
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      say(msg);
    } finally {
      setThinking(false);
    }
  };

  // ── plan: offices, tracking, career
  const loadPlan = useCallback(async () => {
    if (!widowId) return;
    const k = encodeURIComponent(key);
    api<{ offices: { office: string; schemes: string[] }[] }>(`/widow/${widowId}/packet?lang=${lang}&k=${k}`)
      .then((p) => setOffices(p.offices)).catch(() => {});
    api<{ claims: TrackClaim[] }>(`/case/${widowId}/track?lang=${lang}&k=${k}`)
      .then((r) => setTracking(r.claims)).catch(() => {});
    api<{ issues: Issue[]; declaration: string | null; documents: DocRow[]; duplicates: { doc_type: string }[]; reply: string }>(
      "/voice/papers/check", { widow_id: widowId, lang, k: key })
      .then((r) => { setIssues(r.issues || []); setDeclaration(r.declaration); setDeclEn((r as { declaration_en?: string | null }).declaration_en ?? null); setDocs(r.documents); setDups(r.duplicates); })
      .catch(() => {});
  }, [widowId, key, lang, api]);

  useEffect(() => {
    if (step === "plan" || step === "papers") loadPlan();
  }, [lang, loadPlan]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (step === "plan") loadPlan();
    if (step === "papers" && widowId) {
      api<{ issues: Issue[]; declaration: string | null; documents: DocRow[]; duplicates: { doc_type: string }[] }>(
        "/voice/papers/check", { widow_id: widowId, lang, k: key })
        .then((r) => { setDocs(r.documents); setDups(r.duplicates); setIssues(r.issues || []); setDeclaration(r.declaration); setDeclEn((r as { declaration_en?: string | null }).declaration_en ?? null); })
        .catch(() => {});
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  useEffect(() => {
    if (tab !== "career" || !widowId) return;
    api<Options>(`/career/options?lang=${lang}`).then(setOpts).catch(() => {}); // labels in the current language
    api<Career>(`/career/${widowId}?lang=${lang}&k=${encodeURIComponent(key)}`).then((c) => {
      setCareer(c);
      setPick({ education_level: c.profile.education_level, past_experience: c.profile.past_experience,
        work_preference: c.profile.work_preference || [] });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, widowId, lang]);

  const GUIDED: ("education_level" | "past_experience" | "work_preference")[] = ["education_level", "past_experience", "work_preference"];
  const guidedQ = (i: number) => [t.eduQ, t.expQ, t.prefQ][i];
  const guidedSpeak = (text: string, then: (() => void) | null) => {
    guidedNext.current = then;
    emptyTries.current = 2; // the normal talk loop must not start listening
    voice.speakNow(text);
  };
  const askGuided = (i: number) => {
    const field = GUIDED[i];
    const labels = (opts?.[field] || []).map((o) => o.label).join(", ");
    guidedTries.current = 0;
    setCareerStep(i);
    guidedSpeak(`${guidedQ(i)} ${t.youCanSay} ${labels}.`, () => startListenRef.current());
  };
  const startGuided = () => {
    setCareerVoice(false);
    voice.stopSpeaking();
    askGuided(0);
  };
  const stopGuided = () => {
    guidedNext.current = null;
    setCareerStep(null);
    stopListen();
    voice.stopSpeaking();
  };
  const guidedAnswer = async (said: string) => {
    const i = careerStepRef.current;
    if (i === null) return;
    const field = GUIDED[i];
    let value: string | string[] | null = null;
    if (said) {
      try {
        value = (await api<{ value: string | string[] | null }>("/career/understand", { field, text: said, lang })).value;
      } catch { value = null; }
    }
    if (!value || (Array.isArray(value) && !value.length)) {
      guidedTries.current += 1;
      if (guidedTries.current < 2) return guidedSpeak(t.sayAgain, () => startListenRef.current());
      return guidedSpeak(t.tapCard, null); // stays on this question; a tap moves on
    }
    const ids = Array.isArray(value) ? value : [value];
    const label = ids.map((id) => (opts?.[field] || []).find((o) => o.id === id)?.label || id).join(", ");
    const nextPick = { ...pickRef.current, [field]: field === "work_preference" ? ids : ids[0] };
    pickRef.current = nextPick;
    setPick(nextPick);
    if (i < GUIDED.length - 1) return guidedSpeak(`${t.gotIt} ${label}.`, () => askGuided(i + 1));
    setCareerStep(null);
    guidedSpeak(`${t.gotIt} ${label}. ${t.allDone}`, null);
    void saveCareer(nextPick);
  };
  // A tap during the interview answers the current question and moves on.
  const guidedTapped = (field: string) => {
    const i = careerStepRef.current;
    if (i === null || GUIDED[i] !== field) return;
    stopListen();
    if (field === "work_preference") return; // she may tap several, then press the button
    setTimeout(() => (i < GUIDED.length - 1 ? askGuided(i + 1) : setCareerStep(null)), 900);
  };

  const saveCareer = async (override?: typeof pick) => {
    setThinking(true);
    try {
      const c = await api<Career>("/career/profile", { widow_id: widowId, k: key, lang, ...(override || pick) });
      setCareer(c);
      setEditCareer(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setThinking(false);
    }
  };

  const buildResume = async (text = "") => {
    if (!widowId) return;
    setThinking(true);
    try {
      await api("/career/resume", { widow_id: widowId, k: key, lang: "en", text });
      window.open(`/resume/${widowId}?k=${encodeURIComponent(key)}`, "_blank");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setThinking(false);
    }
  };

  const checkin = async (claimId: number, received: boolean) => {
    const r = await api<{ claims: TrackClaim[] }>(`/case/${widowId}/checkin`, { k: key, claim_id: claimId, received });
    setTracking(r.claims);
  };

  // ── AI Agent Brain: what the agents did (polled; SSE gets buffered by proxies)
  useEffect(() => {
    if (!brainOpen || !widowId || !key) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const after = eventsRef.current.length ? eventsRef.current[eventsRef.current.length - 1].id : 0;
        const r = await api<{ events: BrainEvent[] }>(`/agent/actions/${widowId}?k=${encodeURIComponent(key)}&after=${after}`);
        if (r.events.length) setEvents((prev) => [...prev, ...r.events.filter((e) => !prev.some((p) => p.id === e.id))]);
      } catch { /* try again next tick */ }
      if (!stop) setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; };
  }, [brainOpen, widowId, key, api]);

  // ───────────────────────────────────────────────────────── pieces
  const isListening = voice.listening || rec.recording;
  const state = thinking || personaBusy || transcribing ? "thinking" : isListening ? "listening" : voice.speaking || voice.loading ? "speaking" : "idle";
  const confirmed = claims.filter((c) => c.status === "confirmed" && c.beneficiary !== "child");
  const possible = claims.filter((c) => c.status === "possible" && c.beneficiary !== "child");
  const kidSchemes = claims.filter((c) => c.beneficiary === "child");
  const careerCount = career?.count ?? 0;

  const hearButton = ({ id, text, label, dark = false }: { id: string; text: string; label: string; dark?: boolean }) => {
    const active = speakingId === id;
    return (
      <button onClick={() => hear(id, text)} aria-label={label} title={label}
        className={`flex h-12 w-12 flex-none items-center justify-center rounded-full ${
          active ? "bg-marigold text-white" : dark ? "bg-white/15 text-white" : "bg-soft-pink text-plum"}`}>
        {active && voice.loading ? <Spinner className="h-5 w-5" /> : active ? <Icon name="stop" className="h-4 w-4" /> : <Icon name="volume" className="h-5 w-5" />}
      </button>
    );
  };

  const Orb = ({ big = false, onClick }: { big?: boolean; onClick: () => void }) => {
    const size = big ? "h-40 w-40" : "h-32 w-32";
    const color = state === "listening" ? "bg-[#b8334a]" : state === "speaking" ? "bg-marigold" : state === "thinking" ? "bg-aubergine-light" : "bg-plum";
    return (
      <div className={`relative flex items-center justify-center ${big ? "h-44 w-44" : "h-36 w-36"}`}>
        {state === "listening" && !rec.recording && (<><span className="mic-ring bg-[#b8334a]" /><span className="mic-ring bg-[#b8334a]" style={{ animationDelay: "0.8s" }} /></>)}
        {rec.recording && (
          <span className="absolute inset-0 rounded-full bg-[#b8334a]/25 transition-transform duration-75"
            style={{ transform: `scale(${1 + rec.level * 0.55})` }} />
        )}
        <button onClick={onClick} aria-label={t.tapSpeak}
          className={`relative flex ${size} items-center justify-center rounded-full text-white ring-4 ring-white ${color} ${state === "idle" ? "orb-glow" : ""}`}>
          {state === "thinking" ? <Spinner className="h-12 w-12" /> : state === "speaking" ? <Bars className="h-12 w-12" />
            : <Icon name="mic" className={big ? "h-16 w-16" : "h-14 w-14"} strokeWidth={1.8} />}
        </button>
      </div>
    );
  };

  const LangSwitch = (
    <div role="radiogroup" aria-label="Language" className="flex items-center rounded-full bg-white p-1 ring-1 ring-line">
      {LANGS.filter((l) => !l.more).map((l) => (
        <button key={l.code} role="radio" aria-checked={lang === l.code} onClick={() => setLang(l.code)}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold sm:px-4 ${lang === l.code ? "bg-plum text-white" : "text-plum"}`}>
          {l.label}
        </button>
      ))}
      <select aria-label="More languages" value={isCore(lang) ? "" : lang}
        onChange={(e) => e.target.value && setLang(e.target.value as Lang)}
        className={`ml-1 rounded-full px-2 py-1.5 text-sm font-semibold outline-none ${isCore(lang) ? "bg-transparent text-plum" : "bg-plum text-white"}`}>
        <option value="">+4</option>
        {LANGS.filter((l) => l.more).map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </div>
  );

  const ModeSwitch = (
    <div className="inline-flex rounded-full bg-white p-1 ring-1 ring-line">
      {(["self", "family"] as const).map((m) => (
        <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ${mode === m ? "bg-marigold text-white" : "text-plum"}`}>
          <Icon name={m === "self" ? "user" : "users"} className="h-4 w-4" />{m === "self" ? t.self : t.family}
        </button>
      ))}
    </div>
  );

  const Header = (
    <header className="no-print sticky top-0 z-30 border-b border-line bg-ivory/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <button onClick={() => { voice.stopSpeaking(); setStep("home"); }} className="flex items-center gap-2.5 text-left">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-plum text-marigold">
            <Icon name="mic" className="h-5 w-5" />
          </span>
          <span className="leading-tight">
            <span className="block font-serif text-xl font-semibold text-plum">Pension Saathi</span>
            <span className="block text-xs text-muted">पेंशन साथी · పెన్షన్ సాథీ</span>
          </span>
        </button>
        <div className="flex items-center gap-2">
          <div className="hidden md:block">{LangSwitch}</div>
          <button onClick={() => setBrainOpen(true)} aria-label={t.brain}
            className="flex items-center gap-1.5 rounded-full bg-plum px-3 py-2 text-sm font-semibold text-white">
            <Icon name="brain" className="h-4 w-4" /><span className="hidden sm:inline">{t.brain}</span>
            {events.length > 0 && <span className="rounded-full bg-marigold px-1.5 text-xs">{events.length}</span>}
          </button>
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl justify-center px-4 pb-2 md:hidden">{LangSwitch}</div>
    </header>
  );

  const Waking = (server === "waking" || server === "down") && (
    <div className={`no-print mx-auto mt-4 flex max-w-6xl items-center gap-3 rounded-2xl px-4 py-3 ${server === "down" ? "bg-red-50 text-red-800" : "bg-amber-soft text-plum"}`}>
      {server === "waking" ? <Spinner className="h-5 w-5 text-marigold" /> : <Icon name="alert" className="h-5 w-5" />}
      <div className="flex-1">
        <div className="font-semibold">{server === "waking" ? t.waking : t.down}</div>
        {server === "waking" && <div className="text-sm opacity-80">{t.wakingSub}</div>}
      </div>
      {server === "down" && <button onClick={() => ping()} className="rounded-full bg-plum px-4 py-2 text-sm font-semibold text-white">{t.retry}</button>}
    </div>
  );

  const Progress = (
    <nav aria-label="Progress" className={`no-print mx-auto mt-5 grid max-w-3xl gap-2 px-4 ${step === "talk" ? "grid-cols-[2fr_1fr_1fr]" : step === "papers" ? "grid-cols-[1fr_2fr_1fr]" : "grid-cols-[1fr_1fr_2fr]"} sm:grid-cols-3`}>
      {([["talk", t.s1, "mic"], ["papers", t.s2, "file"], ["plan", t.s3, "wallet"]] as const).map(([id, label, icon], i) => {
        const here = step === id;
        const order = ["talk", "papers", "plan"].indexOf(step);
        const done = i < order || (id === "talk" && resultsReady);
        const open = id === "talk" || resultsReady;
        return (
          <button key={id} disabled={!open} onClick={() => setStep(id)}
            className={`flex items-center gap-2 rounded-2xl px-3 py-2.5 text-left ring-1 ${here ? "bg-plum text-white ring-plum" : "bg-white ring-line"} disabled:opacity-60`}>
            <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-sm font-bold ${
              here ? "bg-marigold text-white" : done ? "bg-emerald text-white" : "bg-soft-pink text-plum"}`}>
              {done && !here ? <Icon name="check" className="h-4 w-4" /> : <Icon name={icon} className="h-4 w-4" />}
            </span>
            <span className="min-w-0">
              <span className={`block text-[11px] font-semibold uppercase tracking-wider ${here ? "text-white/70" : "text-muted"}`}>{i + 1}</span>
              <span className={`${here ? "block" : "hidden sm:block"} truncate text-sm font-semibold ${here ? "text-white" : "text-ink"}`}>{label}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );

  const SaathiCard = (
    <div className="fade-up w-full rounded-3xl bg-white p-5 shadow-[0_8px_30px_-16px_rgba(61,20,43,0.35)] ring-1 ring-line">
      <div className="flex items-start gap-3">
        <div className="relative flex h-12 w-12 flex-none items-center justify-center rounded-full bg-plum font-serif text-lg font-semibold text-marigold">
          स
          {speakingId === "reply" && voice.speaking && (
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-marigold text-white"><Bars className="h-2.5 w-2.5" /></span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted">Saathi</div>
          <p className="mt-0.5 text-xl leading-relaxed text-ink">{reply || "…"}</p>
        </div>
        {reply && hearButton({ id: "reply", text: reply, label: t.replay })}
      </div>
    </div>
  );

  const Section = ({ tone, icon, title, sub }: { tone: "leaf" | "gold" | "amber" | "plum"; icon: IconName; title: string; sub?: string }) => (
    <div className="mt-3 flex w-full items-center gap-2.5">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${
        tone === "leaf" ? "bg-leaf-soft text-emerald" : tone === "gold" ? "bg-amber-soft text-marigold" : tone === "amber" ? "bg-amber-soft text-amber-800" : "bg-soft-pink text-plum"}`}>
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <div>
        <h3 className="font-serif text-lg font-semibold text-ink">{title}</h3>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
    </div>
  );

  const schemeCard = (c: ResultClaim) => {
    const maybe = c.status === "possible";
    const look = catOf(c);
    return (
      <div key={c.scheme_id} role="button" tabIndex={0} onClick={() => openGuide(c)}
        onKeyDown={(e) => { if (e.key === "Enter") openGuide(c); }}
        className="fade-up group relative flex cursor-pointer overflow-hidden rounded-2xl bg-white ring-1 ring-line transition-shadow hover:shadow-[0_14px_30px_-18px_rgba(61,20,43,0.45)] hover:ring-marigold/60">
        <span className={`w-1.5 flex-none ${look.rail}`} aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col p-4">
          <div className="flex items-start gap-3">
            <span className={`flex h-10 w-10 flex-none items-center justify-center rounded-xl ${look.chip}`}><Icon name={look.icon} className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-snug text-ink">{c.display_name || c.name}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${maybe ? "bg-amber-soft text-amber-800" : "bg-leaf-soft text-emerald"}`}>
                  {maybe ? t.check : t.sure}</span>
                <span className="inline-flex items-center gap-1 text-xs text-muted">
                  <Icon name={c.online ? "laptop" : "building"} className="h-3.5 w-3.5" />{c.online ? t.online : t.office}</span>
                {c.children > 0 && <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="child" className="h-3.5 w-3.5" />{c.children}</span>}
              </div>
            </div>
            <div className="flex-none text-right">
              <div className={`font-serif text-2xl font-semibold leading-none ${maybe ? "text-amber-800" : "text-emerald"}`}>{c.value ? inr(c.value) : "—"}</div>
              <div className="mt-1 text-xs text-muted">{c.value ? (c.one_time ? t.oneTime : t.perYear) : ""}</div>
            </div>
          </div>
          {maybe && c.to_check.length > 0 && (
            <div className="mt-3 flex gap-2 rounded-xl bg-amber-soft/70 px-3 py-2 text-sm text-amber-900">
              <Icon name="search" className="mt-0.5 h-4 w-4 flex-none" /><span>{c.to_check.join(" · ")}</span>
            </div>
          )}
          <div className="mt-auto flex items-center justify-between gap-2 pt-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-plum px-3.5 py-1.5 text-sm font-semibold text-white group-hover:bg-marigold">
              {t.howGet}<Icon name="right" className="h-4 w-4" /></span>
            <button onClick={(e) => { e.stopPropagation(); openGuide(c, true); }} aria-label={`${t.listenAll}: ${c.display_name || c.name}`}
              className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-soft-pink text-plum">
              {guideLoading === c.scheme_id ? <Spinner className="h-5 w-5" /> : <Icon name="volume" className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const careerCard = (c: CareerItem) => (
    <div key={c.id} className="fade-up rounded-2xl bg-white p-4 ring-1 ring-line">
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold leading-snug text-ink">{c.title}</div>
        {c.wfh && <span className="inline-flex flex-none items-center gap-1 rounded-full bg-leaf-soft px-2 py-0.5 text-xs font-semibold text-emerald"><Icon name="home" className="h-3.5 w-3.5" />WFH</span>}
      </div>
      <p className="mt-1 text-[15px] leading-relaxed text-muted">{c.what}</p>
      {c.pay && <div className="mt-2 text-sm"><span className="font-semibold text-emerald">{t.pay}:</span> {c.pay}</div>}
      {c.notes?.map((n, i) => <div key={i} className="mt-1.5 flex gap-1.5 text-sm text-plum"><Icon name="info" className="mt-0.5 h-4 w-4 flex-none text-marigold" />{n}</div>)}
      {c.bridge && <div className="mt-2 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-900"><b>{t.tip}:</b> {c.bridge}</div>}
      {c.warn && <div className="mt-2 flex gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800"><Icon name="alert" className="mt-0.5 h-4 w-4 flex-none" />{c.warn}</div>}
      {c.how && <div className="mt-2 text-sm text-ink"><b>{t.apply}:</b> {c.how}</div>}
      {c.link && <a href={c.link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-plum underline-offset-4 hover:underline">
        {new URL(c.link).hostname}<Icon name="external" className="h-3.5 w-3.5" /></a>}
    </div>
  );

  const choiceGrid = (field: "education_level" | "past_experience" | "work_preference", q: string, icons: Record<string, IconName>) => (
    <div className={`w-full rounded-2xl transition ${careerStep !== null && GUIDED[careerStep] === field ? "bg-rose/60 p-3 ring-2 ring-marigold" : careerStep !== null ? "opacity-50" : ""}`}>
      <div className="mb-2 font-serif text-lg font-semibold text-ink">{careerStep !== null && GUIDED[careerStep] === field && <span className="mr-2 rounded-full bg-plum px-2 py-0.5 font-sans text-xs font-semibold text-white">{t.qNum} {careerStep + 1}/3</span>}{q}{field === "work_preference" && <span className="ml-2 font-sans text-sm font-normal text-muted">{t.pickMany}</span>}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(opts?.[field] || []).map((o) => {
          const multi = field === "work_preference";
          const on = multi ? (pick.work_preference || []).includes(o.id) : pick[field] === o.id;
          const choose = () => {
            // Say the card's name aloud, so a woman who can't read knows what she tapped.
            emptyTries.current = 2;
            voice.speakNow(o.label);
            setPick((p) => multi
              ? { ...p, work_preference: on ? (p.work_preference || []).filter((x) => x !== o.id) : [...(p.work_preference || []), o.id] }
              : { ...p, [field]: o.id });
            guidedTapped(field);
          };
          return (
            <button key={o.id} onClick={choose} aria-pressed={on}
              className={`flex min-h-[76px] flex-col items-start gap-1.5 rounded-2xl p-3 text-left ring-2 ${on ? "bg-plum text-white ring-plum" : "bg-white text-ink ring-line hover:ring-marigold"}`}>
              <span className="flex w-full items-center justify-between">
                <Icon name={icons[o.id] || "sparkle"} className={`h-6 w-6 ${on ? "text-marigold" : "text-plum"}`} />
                {on ? <Icon name="check" className="h-5 w-5 text-marigold" strokeWidth={3} /> : <Icon name="volume" className="h-4 w-4 opacity-40" />}
              </span>
              <span className="text-[15px] font-semibold leading-tight">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const BrainDrawer = brainOpen && (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setBrainOpen(false)}>
      <aside className="drawer-in flex h-full w-full max-w-md flex-col bg-[#1e0c18] text-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2 font-serif text-lg font-semibold"><Icon name="brain" className="h-5 w-5 text-marigold" />{t.brain}</div>
          <button onClick={() => setBrainOpen(false)} aria-label={t.close} className="rounded-full bg-white/10 p-2"><Icon name="x" className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
          {events.length === 0 && <p className="text-sm text-white/60">{t.brainEmpty}</p>}
          {events.map((e) => (
            <div key={e.id} className="rounded-xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-white/50">
                <span className="font-semibold text-marigold">{e.agent_name}</span>
                <span>{(e.created_at || "").slice(11, 19)}</span>
              </div>
              <div className="mt-1 text-sm leading-relaxed text-white/90">{e.action.replace(EMOJI, "").trim()}</div>
            </div>
          ))}
        </div>
        {widowId && (
          <Link href={`/dashboard/${widowId}?k=${encodeURIComponent(key)}`} target="_blank"
            className="border-t border-white/10 px-5 py-3 text-sm text-white/70 hover:text-white">Full agent console →</Link>
        )}
      </aside>
    </div>
  );

  const DeclModal = showDecl && declaration && (
    <div className="decl-modal fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:static print:bg-white print:p-0" onClick={() => setShowDecl(false)}>
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 font-serif text-xl font-semibold text-plum"><Icon name="scroll" className="h-5 w-5 text-marigold" />{t.affidavit}</div>
        <pre className="mt-4 whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-ink">{declaration}</pre>
        {declEn && declEn !== declaration && (
          <>
            <div className="mt-6 border-t border-dashed border-line pt-4 text-xs font-semibold uppercase tracking-wider text-muted">English copy for the office</div>
            <pre className="mt-2 whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-ink">{declEn}</pre>
          </>
        )}
        <div className="no-print mt-5 flex gap-2">
          <button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-full bg-plum px-5 py-2.5 font-semibold text-white"><Icon name="printer" className="h-4 w-4" />{t.print}</button>
          <button onClick={() => setShowDecl(false)} className="rounded-full border border-line px-5 py-2.5">{t.close}</button>
        </div>
      </div>
    </div>
  );

  const GuideSheet = guide && (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={() => { setGuide(null); if (speakingId === "guide") voice.stopSpeaking(); }}>
      <div role="dialog" aria-label={guide.name} onClick={(e) => e.stopPropagation()}
        className="fade-up max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-[28px] bg-ivory sm:rounded-[28px]">
        <div className="sticky top-0 z-10 bg-plum px-5 pb-5 pt-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-serif text-2xl font-semibold leading-tight">{guide.name}</h2>
            <button onClick={() => { setGuide(null); if (speakingId === "guide") voice.stopSpeaking(); }} aria-label={t.close}
              className="flex-none rounded-full bg-white/10 p-2"><Icon name="x" className="h-5 w-5" /></button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {guide.value > 0 && <span className="font-serif text-2xl font-semibold text-marigold">{inr(guide.value)}</span>}
            {guide.value > 0 && <span className="text-white/70">{guide.period === "one_time" ? t.oneTime : t.perYear}</span>}
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${guide.status === "confirmed" ? "bg-[#7fd6b5] text-plum" : "bg-marigold text-white"}`}>
              {guide.status === "confirmed" ? t.sure : t.maybe}</span>
          </div>
          <button onClick={() => playGuide(guide)}
            className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-lg font-semibold ${speakingId === "guide" ? "bg-white text-plum" : "bg-marigold text-white"}`}>
            {speakingId === "guide" && voice.loading ? <Spinner className="h-5 w-5" /> : speakingId === "guide" ? <Bars className="h-5 w-5" /> : <Icon name="volume" className="h-5 w-5" />}
            {speakingId === "guide" ? t.stopAll : t.listenAll}
          </button>
        </div>
        <div className="grid gap-3 p-5">
          {guide.benefit && <p className="text-[17px] leading-relaxed text-ink">{guide.benefit}</p>}
          {guide.steps.map((st, i) => (
            <div key={st.kind} className="flex gap-3 rounded-2xl bg-white p-4 ring-1 ring-line">
              <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full font-serif text-lg font-semibold ${st.kind === "check" ? "bg-amber-soft text-amber-800" : "bg-plum text-marigold"}`}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <h3 className="font-serif text-lg font-semibold text-ink">{st.title}</h3>
                {st.docs && (
                  <ul className="mt-2 grid gap-1.5">
                    {st.docs.map((d) => (
                      <li key={d.doc} className="flex items-start gap-2">
                        <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full ${d.have ? "bg-emerald text-white" : "bg-soft-pink text-plum"}`}>
                          <Icon name={d.have ? "check" : "file"} className="h-3 w-3" strokeWidth={3} /></span>
                        <span className="flex-1">{d.doc}</span>
                        <span className={`text-xs font-semibold ${d.have ? "text-emerald" : "text-muted"}`}>{d.have ? t.have : t.need}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {st.items?.map((x, j) => <p key={j} className="mt-1.5 leading-relaxed text-ink">{x}</p>)}
                {st.link && <a href={st.link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-plum underline-offset-4 hover:underline">
                  {new URL(st.link).hostname}<Icon name="external" className="h-3.5 w-3.5" /></a>}
              </div>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2.5">
            <Link href={`/packet/${widowId}?k=${encodeURIComponent(key)}`} target="_blank" className="flex items-center justify-center gap-2 rounded-2xl bg-plum p-3.5 font-semibold text-white"><Icon name="download" className="h-5 w-5 text-marigold" />{t.packet}</Link>
            <Link href={`/forms/${widowId}?k=${encodeURIComponent(key)}`} target="_blank" className="flex items-center justify-center gap-2 rounded-2xl bg-white p-3.5 font-semibold text-plum ring-1 ring-line"><Icon name="form" className="h-5 w-5 text-marigold" />{t.forms}</Link>
          </div>
        </div>
      </div>
    </div>
  );

  const ErrorBar = error && (
    <p className="fade-up flex w-full items-center gap-2 rounded-2xl bg-red-50 px-4 py-3 text-red-800"><Icon name="alert" className="h-5 w-5 flex-none" />{error}</p>
  );

  // ───────────────────────────────────────────────────────── HOME
  if (step === "home") {
    const OUTCOME: Record<string, { yr: number; once: number }> = {
      sunita: { yr: 13200, once: 20000 }, kavita: { yr: 24000, once: 0 }, lakshmi: { yr: 24192, once: 520000 },
    };
    return (
      <main className="min-h-dvh overflow-x-clip bg-ivory text-ink">
        {Header}
        {BrainDrawer}
        <div className="px-4">{Waking}</div>

        {/* ── Hero ─────────────────────────────────────────────── */}
        <section className="hero-glow relative">
          <div className="paper-grain absolute inset-0 opacity-60" aria-hidden="true" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-6 lg:pt-16">
            <div>
              <Reveal>
                <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3.5 py-1.5 text-sm font-semibold text-plum ring-1 ring-plum/10">
                  <span className="h-2 w-2 rounded-full bg-teal" />{t.eyebrow}
                </span>
              </Reveal>
              <Reveal delay={80}>
                <h1 className={`mt-5 font-serif font-semibold leading-[1.04] tracking-[-0.02em] text-plum ${lang === "en" ? "text-[2.6rem] sm:text-6xl lg:text-7xl" : "text-[2.2rem] sm:text-5xl lg:text-6xl"}`}>
                  {t.h1a}<br /><span className="text-saffron">{t.h1b}</span>
                </h1>
              </Reveal>
              <Reveal delay={160}><p className="mt-5 max-w-xl text-lg leading-relaxed text-muted sm:text-xl">{t.lede}</p></Reveal>
              <Reveal delay={220}><div className="mt-6">{ModeSwitch}</div></Reveal>
              {mode === "family" && <p className="mt-3 flex max-w-xl gap-2 rounded-2xl bg-rose px-4 py-3 text-plum"><Icon name="users" className="mt-0.5 h-5 w-5 flex-none" />{t.familyHint}</p>}
              <Reveal delay={280}>
                <div className="mt-8 flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
                  <Orb big onClick={startTalking} />
                  <div className="text-center sm:text-left">
                    <div className="font-serif text-2xl font-semibold text-plum">{t.tapSpeak}</div>
                    <div className="mt-1 text-muted">{t.ctaSub}</div>
                  </div>
                </div>
              </Reveal>
              {ErrorBar}
            </div>
            <Reveal delay={200} className="relative">
              <FloatChip icon="mic" title={t.chip1T} sub={t.chip1S} className="-left-24 top-[7.5rem]" />
              <FloatChip icon="search" title={t.chip2T} sub={t.chip2S} className="-right-4 top-1/2" delay={1.2} />
              <FloatChip icon="scroll" title={t.chip3T} sub={t.chip3S} className="-left-20 bottom-24" delay={2.4} />
              <PhoneDemo lang={isCore(lang) ? lang : "en"} />
            </Reveal>
          </div>
        </section>

        <Marquee items={["नमस्ते", "నమస్కారం", "Namaste", "வணக்கம்", "ನಮಸ್ಕಾರ", "नमस्कार", "নমস্কার"]} />

        {/* ── Proof numbers ───────────────────────────────────── */}
        <section className="mx-auto max-w-6xl px-4 py-14">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {([["5.6 crore", t.sWidows, t.srcCensus], ["69", t.sSchemes, "myScheme.gov.in"], ["7", t.sLangs, "हिंदी · తెలుగు · English · +4"], ["1", t.sCode, "CSC · e-Mitra"]] as const).map(([n, label, src], i) => (
              <Reveal key={label} delay={i * 80}>
                <div className="h-full rounded-[24px] bg-white p-5 ring-1 ring-line">
                  <div className="font-serif text-4xl font-semibold text-plum sm:text-5xl">{n}</div>
                  <div className="mt-2 leading-snug text-ink">{label}</div>
                  <div className="mt-1 text-xs text-muted">{src}</div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ── Demo widows ─────────────────────────────────────── */}
        <section className="mx-auto max-w-6xl px-4 pb-16">
          <Reveal><h2 className="font-serif text-3xl font-semibold text-plum sm:text-4xl">{t.try}</h2></Reveal>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PERSONAS.map((p, i) => {
              const o = OUTCOME[p.id];
              return (
                <Reveal key={p.id} delay={i * 100}>
                  <button onClick={() => runPersona(p)} disabled={!!personaBusy} aria-label={`${p.name.en}: ${p.tag.en}`}
                    className="group flex h-full w-full flex-col rounded-[28px] bg-white p-5 text-left ring-1 ring-line transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-30px_rgba(53,22,44,0.6)] hover:ring-saffron">
                    <div className="flex items-center gap-3">
                      <span className="flex h-14 w-14 flex-none items-center justify-center rounded-2xl bg-gradient-to-br from-plum to-[#7a3b62] font-serif text-2xl font-semibold text-saffron">
                        {personaBusy === p.id ? <Spinner className="h-6 w-6" /> : (p.name[lang] || p.name.en).slice(0, 1)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-serif text-xl font-semibold text-ink">{p.name[lang] || p.name.en}</span>
                        <span className="block text-sm leading-snug text-muted">{p.tag[lang] || p.tag.en}</span>
                      </span>
                    </div>
                    <div className="mt-5 rounded-2xl bg-ivory p-4">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted">{t.sure}</div>
                      <div className="mt-1 font-serif text-3xl font-semibold text-teal">{inr(o.yr)} <span className="font-sans text-sm font-normal text-muted">{t.perYr}</span></div>
                      {o.once > 0 && <div className="font-serif text-lg font-semibold text-plum">+ {inr(o.once)} <span className="font-sans text-sm font-normal text-muted">{t.once}</span></div>}
                      {p.id === "kavita" && <div className="font-serif text-lg font-semibold text-plum">+ {t.jobs}</div>}
                    </div>
                    <span className="mt-4 inline-flex items-center gap-2 self-start rounded-full bg-plum px-4 py-2 text-sm font-semibold text-white group-hover:bg-saffron group-hover:text-plum">
                      <Icon name="play" className="h-4 w-4" />{t.playStory}
                    </span>
                  </button>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* ── Why voice ───────────────────────────────────────── */}
        <section className="bg-plum px-4 py-16 text-white">
          <div className="mx-auto max-w-6xl">
            <Reveal><span className="text-sm font-semibold uppercase tracking-wider text-saffron">{t.whyE}</span></Reveal>
            <Reveal delay={80}><h2 className="mt-2 max-w-3xl font-serif text-3xl font-semibold leading-tight sm:text-5xl">{t.whyT}</h2></Reveal>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {([["file", t.why1T, t.why1B], ["alert", t.why2T, t.why2B], ["child", t.why3T, t.why3B]] as const).map(([icon, ti, b], i) => (
                <Reveal key={ti} delay={i * 100}>
                  <div className="h-full rounded-[24px] bg-white/[0.06] p-6 ring-1 ring-white/10">
                    <Icon name={icon} className="h-7 w-7 text-saffron" />
                    <h3 className="mt-4 font-serif text-xl font-semibold">{ti}</h3>
                    <p className="mt-2 leading-relaxed text-white/75">{b}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── What one conversation does (bento) ──────────────── */}
        <section className="mx-auto max-w-6xl px-4 py-16">
          <Reveal><h2 className="font-serif text-3xl font-semibold text-plum sm:text-5xl">{t.doT}</h2></Reveal>
          <div className="mt-8 grid gap-4 md:grid-cols-6">
            <Reveal className="md:col-span-3"><Tile icon="mic" title={t.d1T} body={t.d1B} className="h-full">
              <MiniChips items={[`${t.heardT}:`, "सुनीता", "Gaya, Bihar", "38", "2"]} /></Tile></Reveal>
            <Reveal className="md:col-span-3" delay={80}><Tile icon="sparkle" title={t.d3T} body={t.d3B} dark className="h-full">
              <MiniBar confirmed={13200} upTo={109200} label={t.perYr} /></Tile></Reveal>
            <Reveal className="md:col-span-2" delay={0}><Tile icon="help" title={t.d2T} body={t.d2B} className="h-full" /></Reveal>
            <Reveal className="md:col-span-2" delay={80}><Tile icon="shield" title={t.d4T} body={t.d4B} className="h-full">
              <div className="rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-900">“सुनीता” / “सुनीता देवी” → {t.affidavit}</div></Tile></Reveal>
            <Reveal className="md:col-span-2" delay={160}><Tile icon="building" title={t.d6T} body={t.d6B} className="h-full">
              <MiniTicket code="FV6Q7R" label={t.ticket} /></Tile></Reveal>
            <Reveal className="md:col-span-6" delay={0}><Tile icon="briefcase" title={t.d5T} body={t.d5B} dark>
              <MiniChips dark items={["SSC · 35/38/40", "MGNREGA", "Work from home", "PMKVY", "Mudra", "e-Shram"]} /></Tile></Reveal>
          </div>
        </section>

        {/* ── Built to hold up ────────────────────────────────── */}
        <section className="bg-rose px-4 py-16">
          <div className="mx-auto max-w-6xl">
            <Reveal><span className="text-sm font-semibold uppercase tracking-wider text-teal">{t.holdE}</span></Reveal>
            <Reveal delay={80}><h2 className="mt-2 font-serif text-3xl font-semibold text-plum sm:text-5xl">{t.holdT}</h2></Reveal>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {([["mic", t.h1], ["brain", t.h2], ["camera", t.h3], ["help", t.h4], ["lock", t.h5], ["check", t.h6]] as const).map(([icon, x], i) => (
                <Reveal key={x} delay={i * 60}>
                  <div className="flex h-full items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-line">
                    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-teal-soft text-teal"><Icon name={icon} className="h-4 w-4" /></span>
                    <span className="leading-snug text-ink">{x}</span>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── How it works ────────────────────────────────────── */}
        <section className="mx-auto max-w-6xl px-4 py-16">
          <Reveal><h2 className="font-serif text-3xl font-semibold text-plum sm:text-4xl">{t.how}</h2></Reveal>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {t.work.map((w, i) => (
              <Reveal key={w} delay={i * 80}>
                <li className="relative h-full rounded-[24px] bg-white p-5 ring-1 ring-line">
                  <span className="font-serif text-5xl font-semibold text-saffron/40">0{i + 1}</span>
                  <Icon name={(["mic", "help", "wallet", "building"] as const)[i]} className="mt-2 h-6 w-6 text-plum" />
                  <p className="mt-3 text-[17px] leading-snug text-ink">{w}</p>
                </li>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* ── Final call to action ────────────────────────────── */}
        <section className="px-4 pb-16">
          <Reveal>
            <div className="paper-grain mx-auto flex max-w-6xl flex-col items-center gap-6 overflow-hidden rounded-[36px] bg-plum px-6 py-14 text-center text-white">
              <h2 className="max-w-2xl font-serif text-3xl font-semibold leading-tight sm:text-5xl">{t.finalT}</h2>
              <p className="max-w-xl text-lg text-white/75">{t.finalB}</p>
              <button onClick={startTalking} className="orb-glow flex h-24 w-24 items-center justify-center rounded-full bg-saffron text-plum" aria-label={t.tapSpeak}>
                <Icon name="mic" className="h-10 w-10" strokeWidth={1.8} />
              </button>
              <div className="flex items-center gap-2 text-sm text-white/70"><Icon name="lock" className="h-4 w-4" />{t.trust}</div>
            </div>
          </Reveal>
        </section>

        <footer className="mx-auto max-w-6xl px-4 pb-12">
          <div className="grid gap-3 sm:grid-cols-3">
            {([["/about", "info", t.about, t.fAbout], ["/counter", "building", t.counter, t.fCounter],
              ["/dashboard/demo-widow", "brain", t.fConsole, t.fConsoleSub]] as const).map(([href, icon, title, sub]) => (
              <Link key={href} href={href} className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-line hover:ring-2 hover:ring-saffron">
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-plum text-saffron"><Icon name={icon} className="h-5 w-5" /></span>
                <span className="min-w-0"><span className="block font-semibold text-ink">{title}</span><span className="block text-sm leading-snug text-muted">{sub}</span></span>
                <Icon name="right" className="ml-auto mt-2 h-4 w-4 flex-none text-muted" />
              </Link>
            ))}
          </div>
          <p className="mt-4 text-center text-sm text-muted">{t.fData}</p>
        </footer>
      </main>
    );
  }

  // ───────────────────────────────────────────────────────── FLOW
  return (
    <main className={`min-h-dvh bg-ivory pb-24 text-ink ${showDecl ? "print:[&>*:not(.decl-modal)]:hidden" : ""}`}>
      {Header}
      {BrainDrawer}
      {DeclModal}
      {GuideSheet}
      {Progress}
      <div className="px-4">{Waking}</div>

      <section className={`mx-auto flex ${step === "plan" ? "max-w-5xl" : "max-w-3xl"} flex-col items-center gap-4 px-4 pt-6`}>
        {/* ───────────── 1. TALK */}
        {step === "talk" && (
          <>
            {mode === "family" && <p className="flex w-full gap-2 rounded-2xl bg-soft-pink px-4 py-3 text-sm text-plum"><Icon name="users" className="mt-0.5 h-4 w-4 flex-none" />{t.familyHint}</p>}
            {SaathiCard}
            {heard.length > 0 && !personaBusy && (
              <div className="fade-up w-full rounded-2xl bg-white p-4 ring-1 ring-emerald/30">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald"><Icon name="check" className="h-4 w-4" />{t.heardT}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {heard.map((h) => h.key === "education_level" ? (
                    <span key={h.key} className="rounded-xl bg-leaf-soft px-3 py-1.5 text-[15px]"><span className="text-muted">{h.label}:</span> <b className="text-ink">{h.value}</b></span>
                  ) : (
                    <button key={h.key} type="button" onClick={() => setEditing({ key: h.key, value: h.key === "age" ? h.value.replace(/\D/g, "") : h.value })}
                      aria-label={`${h.label}: ${h.value} — ${t.fixSave}`}
                      className={`group inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 text-left text-[15px] transition hover:ring-2 hover:ring-marigold/50 ${fixed.includes(h.key) ? "bg-amber-soft ring-2 ring-marigold/60" : "bg-leaf-soft"} ${editing?.key === h.key ? "ring-2 ring-marigold" : ""}`}>
                      <span className="text-muted">{h.label}:</span> <b className="text-ink">{h.value}</b>
                      <Icon name="pen" className="h-3.5 w-3.5 text-muted opacity-60 group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
                {editing && (
                  <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void correct(editing.key, editing.value); }}>
                    <input autoFocus value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                      inputMode={editing.key === "age" || editing.key === "children_count" ? "numeric" : "text"}
                      aria-label={heard.find((h) => h.key === editing.key)?.label}
                      className="h-12 min-w-0 flex-1 rounded-xl bg-ivory px-4 text-lg outline-none ring-1 ring-line focus:ring-2 focus:ring-marigold" />
                    <div className="flex gap-2">
                      <button disabled={!editing.value.trim() || thinking} className="h-12 flex-1 rounded-xl bg-emerald px-5 font-semibold text-white disabled:opacity-50 sm:flex-none">{t.fixSave}</button>
                      <button type="button" onClick={() => setEditing(null)} className="h-12 flex-1 rounded-xl bg-white px-4 text-ink ring-1 ring-line sm:flex-none">{t.fixCancel}</button>
                    </div>
                  </form>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-sm text-muted"><Icon name="mic" className="h-4 w-4" />{t.heardFix}</p>
              </div>
            )}
            {personaBusy && <p className="flex items-center gap-2 text-muted"><Spinner className="h-4 w-4" />{t.personaRun}</p>}
            {stage === "consent" && !personaBusy && (
              <div className="fade-up w-full overflow-hidden rounded-3xl bg-white ring-1 ring-line">
                <div className="flex items-center gap-2 bg-rose px-5 py-3 font-serif text-lg font-semibold text-plum">
                  <Icon name="shield" className="h-5 w-5 text-teal" />{t.cTitle}</div>
                <ul className="grid gap-3 px-5 py-4">
                  {([["lock", t.c1], ["shield", t.c2], ["id", t.c3]] as const).map(([icon, text]) => (
                    <li key={text} className="flex items-start gap-3 text-[17px] leading-snug text-ink">
                      <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-teal-soft text-teal"><Icon name={icon} className="h-4 w-4" /></span>{text}
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-1 gap-2.5 border-t border-line p-4 sm:grid-cols-[2fr_1fr]">
                  <button onClick={() => answer("yes")} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-teal text-lg font-semibold text-white">
                    <Icon name="check" className="h-6 w-6" strokeWidth={2.5} />{t.agree}</button>
                  <button onClick={() => answer("no")} className="min-h-14 rounded-2xl bg-white text-lg font-medium text-ink ring-1 ring-line">{t.cNo}</button>
                </div>
              </div>
            )}
            {expect === "yes_no" && stage !== "consent" && !pending && !personaBusy && (
              <div className="grid w-full grid-cols-3 gap-2.5">
                <button onClick={() => answer("yes")} className="flex flex-col items-center gap-1 rounded-2xl bg-emerald py-4 text-xl font-semibold text-white">
                  <Icon name="check" className="h-7 w-7" strokeWidth={2.5} />{t.yes}</button>
                <button onClick={() => answer("no")} className="flex flex-col items-center gap-1 rounded-2xl bg-[#b8334a] py-4 text-xl font-semibold text-white">
                  <Icon name="x" className="h-7 w-7" strokeWidth={2.5} />{t.no}</button>
                <button onClick={() => answer("dunno")} className="flex flex-col items-center gap-1 rounded-2xl bg-white py-4 text-lg font-medium text-ink ring-1 ring-line">
                  <Icon name="help" className="h-7 w-7 text-muted" />{t.dunno}</button>
              </div>
            )}
            {(expect === "children" || expect === "number") && !pending && !personaBusy && (
              <AnswerChips asking={asking} expect={expect} t={t} onSend={send} onDunno={() => answer("dunno")} />
            )}

            <Orb onClick={onMic} />
            <p className="text-lg font-semibold text-plum">
              {state === "listening" ? t.listening : state === "speaking" ? t.speaking : state === "thinking" ? t.thinking : t.tap}
            </p>
            {rec.recording && (
              <div className="flex h-8 items-end gap-1" aria-hidden="true">
                {[0.5, 0.8, 1, 0.7, 0.9, 0.6, 1, 0.75, 0.55].map((k, i) => (
                  <span key={i} className="w-1.5 rounded-full bg-[#b8334a] transition-[height] duration-75"
                    style={{ height: `${Math.max(10, Math.min(100, rec.level * 140 * k + 8 * ((i % 3) + 1)))}%` }} />
                ))}
              </div>
            )}
            {listenVia === "wispr" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-plum ring-1 ring-line">
                <span className="h-2 w-2 rounded-full bg-emerald" />{t.via}</span>
            )}
            {(thinking || transcribing) && !personaBusy && <ThinkingSteps steps={t.steps3} />}
            {isListening && voice.transcript && !pending && <p className="max-w-md text-center text-lg text-muted">{voice.transcript}</p>}

            {pending && (
              <div className="fade-up w-full rounded-3xl bg-white p-5 ring-2 ring-marigold/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Icon name="chat" className="h-4 w-4" />{t.heard}</div>
                  <button onClick={() => { stopListen(); hear("mine", pending); }}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${speakingId === "mine" ? "bg-marigold text-white" : "bg-soft-pink text-plum"}`}>
                    {speakingId === "mine" && voice.loading ? <Spinner className="h-4 w-4" /> : <Icon name={speakingId === "mine" ? "stop" : "volume"} className="h-4 w-4" />}{t.hearMine}
                  </button>
                </div>
                <p className="mt-2 text-lg leading-relaxed text-ink">
                  {pending}{voice.listening && voice.transcript ? <span className="text-muted"> {voice.transcript}</span> : ""}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button onClick={() => { rec.cancel(); voice.stopListening(); send(pending); }} className="flex items-center justify-center gap-2 rounded-2xl bg-emerald py-4 text-lg font-semibold text-white">
                    <Icon name="send" className="h-5 w-5" />{t.send}</button>
                  <button onClick={() => { rec.cancel(); voice.stopListening(); voice.setTranscript(""); setPending(""); }} className="flex items-center justify-center gap-2 rounded-2xl bg-white py-4 text-lg font-medium text-ink ring-1 ring-line">
                    <Icon name="redo" className="h-5 w-5" />{t.again}</button>
                </div>
                <p className="mt-3 text-center text-sm text-muted">{t.sayHint}</p>
              </div>
            )}
            {ErrorBar}
            <button onClick={() => setTyping((v) => !v)} className="inline-flex items-center gap-1.5 text-sm text-muted"><Icon name="keyboard" className="h-4 w-4" />{t.type}</button>
            {typing && (
              <form className="flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); send(typed); setTyped(""); }}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t.type} aria-label={t.type}
                  className="h-14 min-w-0 flex-1 rounded-full bg-white px-5 text-lg outline-none ring-1 ring-line focus:ring-2 focus:ring-marigold" />
                <button className="flex h-14 w-14 flex-none items-center justify-center rounded-full bg-plum text-white disabled:opacity-60" disabled={!typed.trim()} aria-label={t.send}><Icon name="send" className="h-5 w-5" /></button>
              </form>
            )}
          </>
        )}

        {/* ───────────── 2. PAPERS */}
        {step === "papers" && (
          <>
            <div className="w-full">
              <h2 className="font-serif text-3xl font-semibold text-plum">{t.papersTitle}</h2>
              <p className="mt-1 text-muted">{t.papersSub}</p>
            </div>
            {reply && SaathiCard}
            <button onClick={() => setAskDigi(true)} className="flex w-full items-center gap-4 rounded-3xl bg-plum p-5 text-left text-white">
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl bg-white/10 text-marigold"><Icon name="shield" className="h-6 w-6" /></span>
              <span className="flex-1"><span className="block text-lg font-semibold">{t.dl}</span><span className="block text-sm text-white/70">{t.dlSub}</span></span>
              <Icon name="right" className="h-5 w-5 text-white/60" />
            </button>
            {askDigi && (
              <div className="fade-up w-full rounded-3xl bg-white p-5 ring-2 ring-plum/20">
                <p className="text-lg leading-relaxed text-ink">{t.dlAsk}</p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button onClick={() => { setAskDigi(false); papersCall("/voice/papers/digilocker"); }} className="flex items-center justify-center gap-2 rounded-2xl bg-emerald py-3.5 text-lg font-semibold text-white"><Icon name="check" className="h-5 w-5" />{t.allow}</button>
                  <button onClick={() => setAskDigi(false)} className="rounded-2xl bg-white py-3.5 text-lg text-ink ring-1 ring-line">{t.notNow}</button>
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Icon name="info" className="h-3.5 w-3.5" />{t.sim}</p>
              </div>
            )}
            <div className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
              {DOCS.map((d) => {
                const st = docs.find((x) => x.doc_type === d.id);
                const dup = dups.some((x) => x.doc_type === d.id);
                return (
                  <button key={d.id} onClick={() => { pendingDoc.current = d.id; fileRef.current?.click(); }}
                    className={`rounded-2xl bg-white p-4 text-left ring-1 ${dup ? "ring-red-300" : st ? "ring-emerald/40" : "ring-line"}`}>
                    <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${st ? "bg-leaf-soft text-emerald" : "bg-soft-pink text-plum"}`}><Icon name={d.icon} className="h-6 w-6" /></span>
                    <div className="mt-3 font-semibold text-ink">{docLabel(d, lang)}</div>
                    <div className={`mt-1 flex items-center gap-1 text-xs ${st ? "text-emerald" : "text-muted"}`}>
                      <Icon name={st ? "check" : "camera"} className="h-3.5 w-3.5" />{st ? (st.source === "sample" ? t.sampleTag : st.verified ? t.verified : t.photoLbl) : t.photo}
                    </div>
                    {dup && <div className="mt-1 flex items-start gap-1 text-xs text-red-700"><Icon name="alert" className="h-3.5 w-3.5 flex-none" />{t.dup}</div>}
                  </button>
                );
              })}
            </div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t.photo}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDoc(f); e.target.value = ""; }} />
            {thinking && <p className="flex items-center gap-2 text-muted"><Spinner className="h-4 w-4" />{t.thinking}</p>}
            {issues.length > 0 && (
              <div className="fade-up w-full rounded-2xl bg-amber-soft p-4 text-amber-900 ring-1 ring-marigold/40">
                <div className="flex items-center gap-2 font-semibold"><Icon name="alert" className="h-5 w-5" />{t.mismatch}: “{issues[0].name_a}” / “{issues[0].name_b}”</div>
                {declaration && <button onClick={() => setShowDecl(true)} className="mt-3 flex items-center gap-1.5 rounded-full bg-plum px-4 py-2 text-sm font-semibold text-white"><Icon name="scroll" className="h-4 w-4" />{t.affidavit}</button>}
              </div>
            )}
            {ErrorBar}
            <button onClick={() => papersCall("/voice/papers/sample")} className="text-sm text-muted underline-offset-4 hover:underline">{t.sample}</button>
            <button onClick={() => setStep("plan")} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-plum py-4 text-lg font-semibold text-white">
              {docs.length ? t.seePlan : t.skip}<Icon name="right" className="h-5 w-5" />
            </button>
          </>
        )}

        {/* ───────────── 3. PLAN */}
        {step === "plan" && (
          <>
            <PlanHero t={t} sums={sums} claims={claims} careerCount={careerCount} caseCode={caseCode}
              codeButton={caseCode ? hearButton({ id: "code", dark: true, text: `${t.code}: ${caseCode.split("").join(" ")}`, label: t.replay }) : null}
              onCareer={() => setTab("career")} onMore={moreQuestions} />

            <div role="tablist" className="grid w-full grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ring-line">
              {([["money", t.tabMoney, "wallet"], ["career", t.tabCareer, "briefcase"]] as const).map(([id, label, icon]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex items-center justify-center gap-2 rounded-xl py-3 font-semibold ${tab === id ? "bg-plum text-white" : "text-plum"}`}>
                  <Icon name={icon} className="h-5 w-5" />{label}
                </button>
              ))}
            </div>

            {tab === "money" && (
              <>
                {SaathiCard}
                {issues.length > 0 && (
                  <div className="w-full rounded-2xl bg-amber-soft p-4 text-amber-900 ring-1 ring-marigold/40">
                    <div className="flex items-center gap-2 font-semibold"><Icon name="alert" className="h-5 w-5" />{t.mismatch}: “{issues[0].name_a}” / “{issues[0].name_b}”</div>
                    {declaration && <button onClick={() => setShowDecl(true)} className="mt-3 flex items-center gap-1.5 rounded-full bg-plum px-4 py-2 text-sm font-semibold text-white"><Icon name="scroll" className="h-4 w-4" />{t.affidavit}</button>}
                  </div>
                )}
                {docs.length === 0 && (
                  <button onClick={() => setStep("papers")} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-dashed ring-marigold/60">
                    <Icon name="camera" className="h-6 w-6 text-marigold" />
                    <span className="flex-1"><span className="block font-semibold">{t.addPapers}</span><span className="block text-sm text-muted">{t.papersNudge}</span></span>
                    <Icon name="right" className="h-5 w-5 text-muted" />
                  </button>
                )}
                <div className="w-full">
                  <h3 className="mb-2 font-serif text-lg font-semibold text-ink">{t.nextSteps}</h3>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {([[t.ns1, t.ns1s, "file", () => setStep("papers")], [t.ns2, t.ns2s, "building", () => window.open(`/packet/${widowId}?k=${encodeURIComponent(key)}`, "_blank")],
                      [t.ns3, t.ns3s, "clock", () => document.getElementById("track")?.scrollIntoView({ behavior: "smooth" })]] as const).map(([title, sub, icon, go], i) => (
                      <button key={title} onClick={go} className="flex items-start gap-3 rounded-2xl bg-white p-3.5 text-left ring-1 ring-line hover:ring-marigold">
                        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-plum font-serif text-base font-semibold text-marigold">{i + 1}</span>
                        <span className="min-w-0"><span className="flex items-center gap-1.5 font-semibold text-ink"><Icon name={icon} className="h-4 w-4 text-marigold" />{title}</span>
                          <span className="mt-0.5 block text-sm leading-snug text-muted">{sub}</span></span>
                      </button>
                    ))}
                  </div>
                </div>
                {confirmed.length > 0 && <Section tone="leaf" icon="check" title={t.sure} />}
                <div className="grid w-full gap-3 lg:grid-cols-2">{confirmed.map(schemeCard)}</div>
                {kidSchemes.length > 0 && <Section tone="gold" icon="child" title={t.forKids}
                  sub={`${t.kidsTotal}: ${inr(kidSchemes.filter((c) => !c.one_time).reduce((a, c) => a + c.value, 0))}`} />}
                <div className="grid w-full gap-3 lg:grid-cols-2">{kidSchemes.map(schemeCard)}</div>
                {possible.length > 0 && <Section tone="amber" icon="search" title={t.maybe} />}
                <div className="grid w-full gap-3 lg:grid-cols-2">{possible.map(schemeCard)}</div>

                <div className="mt-2 grid w-full grid-cols-2 gap-2.5">
                  <Link href={`/packet/${widowId}?k=${encodeURIComponent(key)}`} target="_blank"
                    className="flex items-center justify-center gap-2 rounded-2xl bg-plum p-4 text-center font-semibold text-white"><Icon name="download" className="h-5 w-5 text-marigold" />{t.packet}</Link>
                  <Link href={`/forms/${widowId}?k=${encodeURIComponent(key)}`} target="_blank"
                    className="flex items-center justify-center gap-2 rounded-2xl bg-white p-4 text-center font-semibold text-plum ring-1 ring-line"><Icon name="form" className="h-5 w-5 text-marigold" />{t.forms}</Link>
                </div>
                <p className="flex w-full gap-2 text-[15px] text-muted"><Icon name="info" className="mt-1 h-4 w-4 flex-none text-marigold" />{t.packetWhat}</p>

                <div className="w-full rounded-3xl bg-white p-5 ring-1 ring-line">
                  <h3 className="flex items-center gap-2 font-serif text-lg font-semibold"><Icon name="pin" className="h-5 w-5 text-marigold" />{t.where}</h3>
                  <p className="mt-1 text-sm text-muted">{t.codeSub}</p>
                  {offices.length === 0 && <div className="mt-3 flex justify-center text-muted"><Spinner /></div>}
                  <div className="mt-2 divide-y divide-line">
                    {offices.map((o) => (
                      <div key={o.office} className="flex gap-3 py-3">
                        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-soft-pink text-plum"><Icon name="building" className="h-5 w-5" /></span>
                        <div><div className="font-semibold">{o.office}</div><div className="text-sm text-muted">{o.schemes.join(" · ")}</div></div>
                      </div>
                    ))}
                  </div>
                </div>

                <div id="track" className="w-full scroll-mt-24 rounded-3xl bg-white p-5 ring-1 ring-line">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 font-serif text-lg font-semibold"><Icon name="clock" className="h-5 w-5 text-marigold" />{t.track}</h3>
                    <button onClick={loadPlan} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-plum ring-1 ring-line"><Icon name="refresh" className="h-4 w-4" />{t.refresh}</button>
                  </div>
                  <p className="mt-2 rounded-xl bg-amber-soft px-3 py-2.5 text-[15px] leading-relaxed text-amber-900">{t.trackHow}</p>
                  <div className="mt-3 grid gap-2.5">
                    {tracking.filter((c) => c.status !== "possible").map((c) => (
                      <div key={c.id} className={`rounded-2xl p-4 ring-1 ${c.overdue ? "ring-red-300" : "ring-line"}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-medium">{claims.find((x) => x.scheme_id === c.scheme_id)?.display_name || c.name}</div>
                          <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${
                            c.status === "received" ? "bg-leaf-soft text-emerald" : c.overdue ? "bg-red-50 text-red-700" : "bg-soft-pink text-plum"}`}>
                            {c.overdue ? t.late : c.status_label}</span>
                        </div>
                        <div className="mt-1.5 text-sm text-muted">
                          {c.ack_number ? <>{t.ack}: <b className="font-mono text-ink">{c.ack_number}</b> · {c.office}{c.expected_by ? ` · ${t.expected}: ${c.expected_by}` : ""}</> : t.notFiled}
                        </div>
                        {c.ack_number && c.status !== "received" && (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button onClick={() => checkin(c.id, true)} className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald py-3 font-semibold text-white"><Icon name="check" className="h-4 w-4" />{t.came}</button>
                            <button onClick={() => checkin(c.id, false)} className="rounded-xl bg-white py-3 ring-1 ring-line">{t.notYet}</button>
                          </div>
                        )}
                        {c.grievance && <button onClick={() => setLetter(c.grievance || null)} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-red-50 py-2.5 text-sm font-medium text-red-700"><Icon name="file" className="h-4 w-4" />{t.letter}</button>}
                      </div>
                    ))}
                  </div>
                  {letter && (
                    <div className="mt-3 rounded-2xl p-4 ring-1 ring-red-200">
                      <pre className="whitespace-pre-wrap font-serif text-sm">{letter}</pre>
                      <div className="mt-3 flex gap-2">
                        <button onClick={() => navigator.clipboard?.writeText(letter)} className="flex items-center gap-1.5 rounded-full bg-soft-pink px-4 py-2 text-sm text-plum"><Icon name="copy" className="h-4 w-4" />Copy</button>
                        <button onClick={() => setLetter(null)} className="rounded-full px-4 py-2 text-sm ring-1 ring-line">{t.close}</button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === "career" && (
              <>
                {(!career?.complete || editCareer) ? (
                  <div className="fade-up grid w-full gap-5 rounded-3xl bg-white p-5 ring-1 ring-line">
                    <p className="flex gap-2 text-[17px] leading-relaxed text-ink"><Icon name="grad" className="mt-1 h-5 w-5 flex-none text-marigold" />{t.careerIntro}</p>
                    {careerStep === null ? (
                      <button onClick={startGuided}
                        className="flex items-center gap-3 rounded-2xl bg-plum p-4 text-left text-white ring-2 ring-plum">
                        <span className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-marigold text-plum"><Icon name="volume" className="h-6 w-6" /></span>
                        <span><span className="block text-lg font-semibold">{t.guideBtn}</span>
                          <span className="block text-sm opacity-80">{t.guideSub}</span></span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 rounded-2xl bg-plum p-4 text-white">
                        <span className={`flex h-12 w-12 flex-none items-center justify-center rounded-full ${isListening ? "bg-[#b8334a]" : "bg-marigold text-plum"}`}><Icon name={isListening ? "mic" : "volume"} className="h-6 w-6" /></span>
                        <span className="flex-1"><span className="block text-sm opacity-80">{t.qNum} {careerStep + 1}/3</span>
                          <span className="block text-lg font-semibold">{isListening ? t.listening : guidedQ(careerStep)}</span>
                          {voice.transcript && <span className="block text-sm opacity-80">{voice.transcript}</span>}</span>
                        {!isListening && <button onClick={() => { voice.stopSpeaking(); guidedNext.current = null; startListen(); }} className="rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">{t.answerNow}</button>}
                        <button onClick={stopGuided} className="rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">{t.stopAsk}</button>
                      </div>
                    )}
                    <button onClick={() => { stopGuided(); setCareerVoice(true); voice.stopSpeaking(); startListen(); }}
                      className={`flex items-center gap-3 rounded-2xl p-4 text-left ring-2 ${careerVoice && isListening ? "bg-[#b8334a] text-white ring-[#b8334a]" : "bg-rose text-plum ring-rose"}`}>
                      <span className={`flex h-12 w-12 flex-none items-center justify-center rounded-full ${careerVoice && isListening ? "bg-white/20" : "bg-plum text-saffron"}`}><Icon name="mic" className="h-6 w-6" /></span>
                      <span><span className="block text-lg font-semibold">{careerVoice && isListening ? t.listening : t.careerSay}</span>
                        <span className="block text-sm opacity-80">{t.careerSayEg}</span></span>
                    </button>
                    {careerVoice && voice.transcript && <p className="rounded-xl bg-ivory px-3 py-2 text-muted">{voice.transcript}</p>}
                    {choiceGrid("education_level", t.eduQ, EDU_ICON)}
                    {choiceGrid("past_experience", t.expQ, EXP_ICON)}
                    {choiceGrid("work_preference", t.prefQ, PREF_ICON)}
                    <button onClick={() => { stopGuided(); void saveCareer(); }} disabled={!pick.education_level || thinking}
                      className="flex items-center justify-center gap-2 rounded-2xl bg-plum py-4 text-lg font-semibold text-white">
                      {thinking ? <Spinner className="h-5 w-5" /> : <Icon name="sparkle" className="h-5 w-5 text-marigold" />}{t.showJobs}
                    </button>
                  </div>
                ) : (
                  <div className="flex w-full flex-wrap items-center gap-2 rounded-2xl bg-white px-4 py-3 ring-1 ring-line">
                    {[career.profile.education_label, career.profile.experience_label, career.profile.preference_label].filter(Boolean).map((l) => (
                      <span key={l} className="rounded-full bg-soft-pink px-3 py-1 text-sm font-semibold text-plum">{l}</span>
                    ))}
                    <button onClick={() => setEditCareer(true)} className="ml-auto text-sm font-semibold text-marigold">{t.change}</button>
                  </div>
                )}
                {career && (career.fast || []).length > 0 && (<><Section tone="gold" icon="clock" title={t.fast} /><div className="grid w-full gap-2.5 sm:grid-cols-2">{career.fast!.map(careerCard)}</div></>)}
                {career && career.govt.length > 0 && (<><Section tone="plum" icon="building" title={t.govt} /><div className="grid w-full gap-2.5">{career.govt.map(careerCard)}</div></>)}
                {career && career.private.length > 0 && (<><Section tone="leaf" icon="laptop" title={t.pvt} /><div className="grid w-full gap-2.5">{career.private.map(careerCard)}</div></>)}
                {career && career.support.length > 0 && (<><Section tone="gold" icon="tools" title={t.support} /><div className="grid w-full gap-2.5 sm:grid-cols-2">{career.support.map(careerCard)}</div></>)}
                {career && <p className="flex gap-2 text-sm text-muted"><Icon name="info" className="mt-0.5 h-4 w-4 flex-none" />{career.note}</p>}

                <div className="w-full rounded-3xl bg-plum p-5 text-white">
                  <div className="flex items-center gap-2 font-serif text-xl font-semibold"><Icon name="file" className="h-5 w-5 text-marigold" />{t.resume}</div>
                  <p className="mt-1 text-white/75">{t.resumeSub}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={() => { setResumeMode(true); voice.stopSpeaking(); startListen(); }}
                      disabled={!voice.supported && !(listenVia !== "browser" && rec.supported)}
                      className={`flex items-center gap-2 rounded-full px-5 py-3 font-semibold ${resumeMode && isListening ? "bg-[#b8334a]" : "bg-marigold"} text-white`}>
                      <Icon name="mic" className="h-5 w-5" />{resumeMode && isListening ? t.listening : t.resume}
                    </button>
                    <button onClick={() => buildResume()} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 font-semibold text-white ring-1 ring-white/20">
                      {thinking ? <Spinner className="h-5 w-5" /> : <Icon name="printer" className="h-5 w-5" />}{t.makeResume}
                    </button>
                  </div>
                  {resumeMode && voice.transcript && <p className="mt-3 text-white/80">{voice.transcript}</p>}
                </div>
                {ErrorBar}
              </>
            )}
            <button onClick={() => { voice.stopSpeaking(); setStep("talk"); }} className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted"><Icon name="mic" className="h-4 w-4" />{t.tap}</button>
          </>
        )}
      </section>
    </main>
  );
}
