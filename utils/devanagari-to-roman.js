/**
 * Turns Devanagari Hindi into casual Roman Hinglish spelling
 * ("आप कैसे हैं?" -> "aap kaise hain?"). Runs fully offline.
 * It applies Hindi schwa deletion so "करना" becomes "karna", not "karanaa".
 */
const CONSONANTS = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
  "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "d", "ढ़": "rh", "फ़": "f", "य़": "y"
};
const NUKTA_BASE = { "क": "क़", "ख": "ख़", "ग": "ग़", "ज": "ज़", "ड": "ड़", "ढ": "ढ़", "फ": "फ़", "य": "य़" };
const VOWELS = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ॲ": "e"
};
const MATRAS = {
  "ा": "aa", "ि": "i", "ी": "i", "ु": "u", "ू": "oo", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e"
};
const VIRAMA = "्";
const NUKTA = "़";
const NASAL = new Set(["ं", "ँ"]);
const DIGITS = "०१२३४५६७८९";
// Common words whose everyday Hinglish spelling the rules can't guess.
const COMMON = {
  "में": "mein", "मैं": "main", "नहीं": "nahi", "हूँ": "hoon", "हूं": "hoon",
  "यह": "ye", "वह": "wo", "ये": "ye", "वो": "wo", "हम": "hum", "इस": "iss", "उस": "uss",
  "इसलिए": "isliye", "क्यों": "kyun", "क्योंकि": "kyunki", "हमें": "hume", "हमारा": "humara", "हमारी": "humari",
  "हमारे": "humare", "अपना": "apna", "अपनी": "apni", "अपने": "apne", "कृपया": "please", "उपयोग": "use",
  "महत्वपूर्ण": "important", "जानकारी": "jaankari", "समझते": "samajhte", "कंपनी": "company", "ज़िंदगी": "zindagi", "जिंदगी": "zindagi",
  "और": "aur", "लिए": "liye", "किए": "kiye", "गए": "gaye", "दिए": "diye"
};

function parseWord(word) {
  // Each syllable: { c: consonant roman | "", v: vowel roman | null, inherent: bool, nasal, visarga }
  const units = [];
  const chars = [...word];
  for (let i = 0; i < chars.length; i += 1) {
    let ch = chars[i];
    if (chars[i + 1] === NUKTA && NUKTA_BASE[ch]) { ch = NUKTA_BASE[ch]; i += 1; }
    if (ch === "ज" && chars[i + 1] === VIRAMA && chars[i + 2] === "ञ") {
      units.push({ c: "gy", v: "a", inherent: true });
      i += 2;
      continue;
    }
    if (CONSONANTS[ch] !== undefined) {
      units.push({ c: CONSONANTS[ch], v: "a", inherent: true });
    } else if (VOWELS[ch] !== undefined) {
      units.push({ c: "", v: VOWELS[ch], inherent: false });
    } else if (MATRAS[ch] !== undefined && units.length) {
      const last = units[units.length - 1];
      last.v = MATRAS[ch];
      last.inherent = false;
    } else if (ch === VIRAMA && units.length) {
      units[units.length - 1].v = "";
      units[units.length - 1].inherent = false;
    } else if (NASAL.has(ch) && units.length) {
      units[units.length - 1].nasal = true;
    } else if (ch === "ः" && units.length) {
      units[units.length - 1].visarga = true;
    } else if (ch === NUKTA) {
      // stray nukta, ignore
    } else {
      units.push({ raw: ch });
    }
  }
  return units;
}

function deleteSchwas(units) {
  const syll = units.filter((u) => !u.raw);
  if (syll.length > 1) {
    const last = syll[syll.length - 1];
    if (last.inherent && last.c && !last.nasal) last.v = "";
  }
  // V C(a) C V  ->  V C C V, scanning right to left.
  for (let i = syll.length - 2; i >= 1; i -= 1) {
    const unit = syll[i];
    const prev = syll[i - 1];
    const next = syll[i + 1];
    if (unit.inherent && unit.c && !unit.nasal && prev.v && next.c && next.v) unit.v = "";
  }
}

function romanizeWord(word) {
  if (COMMON[word]) return COMMON[word];
  const units = parseWord(word);
  deleteSchwas(units);
  const syll = units.filter((u) => !u.raw);
  const lastSyllable = syll[syll.length - 1];
  let out = "";
  for (let i = 0; i < units.length; i += 1) {
    const u = units[i];
    if (u.raw !== undefined) { out += u.raw; continue; }
    let vowel = u.v || "";
    // Casual spelling: long vowels shorten at the end of a word ("karnaa" -> "karna").
    if (u === lastSyllable && u.c && syll.length > 1) {
      if (vowel === "aa") vowel = "a";
      if (vowel === "oo") vowel = "u";
    }
    out += u.c + vowel;
    if (u.nasal) {
      const nextC = units[i + 1]?.c || "";
      out += /^(p|b|bh|ph|m)$/.test(nextC) ? "m" : "n";
    }
    if (u.visarga) out += "h";
  }
  return out.replace(/chchh/g, "chh").replace(/chch/g, "ch");
}

export function devanagariToRoman(text = "") {
  return text
    .replace(/[०-९]/g, (d) => String(DIGITS.indexOf(d)))
    .replace(/॥|।/g, ".")
    .replace(/[\u0900-\u097F]+/g, (word) => romanizeWord(word.replace(/\u200C/g, "")));
}
