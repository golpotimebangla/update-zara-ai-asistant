export type VoiceUiCommand = 'open-textbox' | 'hide-textbox' | 'open-conference';

const OPEN_TEXTBOX_RE =
  /(?:text[\s-]*box|textbox|type[\s-]*box|input[\s-]*box|টেক্সট\s*বক্স|টেক্সটবক্স|লেখার\s*বক্স|টাইপ\s*বক্স).{0,24}(?:open|show|khol|khul|dao|daw|enable|খোল|খুল|ওপেন|দেখাও|দাও|চালু)|(?:open|show|khol|khul|enable|খোল|খুল|ওপেন|দেখাও|চালু).{0,24}(?:text[\s-]*box|textbox|type[\s-]*box|input[\s-]*box|টেক্সট\s*বক্স|টেক্সটবক্স|লেখার\s*বক্স)|(?:^|\s)(?:টাইপ\s*করতে\s*চাই|টাইপ\s*করব|লিখে\s*পাঠাতে\s*চাই|text\s*box\s*open\s*k?ro)(?:\s|$)/i;

const HIDE_TEXTBOX_RE =
  /(?:text[\s-]*box|textbox|type[\s-]*box|input[\s-]*box|টেক্সট\s*বক্স|টেক্সটবক্স|লেখার\s*বক্স|টাইপ\s*বক্স).{0,24}(?:hide|close|off|bondho|bandho|bondo|lukao|sorao|লুকা|হাইড|বন্ধ|ক্লোজ|সরাও)|(?:hide|close|bondho|bandho|bondo|লুকা|হাইড|বন্ধ|ক্লোজ).{0,24}(?:text[\s-]*box|textbox|type[\s-]*box|input[\s-]*box|টেক্সট\s*বক্স|টেক্সটবক্স|লেখার\s*বক্স)/i;

const OPEN_CONFERENCE_RE =
  /(?:conference(?:\s*room)?|কনফারেন্স(?:\s*রুম)?|team\s*meeting|টিম\s*মিটিং|সকল\s*এজেন্ট(?:কে)?\s*কনফারেন্স|সব\s*এজেন্ট(?:কে)?\s*কনফারেন্স).{0,32}(?:open|start|launch|khol|khul|koro|kro|kor|dao|daw|jao|jaw|add|dak|dako|chalu|খোল|খুল|ওপেন|শুরু|যাও|করো|কর|ডাকো|ডাক|অ্যাড|চালু|দেখাও|আনো|করতে)|(?:open|start|launch|khol|khul|show|go\s*to|খোল|খুল|ওপেন|শুরু|চালু|দেখাও).{0,24}(?:conference(?:\s*room)?|কনফারেন্স(?:\s*রুম)?|team\s*meeting|টিম\s*মিটিং)|^(?:conference|কনফারেন্স)(?:\s+(?:open|start|koro|kro|kholo|ওপেন|খোলো|শুরু))?$/i;

const CONFERENCE_TASK_GUARD_RE = /(?:assign|দায়িত্ব|কাজ\s*দাও|task\s*dao|close|end|bondho|বন্ধ)/i;

export function detectVoiceUiCommand(transcript: string): VoiceUiCommand | null {
  const clean = transcript.trim();
  if (!clean || clean.length > 95) return null;
  if (HIDE_TEXTBOX_RE.test(clean)) return 'hide-textbox';
  if (OPEN_TEXTBOX_RE.test(clean)) return 'open-textbox';
  if (OPEN_CONFERENCE_RE.test(clean) && !CONFERENCE_TASK_GUARD_RE.test(clean)) {
    return 'open-conference';
  }
  return null;
}
