/**
 * Turns the signer's approved English into a card staff can act on.
 *
 * Rules only, no model: the same words always give the same card.
 *   - Every row is one of the customer's own sentences, in the order they said
 *     them, under a topic. The card never restates a sentence as a fact, so a
 *     correction cannot leave a wrong fact behind: staff read both.
 *   - A danger word on the lists always raises something, in the customer's words and
 *     in the staff words they answer. A plain "no" lowers it to "Check", never to
 *     "No alert".
 */
import type { Place } from './scenarios.ts';

export type Urgency = 'emergency' | 'urgent' | 'check' | 'routine';
/** A word list can raise an alert. It cannot declare a message safe, so nothing is called "routine" on screen. */
export const URGENCY_LABEL: Record<Urgency, string> = { emergency: 'Emergency', urgent: 'Urgent', check: 'Check', routine: 'No alert' };

export interface Detail {
  /** What the sentence is about, or the staff question it answers. */
  label: string;
  /** The customer's sentence, word for word. */
  value: string;
  /** Index into `sentences`. */
  from: number;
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

const FAMILY = '(?:child|children|kids?|son|daughter|baby|boy|girl|wife|husband|partner|mother|father|mom|dad|sister|brother|grand\\w+)';
const ANYONE = `(?:${FAMILY}|toddler|uncle|aunt|cousin|niece|nephew|friend|spouse|boyfriend|girlfriend)`;
const WHOSE = '(?:my|your|our|his|her|their)';
const THEM = '(?:me|you|us|him|her|them|someone|anyone)';
const SELF = '(?:(?:my|your|him|her|one)self|(?:our|your|them)selves)';
const SUPPLY = '(?:medications?|medicines?|pills?|tablets?|doses?|insulin|inhalers?|epi-?pens?)';
/** Shared by the rules and by the denials below, so a denial never names a danger the rules miss. */
const REACTION = '(?:bad |allergic )?reactions?|side[ -]effects?|rash(?:es)?|hives';
const WEAPON = '(?:guns?|knife|knives|weapons?)';

type Rule = [RegExp, string];

/*
 * The danger lists. Every list is read the same way in the customer's words and in
 * the staff words they answer. Each rule: the words, and what they mention.
 */
const EMERGENCY: Rule[] = [
  [/\bchest\b[^.;!?]{0,40}?\b(?:pains?|pressure|tight(?:ness)?|hurts?|hurting|aches?|squeez\w*|burn\w*)\b|\b(?:pains?|pressure|tight(?:ness)?|hurts?)\b[^.;!?]{0,40}?\bchest\b/i, 'chest pain or tightness'],
  [/\b(?:can ?not|can't|cant|unable|not able|trouble|difficult\w*|hard|struggl\w*|problems?|short\w*|stopped)\b[^.,;!?]{0,25}?\bbreath\w*|\bbreath\w*\b[^.,;!?]{0,12}?\b(?:hard|difficult|trouble|problems?|short|stopped)\b|(?:\bnot|n'?t) breathing\b|\bnot think (?:I|he|she) can breathe\b|\bchoking\b/i, 'trouble breathing'],
  [/\b(?:throat|tongue|face|lips?|mouth)\b(?:'s)?(?:\s+[\w']+){0,3}\s+(?:clos(?:ed|es|ing)|swell\w*|swollen)\b|\b(?:swelling|swollen)\b(?:\s+\w+){0,2}\s+(?:throat|tongue|face|lips?|mouth)\b|\b(?:throat|airway)\b[^.;!?]{0,40}?\btight\w*|\btight\w* (?:in \w+ )?(?:throat|airway)\b|\banaphyla\w*/i, 'swelling or tightness of the face or throat'],
  [/\b(?:overdos(?:e|ed|es|ing)|(?:took|taken|taking|take) too many)\b/i, 'a possible overdose'],
  [/\b(?:strokes?|seizures?|heart attacks?|unconscious|pass(?:ed|es|ing)? out|faint(?:ed|s|ing)?)\b/i, 'a medical emergency'],
  [/\bbleed(?:s|ing)? (?:a lot|badly|heavily|severely)\b|\b(?:heavy|severe) bleeding\b/i, 'heavy bleeding'],
  [new RegExp(`\\b(?:face|arm|leg|side)\\b(?:'s)?(?:\\s+[\\w']+){0,3}\\s+(?:numb|droop\\w*|paraly[sz]ed)\\b|\\bnumb(?:ness)? (?:in|on) (?:${WHOSE}|one|the)\\b|\\b(?:face|arm|leg|side)\\b (?:is not|isn'?t|will not|won'?t|does not|doesn'?t) (?:moving|move|working|work)\\b|\\b(?:can ?not|can't|cant) (?:move|feel) (?:${WHOSE}|one)\\b|\\bslurred\\b`, 'i'), 'possible stroke signs'],
  [new RegExp(`\\b(?:lost|lose|losing) ${WHOSE} (?:child|children|kids?|son|daughter|baby)\\b|\\b${FAMILY}\\b(?:'s)?(?: (?:is|are|was|were|has|have|went|gone|been|not|still|isn't|aren't|wasn't|weren't|hasn't|haven't)){0,4} (?:missing|lost)\\b(?! (?:his|her|their|my|the|an?)\\b)|\\b(?:can ?not|can't|cant) find ${WHOSE} ${FAMILY}\\b(?!'s)`, 'i'), 'a missing person'],
  [new RegExp(`\\b(?:kill|hurt|harm)(?:ing)? ${SELF}\\b|\\b(?:want|wants|wanted|wanting) to die\\b|\\bsuicid\\w*`, 'i'), 'suicide or hurting oneself'],
  [/\b(?:(?:call|dial|need) 9-?1-?1|ambulances?|paramedics?|emergenc(?:y|ies))\b/i, 'emergency help'],
  [new RegExp(`\\battack(?:ed|ing)\\b|\\b(?:being|am|was|were|been|get|getting) followed\\b|\\bfollow(?:ed|ing|s) ${THEM}\\b|\\b(?:has|have|had|got|with|pulled) (?:an? |any )?${WEAPON}\\b`, 'i'), 'personal danger'],
];
const BLEEDING: Rule = [/\bbleed\w*/i, 'pregnancy and bleeding'];

