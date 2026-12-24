/**
 * Turns the signer's approved English into a card staff can act on.
 *
 * Rules only, no model: the same words always give the same card, and every line
 * points at the sentence it came from. Nothing passes by default:
 *   - A danger word always raises something. A plain denial lowers it to "Check",
 *     never to "No alert".
 *   - A sentence is taken apart only when all of it fits one of the patterns in
 *     UNDERSTOOD. Otherwise staff see the customer's own sentence.
 */
import type { Place } from './scenarios.ts';

export type Urgency = 'emergency' | 'urgent' | 'check' | 'routine';
/** A word list can raise an alert. It cannot declare a message safe, so nothing is called "routine" on screen. */
export const URGENCY_LABEL: Record<Urgency, string> = { emergency: 'Emergency', urgent: 'Urgent', check: 'Check', routine: 'No alert' };

export interface Detail {
  label: string;
  value: string;
  /** Index into `sentences`. */
  from: number;
  /** Names, numbers, medicines and denials: one wrong word changes the outcome. */
  critical: boolean;
}

export interface Intake {
  place: Place;
  sentences: string[];
  intent: { id: string; label: string };
  urgency: { level: Urgency; reason: string; from: number | null };
  details: Detail[];
  /** What the signer has not said yet, as questions staff can send. */
  ask: string[];
  checklist: string[];
}

const EMERGENCY: [RegExp, string][] = [
  [/\bchest\b[^.,;!?]{0,40}?\b(?:pains?|pressure|tight(?:ness)?|hurts?|hurting|aches?|squeez\w*|burn\w*)\b|\b(?:pains?|pressure|tight(?:ness)?|hurts?)\b[^.,;!?]{0,20}?\bchest\b/i, 'chest pain or tightness'],
  [/\b(?:can ?not|can't|cant|unable|not able|trouble|difficult\w*|hard|struggl\w*|problems?|short\w*|stopped)\b[^.,;!?]{0,25}?\bbreath\w*|\bbreath\w*\b[^.,;!?]{0,12}?\b(?:hard|difficult|trouble|problems?|short|stopped)\b|(?:\bnot|n'?t) breathing\b|\bnot think (?:I|he|she) can breathe\b|\bchoking\b/i, 'trouble breathing'],
  [/\b(?:throat|tongue|face|lips?|mouth)\b(?:\s+\w+){0,2}\s+(?:closing|swelling|swollen)\b|\b(?:swelling|swollen)\b(?:\s+\w+){0,2}\s+(?:throat|tongue|face|lips?|mouth)\b|\banaphyla\w*/i, 'swelling of the face or throat'],
  [/\b(?:overdos(?:e|ed|es|ing)|(?:took|taken|taking|take) too many)\b/i, 'possible overdose'],
  [/\b(?:strokes?|seizures?|heart attacks?|unconscious|pass(?:ed|es|ing)? out|faint(?:ed|ing))\b/i, 'medical emergency'],
  [/\bbleeding (?:a lot|badly|heavily)\b|\b(?:heavy|severe) bleeding\b/i, 'heavy bleeding'],
  [/\b(?:face|arm|leg|side)\b(?:\s+\w+){0,3}\s+(?:numb|droop\w*|paraly[sz]ed)\b|\bnumb(?:ness)? (?:in|on) (?:my|one|the)\b|\b(?:face|arm|leg|side)\b (?:is not|isn'?t|will not|won'?t|does not|doesn'?t) (?:moving|move|working|work)\b|\b(?:can ?not|can't|cant) (?:move|feel) (?:my|one)\b|\bslurred\b/i, 'possible stroke signs'],
  [/\blost my (?:child|kids?|son|daughter|baby)\b|\b(?:child|kids?|son|daughter|baby|boy|girl|wife|husband|mother|father|mom|dad)\b (?:is|are|has gone|have gone|went) (?:missing|lost)\b|\b(?:can ?not|can't|cant) find my (?:child|kids?|son|daughter|baby|wife|husband|mother|father|mom|dad)\b(?!'s)/i, 'a person is missing'],
  [/\b(?:kill|hurt) myself\b|\bsuicid\w*/i, 'risk of self-harm'],
  [/\b(?:call 911|ambulance|emergency)\b/i, 'asked for emergency help'],
  [/\b(?:attacked|being followed|has a (?:gun|knife))\b/i, 'personal danger'],
];

const BLEEDING: [RegExp, string] = [/\bbleed\w*/i, 'bleeding in pregnancy'];

