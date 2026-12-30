export type AuraChatLanguage = "auto" | "en" | "hi" | "hinglish";
export type AuraChatTheme = "light" | "dark";

export const CHAT_LANG_STORAGE_KEY = "aura-chat-lang";
export const CHAT_THEME_STORAGE_KEY = "aura-chat-theme";
export const CHAT_THEME_EVENT = "aura:chat-theme-change";

export interface ChatLanguageOption {
  id: AuraChatLanguage;
  label: string;
  shortLabel: string;
  speechLang: string;
}

export const CHAT_LANGUAGE_OPTIONS: ReadonlyArray<ChatLanguageOption> = [
  { id: "auto", label: "Auto", shortLabel: "Auto", speechLang: "en-IN" },
  { id: "en", label: "English", shortLabel: "EN", speechLang: "en-US" },
  { id: "hi", label: "हिन्दी (Hindi)", shortLabel: "हिन्दी", speechLang: "hi-IN" },
  { id: "hinglish", label: "Hinglish", shortLabel: "Hing", speechLang: "hi-IN" },
];

export function normalizeChatLanguage(raw: unknown): AuraChatLanguage {
  if (raw === "en" || raw === "hi" || raw === "hinglish" || raw === "auto") {
    return raw;
  }
  return "auto";
}

export function normalizeChatTheme(raw: unknown): AuraChatTheme {
  return raw === "dark" ? "dark" : "light";
}

export function getSpeechLocaleForLanguage(lang: AuraChatLanguage): string {
  const found = CHAT_LANGUAGE_OPTIONS.find((opt) => opt.id === lang);
  return found?.speechLang ?? "en-US";
}

export function getLanguageSystemInstruction(lang: AuraChatLanguage): string {
  switch (lang) {
    case "hi":
      return "Language rule: Always reply in clear, natural Hindi written in Devanagari script (हिन्दी). Keep code blocks, URLs, and technical identifiers in English/ASCII when appropriate.";
    case "hinglish":
      return "Language rule: Always reply in conversational Hindi written in the English/Roman alphabet (Hinglish). Do NOT use Devanagari script.";
    case "en":
      return "Language rule: Always reply in clear English.";
    case "auto":
    default:
      return "Language rule: Automatically detect the language and script the user writes in (English, Devanagari Hindi, Hinglish in Roman script, or any other language) and reply in the exact same language and script.";
  }
}

export interface ChatUiStrings {
  greeting: (name: string, fallbackGreeting: string) => string;
  emptyHeading: string;
  emptyPlaceholder: string;
  activePlaceholder: string;
  disclaimer: string;
  subtitle: string;
  placeholder: string;
  imagePlaceholder: string;
  writePlaceholder: string;
  listeningPlaceholder: string;
  send: string;
  stop: string;
  copy: string;
  copied: string;
  regenerate: string;
  exportPdf: string;
  savingPdf: string;
  listen: string;
  stopListen: string;
  sources: string;
  history: string;
  newChat: string;
  searchingWeb: string;
  checkingData: string;
  thinking: string;
  dropHint: string;
}

export function getChatUiStrings(lang: AuraChatLanguage): ChatUiStrings {
  if (lang === "hi") {
    return {
      greeting: (name) => `नमस्ते, ${name}`,
      emptyHeading: "आज हम किस विषय पर सोचें?",
      emptyPlaceholder: "आज मैं आपकी कैसे मदद कर सकता हूँ?",
      activePlaceholder: "संदेश लिखें...",
      disclaimer: "Aura एक AI है और गलतियाँ कर सकता है। कृपया उत्तरों की जाँच करें।",
      subtitle: "टास्क, आदतें, फाइनेंस, कैलेंडर, लक्ष्य और वेब से जुड़ा हुआ।",
      placeholder: "Aura से कुछ भी पूछें...",
      imagePlaceholder: "जो इमेज बनानी है उसका वर्णन करें...",
      writePlaceholder: "आप क्या लिखना या एडिट करना चाहते हैं?",
      listeningPlaceholder: "सुन रहा हूँ... बोलिए",
      send: "भेजें",
      stop: "रोकें",
      copy: "कॉपी",
      copied: "कॉपी हो गया!",
      regenerate: "दोबारा बनाएँ",
      exportPdf: "PDF",
      savingPdf: "सेव हो रहा...",
      listen: "सुनें",
      stopListen: "रोकें",
      sources: "स्रोत",
      history: "इतिहास",
      newChat: "नई चैट",
      searchingWeb: "वेब पर खोज रहा हूँ...",
      checkingData: "आपका Aura डेटा देख रहा हूँ...",
      thinking: "सोच रहा हूँ...",
      dropHint: "अटैच करने के लिए इमेज या PDF यहाँ छोड़ें",
    };
  }

  if (lang === "hinglish") {
    return {
      greeting: (name) => `Namaste, ${name}!`,
      emptyHeading: "Aaj hum kis cheez pe sochein?",
      emptyPlaceholder: "Aaj main aapki kaise help kar sakta hoon?",
      activePlaceholder: "Message likhein...",
      disclaimer: "Aura AI hai aur galtiyan kar sakta hai. Kripya responses check karein.",
      subtitle: "Tasks, habits, finances, calendar, goals aur web se connected.",
      placeholder: "Aura se kuch bhi poochein...",
      imagePlaceholder: "Jo image banani hai uska description likhein...",
      writePlaceholder: "Kya likhna ya edit karna hai?",
      listeningPlaceholder: "Sun raha hoon... boliye",
      send: "Bhejein",
      stop: "Rokein",
      copy: "Copy",
      copied: "Copied!",
      regenerate: "Dobara banayein",
      exportPdf: "PDF",
      savingPdf: "Saving…",
      listen: "Sunein",
      stopListen: "Rokein",
      sources: "Sources",
      history: "History",
      newChat: "Nayi chat",
      searchingWeb: "Web par search kar raha hoon...",
      checkingData: "Aapka Aura data check kar raha hoon...",
      thinking: "Soch raha hoon...",
      dropHint: "Attach karne ke liye images ya PDFs yahan drop karein",
    };
  }

  return {
    greeting: (_name, fallback) => fallback,
    emptyHeading: "What shall we think through?",
    emptyPlaceholder: "How can I help you today?",
    activePlaceholder: "Write a message...",
    disclaimer: "Aura is AI and can make mistakes. Please double-check responses.",
    subtitle: "Full workspace access across tasks, habits, finances, calendar, goals, and resources.",
    placeholder: "Ask Aura anything...",
    imagePlaceholder: "Describe the image you want to create...",
    writePlaceholder: "What would you like to write or edit?",
    listeningPlaceholder: "Listening... speak now",
    send: "Send message",
    stop: "Stop",
    copy: "Copy",
    copied: "Copied!",
    regenerate: "Regenerate",
    exportPdf: "PDF",
    savingPdf: "Saving…",
    listen: "Listen",
    stopListen: "Stop",
    sources: "Sources",
    history: "History",
    newChat: "New chat",
    searchingWeb: "Searching the web...",
    checkingData: "Checking your Aura data...",
    thinking: "Thinking...",
    dropHint: "Drop images or PDFs to attach",
  };
}