const RAN_OUT: Rule = [/\b(?:ran|run|running) out\b|\blast (?:pill|dose)\b|(?:\bno|(?:\bnot|n't) have(?: any| enough| more| my)?) (?:\w+ )?(?:pills?|tablets?|doses?|insulin|medicines?|medications?)\b(?! allerg)/i, 'running out, or having none'];
/** Only in the customer's words: staff write "Take one pill every day." */
const FEW_LEFT: Rule = [/(?<!\d[.,/-])(?<!\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and)[ -])\b(?:no|zero|one|two|three|[0-3]) (?:\w+ )?(?:pills?|tablets?|doses?)(?: left)?\b/i, 'a small number of pills'];
const LOW_SUPPLY = new RegExp(`${FEW_LEFT[0].source}|${RAN_OUT[0].source}`, 'i');

const URGENT: Rule[] = [
  [/\b(?:in|at|to|from) the (?:hospital|emergency room|ER)\b/i, 'the hospital'],
  [/\b(?:getting|got|gets) worse\b|\bsevere(?:ly)?\b|\bhigh fevers?\b/i, 'something severe or getting worse'],
  [new RegExp(`\\b(?:rash(?:es)?|hives|side[ -]effects?|(?:bad|allergic) reactions?)\\b`, 'i'), 'a possible reaction'],
  [/\bbleed(?:s|ing)?\b/i, 'bleeding'],
  [new RegExp(`\\b(?:lost|lose|losing) (?:${WHOSE}|the) ${SUPPLY}\\b`, 'i'), 'lost medicine'],
  [/\b(?:urgent(?:ly)?|immediately)\b/i, 'something urgent'],
];
/** Not a danger, so it counts only when the customer says it. */
const SOON: Rule = [/\b(?:right now|as soon as possible|asap|tonight)\b/i, 'a need for something soon'];

const DENIED = 'The customer says no to a danger word. Read their words below.';
const WATCHED = 'Has a word that can mean danger. Read their words below.';
const ASKED = 'Staff used a word that can mean danger. Read the reply below.';
/** Any other sentence with one of these words still asks staff to look, whatever else it says. */
const WATCH: Rule[] = [
  [/\b(?:swell\w*|swollen|numb\w*|droop\w*|paraly\w*|chok\w*|faint\w*|pass\w* out|seiz\w*|strokes?|overdos\w*|too many|unconscious\w*|suicid\w*|bleed\w*|anaphyla\w*|slurr\w*|breath\w*|heart attacks?|9-?1-?1|attack\w*|follow(?:ed|ing) (?:me|you)|worse\w*|danger\w*|unsafe|not safe|threat\w*|abus\w*|assault\w*|rap(?:ed|ist)|reactions?|stalk\w*|poison\w*|kill\w*|die|dying)\b|\bchest\b(?! x-?ray)|\b(?:throat|airway)\b[^.;!?]{0,40}?\bclos\w*/i, WATCHED],
  [new RegExp(`\\b${WEAPON}\\b|\\b(?:hurt|harm|cut)\\w*\\b[^.;!?]{0,20}?sel(?:f|ves)\\b|\\b(?:hurt|harm|hit|beat)(?:s|ing|ting)? ${THEM}\\b`, 'i'), WATCHED],
  [new RegExp(`\\b${ANYONE}\\b[^.;!?]{0,60}?\\b(?:missing|disappear\\w*|(?:lost|lose)\\b(?! (?:his|her|their|my|the|an?)\\b))|\\b(?:lost|lose|losing|missing|looking for|(?:not|n't|cant|cannot) find)\\b[^.;!?]{0,30}?\\b${ANYONE}\\b(?!'s)`, 'i'), WATCHED],
  [new RegExp(`\\b(?:lost|lose|losing|missing|stolen)\\b[^.;!?]{0,30}?\\b${SUPPLY}\\b|\\b${SUPPLY}\\b[^.;!?]{0,30}?\\b(?:lost|missing|stolen)\\b`, 'i'), WATCHED],
];
/** Only in staff words: "Do you have any insulin left?" is worth a look whatever the answer is. */
const SUPPLY_ASKED = new RegExp(`\\b${SUPPLY}\\b[^.;!?]{0,20}?\\b(?:left|remaining)\\b|\\benough (?:\\w+ )?${SUPPLY}\\b`, 'i');

/** "Can you breathe?" is the other way round: here a yes is good news, and anything else is not. */
const ABLE = /(?:\b(?:can|could) (?:you|he|she|they|your \w+)|\b(?:are|is) (?:you|he|she|they|your \w+) able to|^able to) (?:still )?(?:breathe|(?:move|feel) (?:your|his|her|their|both) (?:\w+ )?(?:arm|leg|face|hand|finger|foot|feet|toe|side|neck)s?)\b|\b(?:are|is) (?:you|he|she|they|your \w+) (?:still )?(?:breathing (?:ok|okay|well|fine|normally)|breathing(?=[?.!]*$)|awake|conscious|safe)\b|\bfeel safe\b/i;
const NOT_ABLE = 'trouble breathing, moving, staying awake or being safe';

/** Exported so a test can try every rule in every direction. */
export const DANGERS = { EMERGENCY, URGENT: [RAN_OUT, ...URGENT], WATCH };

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

/**
 * Whole sentences that are about something else, so they do not reopen an earlier
 * "I do not have chest pain". Anything not on this list may reopen it.
 */
const ELSEWHERE = [
  `I (?:also |still )?(?:take|use|need|want|(?:am|'m) (?:taking|using|on))(?: (?:some|more|a refill of|a refill for|to refill|to pick up|to get))?(?: my)? (?:${DOSE}(?: of)?(?: my)? ${M}|${M},? ${DOSE}|${listOf(M)})(?: (?:pills?|tablets?|prescription|refill))?(?: (?:daily|every (?:day|morning|night)|(?:once|twice|three times) (?:a|per) day|in the morning|at night))?`,
  `I (?:only )?have (?:only )?(?:no|zero|${NUMBER}) (?:more )?(?:pills?|tablets?|doses?) left`,
  `I(?: am|'m)(?: also| very| severely)? allergic to ${listOf(ALLERGEN)}`,
  `My name is ${PROPER}`,
  `(?:My (?:birthday|birth date|date of birth) is|I was born(?: on)?) (?:${DATE})`,
  `(?:I have an|My) appointment(?: is)?(?: (?:today|tomorrow))?(?: at ${TIME})?(?: with Dr\\.? \\p{L}[\\p{L}'-]*)?(?: (?:today|tomorrow))?`,
  `I(?: am|'m) here to see Dr\\.? \\p{L}[\\p{L}'-]*`,
  `My (?:train|bus) to ${PROPER} (?:was|is) (?:canceled|cancelled|delayed|late)`,
  `(?:(?:you can|can you|could you) )?(?:text|e-?mail) me(?: (?:when|once|as soon as) (?:it|my \\w+|the \\w+) (?:is|are) (?:ready|here|done))?`,
  `(?:I (?:need|want|would like)|(?:can|could|may) I (?:have|get)) an? (?:qualified )?(?:ASL )?interpreter(?: for (?:the|my|this) (?:visit|appointment|conversation))?\\??`,
  `I(?: am|'m) (?:deaf|hard of hearing|pregnant)|hello|hi|thank you|thanks|I need (?:a refill|help|an appointment|a checkup)|I did not hear the announcement|I do not understand|please say it another way`,
].map(whole);
const isElsewhere = (sentence: string) => sentence.length <= 200 && ELSEWHERE.some((pattern) => pattern.test(sentence));

/** Things a customer can plainly say no to. */
const DENIABLE = `(?:any |an? )?(?:chest (?:pains?|pressure|tightness)|(?:trouble|difficulty|problems?) breathing|seizures?|(?:heavy )?bleeding|high fever|${REACTION}|${WEAPON}|emergenc(?:y|ies)|${S})`;
const DENIAL = whole(`My (?:chest|throat|tongue|face|lips?|mouth|arm|leg) (?:is|are)(?: not|n't) (?:numb|swollen|swelling|closing|drooping|tight|paralyzed)|(?:It|This) (?:is not|isn't) (?:an )?emergency|(?:I (?:do not|don't|dont) have|I (?:have|had) no|I have never had|I(?: am|'m) not having|There (?:is|are) no|No) ${DENIABLE}(?:,? or ${DENIABLE})*(?: (?:right now|now|today|at all))?`);
const isDenial = (sentence: string) => sentence.length <= 200 && DENIAL.test(sentence);

/** The only sentences left off the card: they ask for nothing. */
const GREETING = /^(?:(?:hi|hello),? )?(?:I(?: am|'m) (?:deaf|hard of hearing)|hello|hi|thank you|thanks)[.!]*$/i;

const NO_ALLERGY = new RegExp(`^(?:(?:I have no|I do not have|I don't have|I dont have|no)(?: any)?(?: known)?(?: (?:drug|food|medicine|medication|${M}))? allerg(?:y|ies)|I(?:'m| am) not allergic to (?:anything|any (?:medicines?|medications?|drugs?|foods?)|${listOf(ALLERGEN)}))[.!]?$`, 'i');

/** What a sentence is about. The first match wins, so an allergy never reads as a medicine someone takes. */
const TOPICS: [string, RegExp][] = [
  ['Allergies', /\ballerg/i],
  ['Interpreter', /\binterpreters?\b/i],
  ['Health', new RegExp(`\\b(?:${S}|chest|breath\\w*|numb|tight|swollen|bleed\\w*|seizures?|pains?|hurts?|hurting|sick|sore|aches?|reactions?|side effects?|pregnant)\\b`, 'i')],
  ['Medicine', new RegExp(`\\b(?:${M}|${DOSE}|pills?|tablets?|doses?|medicines?|medications?|prescriptions?|refills?)\\b`, 'i')],
  ['Name', /\bmy name\b/i],
  ['Date of birth', /\b(?:born|birthday|birth date|date of birth)\b/i],
  ['Appointment', /\b(?:appointments?|here to see)\b/i],
  ['Trip', /\b(?:trains?|bus|buses|platforms?|gates?|tickets?|tracks?|stations?|arrive)\b/i],
  ['Contact', /\b(?:text|e-?mail|call|phone) me\b/i],
];
const isDanger = (text: string) => [...EMERGENCY, RAN_OUT, ...URGENT, ...WATCH].some(([pattern]) => pattern.test(text));
const topicOf = (sentence: string) =>
  TOPICS.find(([, pattern]) => pattern.test(sentence))?.[0] ?? (isDanger(sentence) ? 'Danger word' : 'Customer says');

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
    { id: 'reaction', label: 'Reaction or side effect', match: new RegExp(`\\b(?:${REACTION})\\b`, 'i'), ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Get the pharmacist now', 'Ask which medicine and when it was taken'] },
    { id: 'refill', label: 'Refill or supply', match: /\b(?:refill|running out|ran out|pills? left|more (?:pills|medicine|medication)|(?:no|zero) (?:more )?pills)\b/i, despiteNot: LOW_SUPPLY, ask: [NAME, DOB, ['How many milligrams is it?', new RegExp(DOSE, 'i')]], checklist: ['Find the prescription and refills left', 'Show the pickup time in writing'] },
    { id: 'pickup', label: 'Pickup or order', match: /\b(?:pick ?up|picking up|(?:is|are|be) (?:\w+ ){0,3}ready|ready (?:yet|for))\b/i, ask: [NAME, DOB], checklist: ['Find the order', 'Show the price in writing'] },
    { id: 'cost', label: 'Cost or insurance', match: /\b(?:cost|price|insurance|copay|expensive|pay)\b/i, ask: [['Can you show me your insurance card?', /\binsurance card\b/i]], checklist: ['Show the price in writing', 'Check for a cheaper generic'] },
    { id: 'medicine-question', label: 'Question about a medicine', match: /\b(?:how (?:many|often|much)|take (?:it|this)|safe|(?:take|mix)\b.{0,80}?\btogether|with food)\b/i, ask: [['Which medicine is it?', new RegExp(`\\b${M}\\b`, 'i')]], checklist: ['Get the pharmacist', 'Write the instructions down'] },
  ],
  clinic: [
    // The titles stay neutral: "I need an appointment" and "I missed my appointment" are not a check-in.
    { id: 'reschedule', label: 'Appointment change', match: /\b(?:re-?schedul\w*|postpone)\b|\b(?:cancel\w*|change|move|miss(?:ed)?|late for)\b[^.;!?]{0,30}?\b(?:appointments?|visits?)\b|\bappointments?\b[^.;!?]{0,30}?\bcancel\w*|\banother (?:day|time)\b/i, ask: [['Do you want a new day or time?', /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i], NAME, DOB], checklist: ['Read what they want to do with the appointment', 'If they want a new time, offer two in writing and ask if they want an interpreter for it'] },
    { id: 'appointment', label: 'Appointment', match: /\b(?:appointments?|check(?:ing)? in|here to see)\b/i, ask: [NAME, DOB], checklist: ['Look up their appointments', 'Agree how to get their attention: do not call out the name'] },
    { id: 'symptom', label: 'Symptom or pain', match: /\b(?:pain|hurts?|sick|fever|dizzy|rash|bleeding|breathe|breathing|cough|tight)\b/i, despiteNot: /\b(?:can ?not|can't|cant) breathe\b/i, ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Tell a nurse about the symptom'] },
    { id: 'results', label: 'Tests and results', match: /\b(?:results?|blood test|x-?ray|scan)\b/i, ask: [NAME, DOB], checklist: ['Check whether results are released', 'Offer printed results'] },
  ],
  transit: [
    { id: 'disruption', label: 'Trip change, delay or announcement', match: /\b(?:cancel\w*|delay\w*|missed|late|announcement)\b/i, ask: [['Can you show me your ticket?', /\bticket\b/i]], checklist: ['Find the next connection', 'Write down the platform and time', 'Warn them in person if it changes: announcements are audio only'] },
    { id: 'directions', label: 'Finding the way', match: /\b(?:where|which (?:platform|track|gate|bus|train)|how do I get)\b/i, ask: [['Where do you want to go?', /\bto [A-Z]/]], checklist: ['Walk them there or draw the way'] },
    { id: 'lost', label: 'Lost item or person', match: /\b(?:lost|missing|left my|forgot|stolen)\b/i, ask: [['What does it look like?', /\b(?:black|blue|red|green|white|brown|small|big)\b/i]], checklist: ['File a lost report', 'Ask how to reach them: text, email or video phone'] },
    { id: 'ticket', label: 'Tickets and fares', match: /\b(?:ticket|fare|pass|refund)\b/i, ask: [['Where do you want to go?', /\bto [A-Z]/]], checklist: ['Show the price in writing'] },
  ],
};

const GENERAL: Omit<Intent, 'match'> = {
  id: 'general',
  label: 'General request',
  ask: [['What do you need today?', /$^/]],
  checklist: ['Read the message in full', 'Reply in writing or with signs'],
};

/** Replies that are nothing but the value asked for. */
const BARE_ANSWER: Partial<Record<string, RegExp>> = {
  'What is your full name?': whole(PROPER),
  'What is your date of birth?': whole(DATE),
  'How many milligrams is it?': whole(DOSE),
  'Which medicine is it?': whole(listOf(M)),
  'When did it start?': whole(`(?:${DURATION})(?: ago)?|today|this morning`),
};

const PLAIN_YES = /^(?:yes|yeah|yep)(?:,? (?:please|thanks|thank you|I am|I do|it is))?[.!]*$/i;
const PLAIN_NO = /^(?:no|nope)(?:,? (?:I (?:do not|don't)|thanks|thank you))?[.!]*$/i;

/** Words that can take back a denial said at any time before them. */
const TAKES_BACK = /\b(?:wait|oops|yes|yeah|yep|correction|scratch|disregard|actually|sorry|mistaken?|wrong|mean|meant|false|kidding|joking|not true|not right|never ?mind|forget|ignore|lied|nah|nope|that|that's|changed|I (?:do|did)(?! not|n't))\b|^no\b/i;

/** Questions about one named thing. They do not reopen a denial of something else. */
const NAMED_TOPIC = new RegExp(`^(?:${[
  ...new Set([...Object.values(INTENTS).flat(), GENERAL].flatMap((rule) => rule.ask.map(([question]) => question.slice(0, -1)))),
  `(?:do you have|are you having|do you feel) ${DENIABLE}(?: (?:right now|now|today))?`,
  'are you (?:pregnant|bleeding)',
  `do you take ${M}`,
  '(?:do you have|may I see|can I see|can you show me) (?:your |an? )?(?:insurance|insurance card|ID|photo ID|ticket)',
  'do you want an? (?:generic|receipt|text)',
  'do you have (?:any )?allergies',
].join('|')})\\?$`, 'i');
const CONFIRMS = /^(?:are you sure|is (?:that|this|it) (?:right|correct))\?$/i;
const HURTS = /^does it hurt(?:(?: right)? now)?\?$/i;
/** Questions that may be about an earlier "I do not have chest pain". */
const ASKS_AGAIN = /\b(?:it|that|this|they|sure|still|again|back|now|really|ok|okay|well|feel\w*|hurts?|pains?|better|worse|right|wrong|start\w*|happen\w*|any(?:thing|where)?)\b/i;

const SMALL_WORDS = new Set('have take need want with that this from they them when what your please about more some left there here will would could date full name'.split(' '));
/** What a sentence is about: its longer words, cut short so that "allergic" meets "allergy". */
const topicsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []).filter((word) => !SMALL_WORDS.has(word)).map((word) => word.slice(0, 6));

/** Staff in a hurry type "Chest pain" and wait for a yes. */
export const namesDanger = (text: string) => isDanger(plain(text)) || ABLE.test(plain(text)) || SUPPLY_ASKED.test(plain(text));

/** One message the signer approved, with what staff said since the customer's last answer. */
export interface Turn {
  text: string;
  /** All of it, in order, shown next to the reply. */
  staff?: string | null;
  /** The questions in it, which decide the alert. */
  question?: string | null;
  /** Statements staff wrote themselves: "Tell me if it comes back." */
  told?: string | null;
}

/** @param said everything the signer has approved so far, or one message */
export function buildIntake(said: string | Turn[], place: Place): Intake {
  const turns: Turn[] = typeof said === 'string' ? [{ text: said }] : said;
  const spoken = turns.flatMap(({ text, staff, question, told }) => {
    const quotes = splitSentences(text);
    // "Hi. Yes." answers with its second sentence.
    const answer = Math.max(0, quotes.findIndex((quote) => !GREETING.test(plain(quote))));
    return quotes.map((quote, index) => {
      const only = (words: string | null | undefined) => (index === answer && words ? words : null);
      return { quote, sentence: plain(quote).trim(), first: index === answer, staff: only(staff), question: only(question && plain(question).trim()), told: only(told && plain(told).trim()) };
    });
  });
  const quotes = spoken.map(({ quote }) => quote);
  const sentences = spoken.map(({ sentence }) => sentence);
  const message = sentences.join('\n');
  const staffWords = turns.map(({ staff }) => staff ?? '').join('\n');

  const saysNo = sentences.map((sentence) => PLAIN_NO.test(sentence));
  const denies = sentences.map(isDenial);
  /** Nothing in the sentence is left over that could be about an earlier denial. */
  const closed = spoken.map(({ sentence, question, first }, from) =>
    isElsewhere(sentence) || denies[from]! || NO_ALLERGY.test(sentence) || Boolean(question && BARE_ANSWER[question]?.test(sentence)) ||
    (first && PLAIN_YES.test(sentence)) || (question !== null && saysNo[from]!));

  /**
   * "I do not have chest pain" lowers the alert to "Check" until something later may
   * take it back: the very next sentence when it is not understood, one that shares a
   * word with it, one that reopens things ("Actually..."), or a yes to "Did it start again?".
   */
  const cleared: boolean[] = [];
  let inDoubt = false;
  const topics = new Set<string>();
  for (let from = spoken.length - 1; from >= 0; from -= 1) {
    const next = spoken[from + 1];
    if (next) {
      const { sentence, question, told } = next;
      if (question && ASKS_AGAIN.test(question)) {
        const named = splitSentences(question).every((part) => NAMED_TOPIC.test(part));
        if (!named && !(CONFIRMS.test(question) && PLAIN_YES.test(sentence)) && !(HURTS.test(question) && saysNo[from + 1])) inDoubt = true;
      }
      if (told && ASKS_AGAIN.test(told)) inDoubt = true;
      if (!closed[from + 1]) {
        if (TAKES_BACK.test(sentence)) inDoubt = true;
        for (const topic of topicsOf(sentence)) topics.add(topic);
      }
    }
    const { sentence, question } = spoken[from]!;
    const about = topicsOf(question ? `${question} ${sentence}` : sentence);
    cleared[from] = (next === undefined || closed[from + 1]!) && !inDoubt && !about.some((topic) => topics.has(topic));
  }
  const denied = sentences.map((_, from) => denies[from]! && cleared[from]!);

  const find = (rules: [RegExp, string][], level: Urgency, among: (from: number) => boolean, texts = sentences, says = 'Mentions'): Intake['urgency'] | null => {
    for (const [from, text] of texts.entries()) {
      const rule = among(from) && rules.find(([pattern]) => pattern.test(text));
      if (rule) return { level, reason: [WATCHED, DENIED, ASKED].includes(rule[1]) ? rule[1] : `${says} ${rule[1]}`, from };
    }
    return null;
  };
  // Any answer but a plain "No" to "Do you have chest pain?" is about chest pain.
  const asked = spoken.map(({ question }) => question ?? '');
  const refused = (from: number) => saysNo[from]! && cleared[from]!;
  const pregnant = /\bpregnan/i.test(message) || asked.some((question, from) => /\bpregnan/i.test(question) && !saysNo[from]);
  const emergencies = pregnant ? [...EMERGENCY, BLEEDING] : EMERGENCY;
  // "This can cause a rash." is advice. Only a yes to it, or a real question, makes it urgent.
  const urgent = [RAN_OUT, ...URGENT];
  const doubts = (rules: Rule[]) => rules.map(([pattern]): Rule => [pattern, DENIED]);
  const STAFF = 'Replied to staff about';
  const urgency: Intake['urgency'] =
    find(emergencies, 'emergency', (from) => !denied[from]) ??
    find([[ABLE, NOT_ABLE]], 'emergency', (from) => !PLAIN_YES.test(sentences[from]!), asked, STAFF) ??
    find(emergencies, 'emergency', (from) => !refused(from), asked, STAFF) ??
    find([RAN_OUT, FEW_LEFT], 'urgent', () => true) ??
    find([...URGENT, SOON], 'urgent', (from) => !denied[from]) ??
    find(urgent, 'urgent', (from) => !refused(from) && (asked[from]!.includes('?') || PLAIN_YES.test(sentences[from]!)), asked, STAFF) ??
    find(doubts([...emergencies, ...urgent]), 'check', () => true) ??
    find(doubts([...emergencies, ...urgent]), 'check', refused, asked) ??
    find(WATCH, 'check', () => true) ??
    find([...urgent.map(([pattern]) => pattern), ...WATCH.map(([pattern]) => pattern), SUPPLY_ASKED, ABLE].map((pattern): Rule => [pattern, ASKED]), 'check', () => true, asked) ??
    { level: 'routine', reason: 'No danger words found. Please read the message.', from: null };

  const details = spoken.flatMap(({ quote, sentence, staff }, from): Detail[] => {
    if (staff) return [{ label: `Reply to "${staff}"`, value: quote, from }];
    return GREETING.test(sentence) ? [] : [{ label: topicOf(sentence), value: quote, from }];
  });

  const requests = (rule: Intent, sentence: string) => rule.match.test(sentence) && (!NEGATION.test(sentence) || Boolean(rule.despiteNot?.test(sentence)));
  const intent = INTENTS[place].find((rule) => sentences.some((sentence) => requests(rule, sentence))) ?? GENERAL;
  const checklist = [...intent.checklist];
  if (/\ballerg/i.test(`${message}\n${staffWords}`)) checklist.unshift('Read what they say about allergies and confirm it in writing');
  if (/\binterpreters?\b/i.test(message)) checklist.unshift('If they want an interpreter, get a qualified ASL interpreter, in person or by video');
  if (/\b(?:text|e-?mail)\b/i.test(message)) checklist.push('Agree in writing how to send updates, such as text or email');
  if (urgency.level === 'emergency') checklist.unshift('Get medical or emergency help now');

  return {
    place,
    sentences: quotes,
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
  // The rules read the plain characters. The parts are cut from the original, so nothing on screen changes.
  let line = '';
  const at: number[] = [];
  let index = 0;
  for (const char of text) {
    const simple = plain(char);
    if (simple && !(simple === ' ' && line.endsWith(' '))) {
      for (let unit = 0; unit < simple.length; unit += 1) at.push(index + unit);
      line += simple;
    }
    index += char.length;
  }
  at.push(text.length);
  at[0] = 0;
  const names = [
    ...line.matchAll(/\b(?:[Mm]y name is|to|Dr\.?) (\p{Lu}[\p{L}'-]{0,40}(?: \p{Lu}[\p{L}'-]{0,40}){0,3})/gu),
  ].slice(0, 20).map((match) => match[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = line.split(new RegExp(`(${[...names, CHECK_TWICE].join('|')})`, 'i'));
  let end = 0;
  return parts.map((part) => {
    const start = end;
    end += part.length;
    return text.slice(at[start], at[end]);
  });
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