const LOW_SUPPLY: [RegExp, string] = [/(?<!\d[.,/-])(?<!\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and)[ -])\b(?:no|zero|one|two|three|[0-3]) (?:\w+ )?(?:pills?|tablets?|doses?)(?: left)?\b|\b(?:ran|run|running) out\b|\blast (?:pill|dose)\b|(?:\bno|(?:\bnot|n't) have(?: any| enough| more| my)?) (?:\w+ )?(?:pills?|tablets?|doses?|insulin|medicines?|medications?)\b(?! allerg)/i, 'medicine is about to run out'];

const URGENT: [RegExp, string][] = [
  [/\b(?:in|at|to) the (?:hospital|emergency room|ER)\b/i, 'someone is in the hospital'],
  [/\b(?:getting|got) worse\b|\bsevere\b|\bhigh fever\b/i, 'symptom is severe or getting worse'],
  [/\b(?:rash|hives|side effects?|(?:bad|allergic) reaction)\b/i, 'possible reaction'],
  [/\blost my (?:medication|medicine|pills|insulin)\b/i, 'medicine is lost'],
  [/\b(?:right now|immediately|urgent(?:ly)?|as soon as possible|asap|tonight)\b/i, 'needed soon'],
];

const MEDICINES =
  'acetaminophen albuterol alprazolam amlodipine amoxicillin aspirin atorvastatin azithromycin benadryl bupropion cetirizine citalopram clonazepam clopidogrel duloxetine eliquis epinephrine epipen escitalopram fluoxetine furosemide gabapentin hydrochlorothiazide hydrocodone ibuprofen insulin levothyroxine lisinopril loratadine losartan meloxicam metformin metoprolol montelukast naproxen omeprazole oxycodone pantoprazole penicillin prednisone rosuvastatin semaglutide sertraline simvastatin tamsulosin tramadol trazodone tylenol warfarin xarelto zoloft'.split(' ');
const M = `(?:${MEDICINES.join('|')})`;
const S = '(?:fever|cough|rash|hives|dizzy|dizziness|nausea|vomiting|headache|migraine|sore throat|diarrhea|swelling|(?:stomach|back|ear|tooth|knee|neck|shoulder) ?(?:pain|ache))';
const DIGITS = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const DOSE = `${DIGITS} ?(?:mg|milligrams?|mcg|micrograms?|ml|milliliters?|units?)`;
const NUMBER = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)';
const DURATION = `(?:about |over )?${NUMBER} (?:hours?|days?|weeks?|months?|years?)|yesterday|last (?:night|week|month)`;
const TIME = '\\d{1,2}(?::\\d{2})?(?: ?[ap]\\.?m\\.?)?';
const DATE = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) \\d{1,2}(?:,? \\d{4})?|\\d{1,4}[/-]\\d{1,2}[/-]\\d{1,4}';
const PROPER = "\\p{L}[\\p{L}'-]*(?: \\p{L}[\\p{L}'-]*){0,3}";
const listOf = (item: string) => `${item}(?:(?:, and|,| and) ${item})*`;

const NEGATION = /\b(?:no|not|none|nothing|never|without|cannot|unable|stop(?:ped|ping)?|quit|used to|instead|wrong|except)\b|n't\b|\b(?:dont|cant|wont|didnt|doesnt|isnt)\b/i;

const whole = (pattern: string) =>
  new RegExp(`^(?:(?:hi|hello|yes|ok|okay|and|also|so|please),? ){0,2}(?:${pattern})(?:,? (?:please|thanks|thank you|today|now))?[.!]*$`, 'iu');

const HOW_OFTEN = '(?: (?:daily|every (?:day|morning|night)|(?:once|twice|three times) (?:a|per) day|in the morning|at night))?';
/**
 * Every sentence the card may take apart. Each pattern covers the whole sentence,
 * so there are no leftover words that could change the meaning: "1,000 mg" cannot
 * be read as "000 mg", and "I do not want to go to Boston" fits nothing here.
 */
