/**
 * Turns the signer's approved English into a card staff can act on.
 *
 * Rules only, no model: the same words always give the same card, and every line
 * points at the sentence it came from. Nothing passes by default:
 *   - A danger word always raises something. A plain denial lowers it to "Check",
 *     never to "No alert".
 *   - A sentence is taken apart only when all of it fits one of the patterns in
 *     UNDERSTOOD, and nothing said or asked later could take it back.
 *   - Every other sentence is on the card in the customer's own words.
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
  [/\bchest\b[^.;!?]{0,40}?\b(?:pains?|pressure|tight(?:ness)?|hurts?|hurting|aches?|squeez\w*|burn\w*)\b|\b(?:pains?|pressure|tight(?:ness)?|hurts?)\b[^.;!?]{0,40}?\bchest\b/i, 'chest pain or tightness'],
  [/\b(?:can ?not|can't|cant|unable|not able|trouble|difficult\w*|hard|struggl\w*|problems?|short\w*|stopped)\b[^.,;!?]{0,25}?\bbreath\w*|\bbreath\w*\b[^.,;!?]{0,12}?\b(?:hard|difficult|trouble|problems?|short|stopped)\b|(?:\bnot|n'?t) breathing\b|\bnot think (?:I|he|she) can breathe\b|\bchoking\b/i, 'trouble breathing'],
  [/\b(?:throat|tongue|face|lips?|mouth)\b(?:\s+\w+){0,2}\s+(?:closing|swelling|swollen)\b|\b(?:swelling|swollen)\b(?:\s+\w+){0,2}\s+(?:throat|tongue|face|lips?|mouth)\b|\banaphyla\w*/i, 'swelling of the face or throat'],
  [/\b(?:overdos(?:e|ed|es|ing)|(?:took|taken|taking|take) too many)\b/i, 'possible overdose'],
  [/\b(?:strokes?|seizures?|heart attacks?|unconscious|pass(?:ed|es|ing)? out|faint(?:ed|ing))\b/i, 'medical emergency'],
  [/\bbleeding (?:a lot|badly|heavily)\b|\b(?:heavy|severe) bleeding\b/i, 'heavy bleeding'],
  [/\b(?:face|arm|leg|side)\b(?:\s+\w+){0,3}\s+(?:numb|droop\w*|paraly[sz]ed)\b|\bnumb(?:ness)? (?:in|on) (?:my|one|the)\b|\b(?:face|arm|leg|side)\b (?:is not|isn'?t|will not|won'?t|does not|doesn'?t) (?:moving|move|working|work)\b|\b(?:can ?not|can't|cant) (?:move|feel) (?:my|one)\b|\bslurred\b/i, 'possible stroke signs'],
  [/\blost my (?:child|kids?|son|daughter|baby)\b|\b(?:child|kids?|son|daughter|baby|boy|girl|wife|husband|mother|father|mom|dad)\b (?:is|are|has gone|have gone|went)(?: not|n't)? (?:missing|lost)\b|\b(?:can ?not|can't|cant) find my (?:child|kids?|son|daughter|baby|wife|husband|mother|father|mom|dad)\b(?!'s)/i, 'a person is missing'],
  [/\b(?:kill|hurt) myself\b|\bwant to die\b|\bsuicid\w*/i, 'risk of self-harm'],
  [/\b(?:call 911|ambulance|emergency)\b/i, 'asked for emergency help'],
  [/\b(?:attacked|being followed|has a (?:gun|knife))\b/i, 'personal danger'],
];

const BLEEDING: [RegExp, string] = [/\bbleed\w*/i, 'bleeding in pregnancy'];

const LOW_SUPPLY: [RegExp, string] = [/(?<!\d[.,/-])(?<!\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and)[ -])\b(?:no|zero|one|two|three|[0-3]) (?:\w+ )?(?:pills?|tablets?|doses?)(?: left)?\b|\b(?:ran|run|running) out\b|\blast (?:pill|dose)\b|(?:\bno|(?:\bnot|n't) have(?: any| enough| more| my)?) (?:\w+ )?(?:pills?|tablets?|doses?|insulin|medicines?|medications?)\b(?! allerg)/i, 'medicine is about to run out'];

const URGENT: [RegExp, string][] = [
  [/\b(?:in|at|to) the (?:hospital|emergency room|ER)\b/i, 'someone is in the hospital'],
  [/\b(?:getting|got) worse\b|\bsevere\b|\bhigh fever\b/i, 'symptom is severe or getting worse'],
  [/\b(?:rash|hives|side effects?|(?:bad|allergic) reaction)\b/i, 'possible reaction'],
  [/\bbleed(?:s|ing)?\b/i, 'bleeding'],
  [/\blost my (?:medication|medicine|pills|insulin)\b/i, 'medicine is lost'],
  [/\b(?:right now|immediately|urgent(?:ly)?|as soon as possible|asap|tonight)\b/i, 'needed soon'],
];

const MEDICINES =
  'acetaminophen albuterol alprazolam amlodipine amoxicillin aspirin atorvastatin azithromycin benadryl bupropion cetirizine citalopram clonazepam clopidogrel duloxetine eliquis epinephrine epipen escitalopram fluoxetine furosemide gabapentin hydrochlorothiazide hydrocodone ibuprofen insulin levothyroxine lisinopril loratadine losartan meloxicam metformin metoprolol montelukast naproxen omeprazole oxycodone pantoprazole penicillin prednisone rosuvastatin semaglutide sertraline simvastatin tamsulosin tramadol trazodone tylenol warfarin xarelto zoloft'.split(' ');
const M = `(?:${MEDICINES.join('|')})`;
const ALLERGEN = `(?:${M}|sulfa(?: drugs)?|codeine|morphine|antibiotics|cephalexin|iodine|contrast dye|latex|(?:tree )?nuts|peanuts?|shellfish|shrimp|fish|eggs?|milk|dairy|soy|wheat|gluten|sesame|strawberries|bees?|bee stings|pollen|dust|mold|cats|dogs|adhesive|nickel)`;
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
  new RegExp(`^(?:(?:hi|hello|yes|ok|okay|and|also|so|please),? ){0,2}(?:${pattern})(?:,? (?:please|thanks|thank you))?[.!]*$`, 'iu');

const HOW_OFTEN = '(?: (?<often>daily|every (?:day|morning|night)|(?:once|twice|three times) (?:a|per) day|in the morning|at night))?';
/**
 * Every sentence the card may take apart. Each pattern covers the whole sentence,
 * so there are no leftover words that could change the meaning: "1,000 mg" cannot
 * be read as "000 mg", and "I do not want to go to Boston" fits nothing here.
 */
const UNDERSTOOD = [
  `I (?:also |still )?(?:take|use|need|want|(?:am|'m) (?:taking|using|on))(?: (?:some|more|a refill of|a refill for|to refill|to pick up|to get))?(?: my)? (?:(?<dose>${DOSE})(?: of)?(?: my)? (?<medicine>${M})|(?<medicine2>${M}),? (?<dose2>${DOSE})|(?<medicine3>${listOf(M)}))(?: (?:pills?|tablets?|prescription|refill))?${HOW_OFTEN}`,
  `I (?:have|feel|(?:have|'ve) had|am|'m) (?<symptom>${listOf(`(?:an? )?(?:(?:bad|high|very|really) )?${S}`)})(?: (?:for|since) (?<long>${DURATION}))?`,
  `My (?<symptom2>(?:chest|head|throat|stomach|back|arm|leg|face|ear|tooth|knee|neck|shoulder) (?:has (?:felt|been) (?:tight|sore|swollen|numb|painful)|has hurt|hurts|aches))(?: (?:for|since) (?<long2>${DURATION}))?`,
  `I (?:only )?have (?:only )?(?<supply>(?:no|zero|${NUMBER}) (?:more )?(?:pills?|tablets?|doses?) left)`,
  `I(?: am|'m)(?: also| very| severely)? allergic to (?<allergy>${listOf(ALLERGEN)})`,
  `My name is (?<name>${PROPER})`,
  `(?:My (?:birthday|birth date|date of birth) is|I was born(?: on)?) (?<born>${DATE})`,
  `(?:I have an|My) appointment(?: is)?(?: (?<day>today|tomorrow))?(?: at (?<time>${TIME}))?(?: with (?<doctor>Dr\\.? \\p{L}[\\p{L}'-]*))?(?: (?<day2>today|tomorrow))?`,
  `I(?: am|'m) here to see (?<doctor2>Dr\\.? \\p{L}[\\p{L}'-]*)`,
  `(?:(?:My|The) )?pain(?: level)? is (?:an? |about )?(?<pain>(?:10|\\d)(?: out of |/)10)`,
  `My (?:train|bus) to (?<place>${PROPER}) (?:was|is) (?:canceled|cancelled|delayed|late)`,
  `I (?:missed|need|want) (?:my|the|an?) (?:train|bus|ticket) to (?<place2>${PROPER})`,
  `I (?:(?:need|want) to (?:go|get)|(?:am|'m) going) to (?<place3>${PROPER})`,
  `(?:(?:you can|can you|could you) )?(?<contact>text|e-?mail) me(?: (?:when|once|as soon as) (?:it|my \\w+|the \\w+) (?:is|are) (?:ready|here|done))?`,
  `(?:I (?:need|want|would like)|(?:can|could|may) I (?:have|get)) (?<interpreter>an? (?:qualified )?(?:ASL )?interpreter)(?: for (?:the|my|this) (?:visit|appointment|conversation))?\\??`,
  // Nothing to list, and nothing that could take a denial back.
  `I(?: am|'m) (?:deaf|hard of hearing|pregnant)|hello|hi|thank you|thanks|I need (?:a refill|help|an appointment|a checkup)|I did not hear the announcement`,
].map(whole);

const LABEL: Record<string, string> = {
  medicine: 'Medicine', dose: 'Dose', symptom: 'Symptom', long: 'How long', supply: 'Supply left', name: 'Name', born: 'Date of birth',
  day: 'Day', often: 'How often', interpreter: 'Asked for', time: 'Time', doctor: 'Appointment with', pain: 'Pain level', place: 'Going to', contact: 'Contact by', allergy: 'Allergy',
};

const PROPER_GROUPS = new Set(['name', 'place', 'doctor']);
/** "Ana and I need help" is not a name. In capitals, "NOT JOHN" looks like one, so capitals are quoted. */
const isProper = (value: string) =>
  value.split(' ').every((word) => /^\p{Lu}/u.test(word) && /\p{Ll}/u.test(word) && !/^(?:no|not|never|or|and|but|now|then|maybe)$/i.test(word));

/** The facts in a sentence, or null when any part of it is not understood. */
function read(sentence: string): [string, string][] | null {
  if (sentence.length > 200) return null;
  for (const pattern of UNDERSTOOD) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const facts = Object.entries(match.groups ?? {}).filter((entry): entry is [string, string] => Boolean(entry[1])).map(([group, value]) => [group.replace(/\d$/, ''), value] as const);
    if (facts.some(([group, value]) => PROPER_GROUPS.has(group) && !isProper(value.replace(/^dr\.? /i, '')))) return null;
    return facts.flatMap(([group, value]) => {
      const values = group === 'medicine' || group === 'symptom' ? value.split(/, and |, | and /i).map((item) => item.replace(/^an? /i, '')) : [value];
      return values.map((item): [string, string] => [LABEL[group]!,
        group === 'contact' ? (/text/i.test(item) ? 'Text message' : 'Email') : group === 'interpreter' ? 'ASL interpreter' : item]);
    });
  }
  return null;
}

/** Things a customer can plainly say no to. */
const DENIABLE = `(?:any |an? )?(?:chest (?:pains?|pressure|tightness)|(?:trouble|difficulty|problems?) breathing|seizures?|(?:heavy )?bleeding|high fever|side effects?|(?:bad |allergic )?reactions?|${S})`;
const DENIAL = whole(`(?:I (?:do not|don't|dont) have|I have no|I(?: am|'m) not having|No) ${DENIABLE}(?:,? or ${DENIABLE})*(?: (?:right now|now|today|at all))?`);
const isDenial = (sentence: string) => sentence.length <= 200 && DENIAL.test(sentence);

/** The only sentences left off the card: they ask for nothing. */
const GREETING = /^(?:(?:hi|hello),? )?(?:I(?: am|'m) (?:deaf|hard of hearing)|hello|hi|thank you|thanks)[.!]*$/i;
const quote = (sentence: string) => {
  let end = sentence.length;
  while (end > 0 && '.!'.includes(sentence[end - 1]!)) end -= 1;
  return sentence.slice(0, end);
};

const NO_ALLERGY = new RegExp(`^(?:(?:I have no|I do not have|I don't have|I dont have|no)(?: any)?(?: known)?(?: (?:drug|food|medicine|medication|${M}))? allerg(?:y|ies)|I(?:'m| am) not allergic to (?:anything|any (?:medicines?|medications?|drugs?|foods?)|${listOf(ALLERGEN)}))[.!]?$`, 'i');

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

/** Replies that are nothing but the value asked for. Those with a label are listed under it, the others next to their question. */
const BARE_ANSWER: Partial<Record<string, [string | null, RegExp]>> = {
  'What is your full name?': [null, whole(PROPER)],
  'What is your date of birth?': ['Date of birth', whole(DATE)],
  'How many milligrams is it?': ['Dose', whole(DOSE)],
  'Which medicine is it?': ['Medicine', whole(listOf(M))],
  'When did it start?': [null, whole(`(?:${DURATION})(?: ago)?|today|this morning`)],
};

const PLAIN_YES = /^(?:yes|yeah|yep)(?:,? (?:please|thanks|thank you|I am|I do|it is))?[.!]*$/i;
const PLAIN_NO = /^(?:no|nope)(?:,? (?:I (?:do not|don't)|thanks|thank you))?[.!]*$/i;

/** Words that can take back anything said before them, not only the last sentence. */
const TAKES_BACK = /\b(?:wait|actually|sorry|mistaken?|wrong|mean|meant|false|instead|stop(?:ped)?|quit|kidding|joking|any ?more|no longer|used to|nothing|none|never ?mind|forget|ignore|lied|gone|nah|nope|that|that's|not true|not right|changed)\b|^no\b/i;

/** "They are for my father." may point at any fact on the card. */
const POINTS_BACK = /\b(?:it|they|them|these|those|this|for (?:my|him|her|someone))\b|\bmy \w+'s\b/i;

/**
 * Questions about one named thing. They leave the rest of the card alone. Any
 * other question ("Are you Maria?", "Did you stop?") may be about anything said
 * before it, so everything before it goes back to the customer's own words.
 */
const NAMED_TOPIC = new RegExp(`^(?:${[
  ...new Set([...Object.values(INTENTS).flat(), GENERAL].flatMap((rule) => rule.ask.map(([question]) => question.slice(0, -1)))),
  `(?:do you have|are you having|do you feel) ${DENIABLE}(?: (?:right now|now|today))?`,
  'are you (?:pregnant|bleeding)',
  'does it hurt(?:(?: right)? now)?',
  `do you take ${M}`,
  '(?:do you have|may I see|can I see|can you show me) (?:your |an? )?(?:insurance|insurance card|ID|photo ID|ticket)',
  'do you want an? (?:generic|receipt|text)',
].join('|')})\\?$`, 'i');
const CONFIRMS = /^(?:are you sure|is (?:that|this|it) (?:right|correct))\?$/i;
/** Questions that may be about an earlier "I do not have chest pain". */
const ASKS_AGAIN = /\b(?:it|that|this|they|sure|still|again|back|now|really|ok|okay|well|feel\w*|hurts?|pains?|better|worse|right|wrong|start\w*|happen\w*|any(?:thing|where)?)\b/i;

const SMALL_WORDS = new Set('have take need want with that this from they them when what your please about more some left there here will would could date full name'.split(' '));
/** What a sentence is about: its longer words, cut short so that "allergic" meets "allergy". */
const topicsOf = (text: string) => {
  const topics = (text.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []).filter((word) => !SMALL_WORDS.has(word)).map((word) => word.slice(0, 6));
  return /\bdoes it hurt\b/i.test(text) ? [...topics, 'symptom'] : topics;
};

/** Staff in a hurry type "Chest pain" and wait for a yes. */
export const namesDanger = (text: string) => [...EMERGENCY, BLEEDING].some(([pattern]) => pattern.test(plain(text)));

/** One message the signer approved, with the staff question it answers, if any. */
export interface Turn {
  text: string;
  question?: string | null;
}

/** @param said everything the signer has approved so far, or one message */
export function buildIntake(said: string | Turn[], place: Place): Intake {
  const turns: Turn[] = typeof said === 'string' ? [{ text: said }] : said;
  const spoken = turns.flatMap(({ text, question }) =>
    splitSentences(plain(text)).map((sentence, index) => ({ sentence, question: index === 0 && question ? plain(question).trim() : null })));
  const sentences = spoken.map(({ sentence }) => sentence);
  const message = sentences.join('\n');
  const details: Detail[] = [];
  const seen = new Set<string>();
  const add = (label: string, value: string, from: number, critical = true) => {
    const key = `${label}\n${value.toLowerCase()}`;
    if (!seen.has(key)) details.push({ label, value, from, critical });
    seen.add(key);
  };

  const saysNo = sentences.map((sentence) => PLAIN_NO.test(sentence));
  const facts = sentences.map(read);
  const deniesSymptom = sentences.map(isDenial);
  const deniesAllergy = sentences.map((sentence) => NO_ALLERGY.test(sentence));
  const bareAnswer = spoken.map(({ sentence, question }) => {
    const answer = question ? BARE_ANSWER[question] : undefined;
    return answer?.[1].test(sentence) && (answer[0] !== null || question !== NAME[0] || isProper(quote(sentence))) && !TAKES_BACK.test(sentence) ? answer : null;
  });
  const bareLabel = bareAnswer.map((answer) => answer?.[0] ?? null);
  /** Nothing in the sentence is left over that could be about something else. */
  const closed = spoken.map(({ sentence, question }, from) =>
    facts[from] !== null || deniesSymptom[from]! || deniesAllergy[from]! || bareAnswer[from] !== null || PLAIN_YES.test(sentence) || (question !== null && saysNo[from]!));

  /**
   * A statement stands until something later may take it back: a sentence that is
   * not understood and comes right after it, shares a word with it or points back
   * ("Actually...", "They are for my father."), or a question staff wrote themselves.
   * A denial of a danger word (`cleared`) falls in the same way, but a question
   * about something else does not turn it into an emergency.
   */
  const stands: boolean[] = [];
  const cleared: boolean[] = [];
  let allInDoubt = false;
  let denialsInDoubt = false;
  const topics = new Set<string>();
  const denialTopics = new Set<string>();
  for (let from = spoken.length - 1; from >= 0; from -= 1) {
    const next = spoken[from + 1];
    if (next) {
      const { sentence, question } = next;
      if (question) {
        const named = splitSentences(question).every((part) => NAMED_TOPIC.test(part));
        const confirmed = CONFIRMS.test(question) && PLAIN_YES.test(sentence);
        if (!named && !confirmed) allInDoubt = true;
        if (!named && !confirmed && ASKS_AGAIN.test(question)) denialsInDoubt = true;
        for (const topic of topicsOf(question)) topics.add(topic);
      }
      if (!closed[from + 1]) {
        if (TAKES_BACK.test(sentence)) allInDoubt = denialsInDoubt = true;
        if (POINTS_BACK.test(sentence)) allInDoubt = true;
        for (const topic of topicsOf(sentence)) topics.add(topic), denialTopics.add(topic);
      }
    }
    const { sentence, question } = spoken[from]!;
    const about = topicsOf(question ? `${question} ${sentence}` : sentence);
    if (deniesSymptom[from] || facts[from]?.some(([label]) => label === 'Symptom')) about.push('symptom');
    const followed = next === undefined || closed[from + 1]!;
    stands[from] = followed && !allInDoubt && !about.some((topic) => topics.has(topic));
    cleared[from] = followed && !denialsInDoubt && !about.some((topic) => denialTopics.has(topic));
  }
  const denied = sentences.map((_, from) => deniesSymptom[from]! && cleared[from]!);
  // One "no fever" or "no allergies" anywhere, and staff read the symptoms or allergies in the customer's words.
  const listsSymptoms = !deniesSymptom.includes(true);
  const listsAllergies = !deniesAllergy.includes(true);
  // Two names, two times or two doses: staff read both sentences, and no value is listed as the one.
  const valuesOf = new Map<string, Set<string>>();
  sentences.forEach((sentence, from) => {
    for (const label of [bareLabel[from], ...(facts[from] ?? []).map(([known]) => known)]) {
      if (label && !['Medicine', 'Symptom', 'Allergy', 'Asked for'].includes(label)) valuesOf.set(label, (valuesOf.get(label) ?? new Set()).add(sentence.toLowerCase()));
    }
  });
  const isClear = (label: string) => (valuesOf.get(label)?.size ?? 0) <= 1;

  const find = (rules: [RegExp, string][], level: Urgency, among: (from: number) => boolean, texts = sentences): Intake['urgency'] | null => {
    for (const [from, text] of texts.entries()) {
      const rule = among(from) && rules.find(([pattern]) => pattern.test(text));
      if (rule) return { level, reason: rule[1], from };
    }
    return null;
  };
  // Any answer but a plain "No" to "Do you have chest pain?" is about chest pain.
  const asked = spoken.map(({ question }) => question ?? '');
  const emergencies = /\bpregnan/i.test(message) ? [...EMERGENCY, BLEEDING] : EMERGENCY;
  const doubts = (rules: [RegExp, string][]) => rules.map(([pattern]): [RegExp, string] => [pattern, 'The customer says no to a danger word. Read their words below.']);
  const urgency: Intake['urgency'] =
    find(emergencies, 'emergency', (from) => !denied[from]) ??
    find(emergencies, 'emergency', (from) => !(saysNo[from] && cleared[from]), asked) ??
    find([LOW_SUPPLY], 'urgent', () => true) ??
    find(URGENT, 'urgent', (from) => !denied[from]) ??
    find(doubts([...emergencies, ...URGENT]), 'check', () => true) ??
    find(doubts(emergencies), 'check', () => true, asked) ??
    { level: 'routine', reason: 'No danger words found. Please read the message.', from: null };

  spoken.forEach(({ sentence, question }, from) => {
    const listed = stands[from] && facts[from]?.every(([label]) => (label === 'Symptom' ? listsSymptoms : label === 'Allergy' ? listsAllergies : isClear(label))) ? facts[from] : null;
    const bare = bareLabel[from];
    if (listed?.length) for (const [label, value] of listed) add(label, value, from, label !== 'Contact by' && label !== 'Asked for');
    else if (!question && GREETING.test(sentence)) return;
    else if (bare && stands[from] && isClear(bare)) add(bare, quote(sentence), from);
    else add(question ? `Reply to "${question}"` : 'Customer says', quote(sentence), from);
  });

  const requests = (rule: Intent, sentence: string) => rule.match.test(sentence) && (!NEGATION.test(sentence) || Boolean(rule.despiteNot?.test(sentence)));
  const intent = INTENTS[place].find((rule) => sentences.some((sentence) => requests(rule, sentence))) ?? GENERAL;
  const checklist = [...intent.checklist];
  const has = (label: string) => details.find((detail) => detail.label === label);
  for (const detail of details) if (detail.label === 'Allergy') checklist.unshift(`Check the allergy: ${detail.value}`);
  if (!has('Allergy') && /\ballerg/i.test(message)) checklist.unshift('Ask in writing about allergies');
  if (has('Asked for')) checklist.unshift('Get a qualified ASL interpreter, in person or by video');
  else if (/\binterpreter\b/i.test(message)) checklist.unshift('Ask in writing if they want an ASL interpreter');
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
      .filter(([question, known]) => !known.test(message) && !turns.some((turn) => turn.question?.includes(question)))
      .map(([question]) => question),
    checklist,
  };
}

const CHECK_TWICE = `\\b${M}\\b|\\b${S}\\b|[.,]?[\\d½¼¾](?:[\\d½¼¾.,/:-]*[\\d½¼¾])?(?: ?(?:mg|milligrams?|mcg|micrograms?|ml|milliliters?|units?)\\b)?|\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|zero|once|twice)\\b|\\b\\w+n't\\b|${NEGATION.source}`;

/** A line cut so that every odd part is one to check twice: medicines, symptoms, numbers, names, denials. */
export function criticalParts(text: string): string[] {
  const line = plain(text);
  const names = [
    ...splitSentences(line).flatMap((sentence) => read(sentence) ?? []).filter(([label]) => label === 'Appointment with' || label === 'Going to').map(([, value]) => value),
    ...[...line.matchAll(/\b[Mm]y name is (\p{Lu}[\p{L}'-]{0,40}(?: \p{Lu}[\p{L}'-]{0,40}){0,3})/gu)].map((match) => match[1]!),
  ].slice(0, 20).map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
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