const UNDERSTOOD = [
  `I (?:also |still )?(?:take|use|need|want|(?:am|'m) (?:taking|using|on))(?: (?:some|more|a refill of|a refill for|to refill|to pick up|to get|to take))?(?: my)? (?:(?<dose>${DOSE})(?: of)?(?: my)? (?<medicine>${M})|(?<medicine2>${M}),? (?<dose2>${DOSE})|(?<medicine3>${listOf(M)}))(?: (?:pills?|tablets?|prescription|refill))?${HOW_OFTEN}`,
  `I (?:have|feel|(?:have|'ve) had|am|'m)(?: an?)?(?: (?:bad|high|very|really))? (?<symptom>${listOf(`(?:an? )?${S}`)})(?: (?:for|since) (?<long>${DURATION}))?`,
  `My (?:chest|head|throat|stomach|back|arm|leg|face|ear|tooth|knee|neck|shoulder) (?:has (?:felt|been) (?:tight|sore|swollen|numb|painful)|has hurt|hurts|aches)(?: (?:for|since) (?<long2>${DURATION}))?`,
  `I (?:only )?have (?:only )?(?<supply>(?:no|zero|${NUMBER}) (?:more )?(?:pills?|tablets?|doses?) left)`,
  `My name is (?<name>${PROPER})`,
  `(?:My (?:birthday|birth date|date of birth) is|I was born(?: on)?) (?<born>${DATE})`,
  `(?:I have an|My) appointment(?: is)?(?: (?:today|tomorrow))?(?: at (?<time>${TIME}))?(?: with (?<doctor>Dr\\.? \\p{L}[\\p{L}'-]*))?`,
  `I(?: am|'m) here to see (?<doctor2>Dr\\.? \\p{L}[\\p{L}'-]*)`,
  `(?:(?:My|The) )?pain(?: level)? is (?:an? |about )?(?<pain>(?:10|\\d)(?: out of |/)10)`,
  `My (?:train|bus) to (?<place>${PROPER}) (?:was|is) (?:canceled|cancelled|delayed|late)`,
  `I (?:missed|need|want) (?:my|the|an?) (?:train|bus|ticket) to (?<place2>${PROPER})`,
  `I (?:(?:need|want) to (?:go|get)|(?:am|'m) going) to (?<place3>${PROPER})`,
  `(?:(?:you can|can you|could you) )?(?<contact>text|e-?mail) me(?: (?:when|once|as soon as) (?:it|my \\w+|the \\w+) (?:is|are) (?:ready|here|done))?`,
  // Nothing to list, and nothing that could take a denial back.
  `I(?: am|'m) (?:deaf|hard of hearing|pregnant)|thank you|thanks|I need (?:a refill|help|an appointment|a checkup)|I (?:need|want) an? (?:ASL )?interpreter(?: for (?:the|my) visit)?`,
].map(whole);

const LABEL: Record<string, string> = {
  medicine: 'Medicine', dose: 'Dose', symptom: 'Symptom', long: 'How long', supply: 'Supply left', name: 'Name', born: 'Date of birth',
  time: 'Time', doctor: 'Appointment with', pain: 'Pain level', place: 'Going to', contact: 'Contact by',
};

/** The facts in a sentence, or null when any part of it is not understood. */
function read(sentence: string): [string, string][] | null {
  if (sentence.length > 200) return null;
  for (const pattern of UNDERSTOOD) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const facts = Object.entries(match.groups ?? {}).filter((entry): entry is [string, string] => Boolean(entry[1])).map(([group, value]) => [group.replace(/\d$/, ''), value] as const);
    // "My name is Ana and I need help" is not a name.
    if (facts.some(([group, value]) => (group === 'name' || group === 'place') && !value.split(' ').every((word) => /^\p{Lu}/u.test(word)))) return null;
    return facts.flatMap(([group, value]) => {
      const values = group === 'medicine' || group === 'symptom' ? value.split(/, and |, | and /i).map((item) => item.replace(/^an? /i, '')) : [value];
      return values.map((item): [string, string] => [LABEL[group]!, group === 'contact' ? (/text/i.test(item) ? 'Text message' : 'Email') : item]);
    });
  }
  return null;
}

/** Things a customer can plainly say no to. */
const DENIABLE = `(?:any |an? )?(?:chest (?:pains?|pressure|tightness)|(?:trouble|difficulty|problems?) breathing|seizures?|(?:heavy )?bleeding|high fever|side effects?|(?:bad |allergic )?reactions?|${S})`;
const DENIAL = whole(`(?:I (?:do not|don't|dont) have|I have no|I(?: am|'m) not having|No) ${DENIABLE}(?:,? or ${DENIABLE})*(?: (?:right now|at all))?`);
const isDenial = (sentence: string) => sentence.length <= 200 && DENIAL.test(sentence);

/** Shown word for word when it is not understood: one wrong word here changes the outcome. */
const QUOTED = new RegExp(`\\b(?:${M}|${S}|pills?|tablets?|doses?|my name is|(?:text|e-?mail|call) me)\\b|\\d|${NEGATION.source}`, 'i');
/** Beyond this a sentence is scanned for danger and left in the message above the card. */
const MAX_SENTENCE = 1000;
const quote = (sentence: string) => sentence.replace(/[.!]+$/, '');

/** An allergy is shortened only when the sentence says nothing else. */
const ONLY_ALLERGY = /^(?:(?:and|also)\s+)?I(?:'m| am)(?: also| very| severely)* allergic to ((?:(?!\b(?:I|but|not|no|nothing|anything|except|also|take|took|need)\b)[^;.!?])+)[.!]?$/i;
const NO_ALLERGY = new RegExp(`^(?:(?:I have no|I do not have|I don't have|I dont have|no)(?: any)?(?: known)?(?: (?:drug|food|medicine|medication|${M}))? allerg(?:y|ies)|I(?:'m| am) not allergic to (?:anything|any (?:medicines?|medications?|drugs?|foods?)|${listOf(M)}))[.!]?$`, 'i');

/** Phones type curly apostrophes and hidden characters. The rules, and staff, see plain ones. */
export const plain = (text: string): string =>
  text.replace(/[\u2018\u2019\u201B\u02BC\u02B9\u2032\uFF07\u00B4`]/g, "'").replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\p{Cf}/gu, '').replace(/[^\S\n]+/g, ' ');

export const splitSentences = (text: string): string[] =>
  text
    .replace(/\b(Dr|Mr|Mrs|Ms|St)\.\s+(?=[A-Z])/g, '$1.\uE000')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.replaceAll('\uE000', ' ').trim())
    .filter(Boolean);

type Intent = { id: string; label: string; match: RegExp; /** A sentence with a "not" in it sets the request only when this fits. */ despiteNot?: RegExp; ask: [string, RegExp][]; checklist: string[] };

const NAME: [string, RegExp] = ['What is your full name?', /\bmy name is\b/i];
const DOB: [string, RegExp] = ['What is your date of birth?', /\b(?:born|birthday|date of birth)\b/i];

const INTENTS: Record<Place, Intent[]> = {
  pharmacy: [
    { id: 'reaction', label: 'Reaction or side effect', match: /\b(?:reaction|side effects?|rash|hives)\b/i, ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Get the pharmacist now', 'Ask which medicine and when it was taken'] },
    { id: 'refill', label: 'Prescription refill', match: /\b(?:refill|running out|ran out|pills? left|more (?:pills|medicine|medication)|(?:no|zero) (?:more )?pills)\b/i, despiteNot: LOW_SUPPLY[0], ask: [NAME, DOB, ['How many milligrams is it?', new RegExp(DOSE, 'i')]], checklist: ['Find the prescription and refills left', 'Show the pickup time in writing'] },
    { id: 'pickup', label: 'Prescription pickup', match: /\b(?:pick ?up|picking up|ready)\b/i, ask: [NAME, DOB], checklist: ['Find the order', 'Show the price in writing'] },
    { id: 'cost', label: 'Cost or insurance', match: /\b(?:cost|price|insurance|copay|expensive|pay)\b/i, ask: [['Can you show me your insurance card?', /\binsurance card\b/i]], checklist: ['Show the price in writing', 'Check for a cheaper generic'] },
    { id: 'medicine-question', label: 'Question about a medicine', match: /\b(?:how (?:many|often|much)|take (?:it|this)|safe|(?:take|mix)\b.{0,80}?\btogether|with food)\b/i, ask: [['Which medicine is it?', new RegExp(`\\b${M}\\b`, 'i')]], checklist: ['Get the pharmacist', 'Write the instructions down'] },
  ],
  clinic: [
    { id: 'check-in', label: 'Check in for an appointment', match: /\b(?:appointment|check(?:ing)? in|here to see)\b/i, ask: [NAME, DOB], checklist: ['Find the appointment', 'Agree how to get their attention: do not call out the name'] },
    { id: 'symptom', label: 'New symptom', match: /\b(?:pain|hurts?|sick|fever|dizzy|rash|bleeding|breathe|breathing|cough|tight)\b/i, despiteNot: /\b(?:can ?not|can't|cant) breathe\b/i, ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Tell a nurse about the symptom'] },
    { id: 'results', label: 'Test results', match: /\b(?:results?|blood test|x-?ray|scan)\b/i, ask: [NAME, DOB], checklist: ['Check whether results are released', 'Offer printed results'] },
    { id: 'reschedule', label: 'Change an appointment', match: /\b(?:reschedule|cancel|change my|another (?:day|time))\b/i, ask: [['Which day is best for you?', /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i]], checklist: ['Offer two times in writing', 'Book the interpreter for the new time'] },
  ],
  transit: [
    { id: 'disruption', label: 'Canceled, delayed or missed trip', match: /\b(?:cancel\w*|delay\w*|missed|late|announcement)\b/i, ask: [['Can you show me your ticket?', /\bticket\b/i]], checklist: ['Find the next connection', 'Write down the platform and time', 'Warn them in person if it changes: announcements are audio only'] },
    { id: 'directions', label: 'Finding the way', match: /\b(?:where|which (?:platform|track|gate|bus|train)|how do I get)\b/i, ask: [['Where do you want to go?', /\bto [A-Z]/]], checklist: ['Walk them there or draw the way'] },
    { id: 'lost', label: 'Lost item or person', match: /\b(?:lost|missing|left my|forgot|stolen)\b/i, ask: [['What does it look like?', /\b(?:black|blue|red|green|white|brown|small|big)\b/i]], checklist: ['File a lost report', 'Take a text or email contact, not a phone number to call'] },
    { id: 'ticket', label: 'Tickets and fares', match: /\b(?:ticket|fare|pass|refund)\b/i, ask: [['Where do you want to go?', /\bto [A-Z]/]], checklist: ['Show the price in writing'] },
  ],
};

const GENERAL: Omit<Intent, 'match'> = {
  id: 'general',
  label: 'General request',
  ask: [['What do you need today?', /$^/]],
  checklist: ['Read the message in full', 'Reply in writing or with signs'],
};

/** Where the answer to one of the questions above belongs on the card. */
const ANSWER_LABEL: Partial<Record<string, string>> = {
  'What is your full name?': 'Name',
  'What is your date of birth?': 'Date of birth',
  'How many milligrams is it?': 'Dose',
  'When did it start?': 'Started',
  'Which medicine is it?': 'Medicine',
  'Which day is best for you?': 'Preferred day',
  'Where do you want to go?': 'Going to',
  'What does it look like?': 'Description',
};

/**
 * @param text everything the signer has approved so far, one message per line
 * @param answers staff questions with the signer's reply, word for word
 */
export function buildIntake(text: string, place: Place, answers: { question: string; answer: string }[] = []): Intake {
  const message = plain(text);
  const sentences = splitSentences(message);
  const facts = sentences.map(read);
  const details: Detail[] = [];
  const add = (label: string, value: string, from: number, critical = true) => {
    if (!details.some((d) => d.label === label && d.value.toLowerCase() === value.toLowerCase())) {
      details.push({ label, value, from, critical });
    }
  };

  // "I do not have chest pain. This morning it started." A denial counts only when what follows is understood.
  const denied = sentences.map((sentence, index) =>
    isDenial(sentence) && (index + 1 === sentences.length || facts[index + 1] !== null || isDenial(sentences[index + 1]!)));
  const find = (rules: [RegExp, string][], level: Urgency, among: (from: number) => boolean): Intake['urgency'] | null => {
    for (const [from, sentence] of sentences.entries()) {
      const rule = among(from) && rules.find(([pattern]) => pattern.test(sentence));
      if (rule) return { level, reason: rule[1], from };
    }
    return null;
  };
  const emergencies = /\bpregnan/i.test(message) ? [...EMERGENCY, BLEEDING] : EMERGENCY;
  const urgency: Intake['urgency'] =
    find(emergencies, 'emergency', (from) => !denied[from]) ??
    find([LOW_SUPPLY], 'urgent', () => true) ??
    find(URGENT, 'urgent', (from) => !denied[from]) ??
    find([...emergencies, ...URGENT].map(([pattern]) => [pattern, 'The customer says no to a danger word. Read their sentence below.']), 'check', () => true) ??
    { level: 'routine', reason: 'No danger words found. Please read the message.', from: null };

  const filed = answers.flatMap(({ question, answer }) => {
    const label = ANSWER_LABEL[question];
    const said = splitSentences(plain(answer));
    const from = sentences.indexOf(said[0] ?? '');
    if (!label || from < 0 || ((label === 'Date of birth' || label === 'Dose') && !/\d/.test(answer))) return [];
    return facts[from]?.some(([known]) => known === label) ? [] : [{ label, value: quote(said.join(' ')), from, only: said.length === 1 }];
  });

  /** The sentence behind the alert, and one that may take a denial back, are always shown. */
  const mustShow = (from: number) => from === urgency.from || (from > 0 && isDenial(sentences[from - 1]!) && !denied[from - 1]);
  sentences.forEach((sentence, from) => {
    if (/\ballerg/i.test(sentence)) {
      if (NO_ALLERGY.test(sentence)) add('Customer says', quote(sentence), from);
      else add('Allergy', ONLY_ALLERGY.exec(sentence)?.[1]?.trim() ?? quote(sentence), from);
    } else if (facts[from]) {
      for (const [label, value] of facts[from]) add(label, value, from, label !== 'Contact by');
    } else if (sentence.length <= MAX_SENTENCE && (QUOTED.test(sentence) || mustShow(from)) && !filed.some((answer) => answer.only && answer.from === from)) {
      add('Customer says', quote(sentence), from);
    }
    // Getting an interpreter nobody wanted costs little. Missing a request costs a lot.
    if (/\binterpreter\b/i.test(sentence) && !/\b(?:do not|don't|dont) (?:need|want) (?:an? |the )?(?:ASL )?interpreter\b|\bno interpreter (?:needed|please)\b/i.test(sentence)) {
      add('Asked for', 'ASL interpreter', from, false);
    }
  });
  for (const { label, value, from } of filed) add(label, value, from);

  const asked = (rule: Intent, sentence: string) => rule.match.test(sentence) && (!NEGATION.test(sentence) || Boolean(rule.despiteNot?.test(sentence)));
  const intent = INTENTS[place].find((rule) => sentences.some((sentence) => asked(rule, sentence))) ?? GENERAL;
  const checklist = [...intent.checklist];
  const has = (label: string) => details.find((detail) => detail.label === label);
  for (const detail of details) if (detail.label === 'Allergy') checklist.unshift(`Check the allergy: ${detail.value}`);
  if (has('Asked for')) checklist.unshift('Get a qualified ASL interpreter, in person or by video');
  const contact = has('Contact by');
  if (contact) checklist.push(`Send updates by ${contact.value.toLowerCase()}, not by phone call`);
  if (urgency.level === 'emergency') checklist.unshift('Get medical or emergency help now');

  return {
    place,
    sentences,
    intent: { id: intent.id, label: intent.label },
    urgency,
    details,
    ask: intent.ask
      .filter(([question, known]) => !known.test(message) && !answers.some((item) => item.question === question))
      .map(([question]) => question),
    checklist,
  };
}

const CHECK_TWICE = `\\b${M}\\b|\\b${S}\\b|[.,]?[\\d½¼¾](?:[\\d½¼¾.,/:-]*[\\d½¼¾])?(?: ?(?:mg|milligrams?|mcg|micrograms?|ml|milliliters?|units?)\\b)?|\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)\\b|\\b\\w+n't\\b|${NEGATION.source}`;

/** A line cut so that every odd part is one to check twice: medicines, symptoms, numbers, names, denials. */
export function criticalParts(text: string): string[] {
  const line = plain(text);
  const names = splitSentences(line).flatMap((sentence) => read(sentence) ?? [])
    .filter(([label]) => label === 'Name' || label === 'Appointment with' || label === 'Going to')
    .map(([, value]) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return line.split(new RegExp(`(${[...names, CHECK_TWICE].join('|')})`, 'i'));
}

/** Problems that make a reply harder to read for someone whose first language is ASL. */
export function checkReply(reply: string): string[] {
  const text = plain(reply);
  const notes: string[] = [];
  if (splitSentences(text).some((sentence) => sentence.split(/\s+/).length > 14)) {
    notes.push('Long sentence. Split it in two.');
  }
  if (/\b(?:call (?:us|me|you|the|your)|give (?:us|me) a call|phone (?:us|me)|listen for|you(?:'ll| will) hear|call (?:out )?your name)\b/i.test(text)) {
    notes.push('This relies on hearing. Offer a text, an email or a wave.');
  }
  const jargon = /\b(?:formulary|prior authorization|contraindicat\w*|co-?insurance|deductible|triage|prn|b\.?i\.?d\.?|npo|adverse|hang tight|touch base|bear with me|in a jiffy)\b/i.exec(text);
  if (jargon) notes.push(`"${jargon[0]}" may be unclear. Use a plain word.`);
  return notes;
}
