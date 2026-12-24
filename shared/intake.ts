/**
 * Turns the signer's approved English into a card staff can act on.
 *
 * Rules only, no model: the same words always give the same card, and every line
 * points at the sentence it came from. Nothing passes by default:
 *   - A danger word raises an alert unless the whole sentence is a plain denial.
 *   - A medicine, dose or symptom becomes a fact only when every word around it
 *     is understood. Otherwise the customer's sentence is quoted.
 */
import type { Place } from './scenarios.ts';

export type Urgency = 'emergency' | 'urgent' | 'routine';
/** A word list can raise an alert. It cannot declare a message safe, so nothing is called "routine" on screen. */
export const URGENCY_LABEL: Record<Urgency, string> = { emergency: 'Emergency', urgent: 'Urgent', routine: 'No alert' };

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
  [/\b(?:can ?not|can't|cant|unable|not able|trouble|difficult\w*|hard|struggl\w*|problems?|short\w*|stopped)\b[^.,;!?]{0,25}?\bbreath\w*|\bbreath\w*\b[^.,;!?]{0,12}?\b(?:hard|difficult|trouble|problems?|short|stopped)\b|(?:\bnot|n't) breathing\b|\bnot think (?:I|he|she) can breathe\b|\bchoking\b/i, 'trouble breathing'],
  [/\b(?:throat|tongue|face|lips?|mouth)\b(?:\s+\w+){0,2}\s+(?:closing|swelling|swollen)\b|\b(?:swelling|swollen)\b(?:\s+\w+){0,2}\s+(?:throat|tongue|face|lips?|mouth)\b|\banaphyla\w*/i, 'swelling of the face or throat'],
  [/\b(?:overdose|overdosed|took too many)\b/i, 'possible overdose'],
  [/\b(?:stroke|seizure|heart attack|unconscious|pass(?:ed|ing)? out|fainted)\b/i, 'medical emergency'],
  [/\bbleeding (?:a lot|badly|heavily)\b|\b(?:heavy|severe) bleeding\b/i, 'heavy bleeding'],
  [/\b(?:face|arm|leg|side)\b(?:\s+\w+){0,3}\s+(?:numb|droop\w*|paraly[sz]ed)\b|\bnumb(?:ness)? (?:in|on) (?:my|one|the)\b|\b(?:face|arm|leg|side)\b (?:is not|isn't|will not|won't|does not|doesn't) (?:moving|move|working|work)\b|\b(?:can ?not|can't|cant) (?:move|feel) (?:my|one)\b|\bslurred\b/i, 'possible stroke signs'],
  [/\blost my (?:child|kids?|son|daughter|baby)\b|\b(?:child|kids?|son|daughter|baby|boy|girl|wife|husband|mother|father|mom|dad)\b (?:is|are|has gone|have gone|went) (?:missing|lost)\b|\b(?:can ?not|can't|cant) find my (?:child|kids?|son|daughter|baby|wife|husband|mother|father|mom|dad)\b(?!'s)/i, 'a person is missing'],
  [/\b(?:kill|hurt) myself\b|\bsuicid\w*/i, 'risk of self-harm'],
  [/\b(?:call 911|ambulance|emergency)\b/i, 'asked for emergency help'],
  [/\b(?:attacked|being followed|has a (?:gun|knife))\b/i, 'personal danger'],
];

const BLEEDING: [RegExp, string] = [/\bbleed\w*/i, 'bleeding in pregnancy'];

const LOW_SUPPLY: [RegExp, string] = [/\b(?:no|zero|one|two|three|[0-3]) (?:\w+ )?(?:pills?|tablets?|doses?)(?: left)?\b|\b(?:ran|run|running) out\b|\blast (?:pill|dose)\b|(?:\bno|(?:\bnot|n't) have(?: any| enough| more| my)?) (?:\w+ )?(?:pills?|tablets?|doses?|insulin|medicines?|medications?)\b(?! allerg)/i, 'medicine is about to run out'];

const URGENT: [RegExp, string][] = [
  [/\b(?:in|at|to) the (?:hospital|emergency room|ER)\b/i, 'someone is in the hospital'],
  [/\b(?:getting|got) worse\b|\bsevere\b|\bhigh fever\b/i, 'symptom is severe or getting worse'],
  [/\b(?:rash|hives|side effects?|(?:bad|allergic) reaction)\b/i, 'possible reaction'],
  [/\blost my (?:medication|medicine|pills|insulin)\b/i, 'medicine is lost'],
  [/\b(?:right now|immediately|urgent(?:ly)?|as soon as possible|asap|tonight)\b/i, 'needed soon'],
];

const MEDICINES =
  'acetaminophen albuterol alprazolam amlodipine amoxicillin aspirin atorvastatin azithromycin benadryl bupropion cetirizine citalopram clonazepam clopidogrel duloxetine eliquis epinephrine epipen escitalopram fluoxetine furosemide gabapentin hydrochlorothiazide hydrocodone ibuprofen insulin levothyroxine lisinopril loratadine losartan meloxicam metformin metoprolol montelukast naproxen omeprazole oxycodone pantoprazole penicillin prednisone rosuvastatin semaglutide sertraline simvastatin tamsulosin tramadol trazodone tylenol warfarin xarelto zoloft'.split(' ');
const MEDICINE = new RegExp(`\\b(?:${MEDICINES.join('|')})\\b`, 'gi');
const DOSES = /\b\d+(?:\.\d+)?\s*(?:mg|milligrams?|mcg|micrograms?|ml|milliliters?|units?)\b/gi;
const SYMPTOMS =
  /\b(?:fever|cough|rash|hives|dizz(?:y|iness)|nausea|vomiting|headache|migraine|sore throat|diarrhea|swelling|(?:stomach|back|ear|tooth|knee|neck|shoulder) ?(?:pain|ache))\b/gi;
const NUMBER = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)';
const SUPPLY = new RegExp(`\\b((?:no|zero|${NUMBER}) (?:more )?(?:pills?|tablets?|doses?) left)\\b`, 'i');

const NEGATION = /\b(?:no|not|none|never|without|cannot|unable|stop(?:ped|ping)?|quit|used to|instead|wrong)\b|n't\b|\b(?:dont|cant|wont|didnt|doesnt)\b/i;

const DENIAL_START =
  /^(?:(?:and|also|so|well)\s+)?(?:(?:I|we|he|she|it|there|my \w+)(?:'m|'re|'s)?\s+)?(?:(?:do|does|did|have|has|had|am|is|are|was|were)(?:\s+not|n't)|dont|didnt|doesnt|(?:(?:have|has|had|am|is|are)\s+)?(?:no|never|not))\s+/i;
const DENIAL_END = /(?:\s+(?:today|right now|now|at all))?\s*[.!]*$/i;
const FILLER = /\b(?:have|has|had|having|feel|feeling|been|any|an?|the)\b/gi;
/** Each matches one item and nothing beside it, so "no fever chest pain" is not a denial. */
const DENIABLE = [...EMERGENCY, ...URGENT, BLEEDING, [SYMPTOMS] as const].map(([pattern]) => new RegExp(`^(?:${pattern.source})$`, 'i'));
/** "Now I do.", "Wait, yes.", "But it is now." after a denial takes it back. */
const TAKEN_BACK = /^(?:\W*\b(?:but|and|now|today|yes|wait|actually|sorry|then|again|just|it|I|he|she|do|does|did|am|is|have|has|started)\b)+\W*$/i;

/**
 * True only when the whole sentence is a plain denial of things on our lists:
 * "I do not have chest pain", "No fever or cough today". One word more, such as
 * "yesterday", "until", "relief from" or a second clause, and the alert stays.
 */
function isPlainDenial(sentence: string, next = ''): boolean {
  if (sentence.length > 200 || TAKEN_BACK.test(next)) return false;
  const start = DENIAL_START.exec(sentence);
  if (!start) return false;
  const denied = sentence.slice(start[0].length).replace(DENIAL_END, '').split(/\bor\b/i);
  return denied.every((item) => {
    const thing = item.replace(FILLER, ' ').trim().replace(/\s+/g, ' ');
    return thing.split(' ').length <= 4 && !NEGATION.test(thing) && DENIABLE.some((pattern) => pattern.test(thing));
  });
}

/** Every word the card rules understand around a medicine, dose or symptom. Any other word means: quote the sentence. */
const UNDERSTOOD = new RegExp(`\\b(?:I|I'm|we|my|the|and|also|still|please|hi|hello|to|am|is|on|take|taking|need|want|refill|pick|up|get|use|using|have|feel|feeling|of|for|some|more|only|just|about|daily|once|twice|times|per|every|each|hours?|days?|weeks?|months?|morning|night|since|yesterday|last|now|bad|high|really|very|pills?|tablets?|doses?|left|prescription|medicine|medication|${NUMBER})\\b`, 'gi');
const isUnderstood = (sentence: string) =>
  !/[?]/.test(sentence) && !/[a-z0-9]/i.test([MEDICINE, DOSES, SYMPTOMS, UNDERSTOOD].reduce((left, pattern) => left.replace(pattern, ' '), sentence));

/** Beyond this a sentence is shown in full, scanned for danger, and not taken apart. */
const MAX_SENTENCE = 1000;

const CLAUSE = /[,;]|\b(?:and|but)\b/i;
const quote = (sentence: string) => sentence.replace(/[.!]+$/, '');

/** "I am not" lost, "I do not have a" reaction: not what the customer came for. */
const JUST_NEGATED = /(?:\b(?:not|no|never)|n't)\s+(?:have\s+|had\s+|having\s+)?(?:an?\s+|any\s+)?$/i;

/** An allergy is shortened only when the sentence says nothing else. */
const ONLY_ALLERGY = /^(?:(?:and|also)\s+)?I(?:'m| am)(?: also| very| severely)* allergic to ((?:(?!\b(?:I|but|not|no|except|also|take|took|need)\b)[^;.!?])+)[.!]?$/i;
const NO_ALLERGY = /^(?:I (?:have no|do not have|don't have|dont have)|no)(?: any)?(?: known)?(?: \w+)? allerg(?:y|ies)(?: to (?:(?!\b(?:I|but)\b)[^,;.!?])+)?[.!]?$|^I(?:'m| am) not allergic to (?:(?!\b(?:I|but)\b)[^,;.!?])+[.!]?$/i;

export const splitSentences = (text: string): string[] =>
  text
    .replace(/\b(Dr|Mr|Mrs|Ms|St)\.\s+(?=[A-Z])/g, '$1.\uE000')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.replaceAll('\uE000', ' ').trim())
    .filter(Boolean);

type Intent = { id: string; label: string; match: RegExp; ask: [string, RegExp][]; checklist: string[] };

const NAME: [string, RegExp] = ['What is your full name?', /\bmy name is\b/i];
const DOB: [string, RegExp] = ['What is your date of birth?', /\b(?:born|birthday|date of birth)\b/i];

const INTENTS: Record<Place, Intent[]> = {
  pharmacy: [
    { id: 'reaction', label: 'Reaction or side effect', match: /\b(?:reaction|side effects?|rash|hives)\b/i, ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Get the pharmacist now', 'Ask which medicine and when it was taken'] },
    { id: 'refill', label: 'Prescription refill', match: /\b(?:refill|running out|ran out|pills? left|more (?:pills|medicine|medication)|(?:no|zero) (?:more )?pills)\b/i, ask: [NAME, DOB, ['How many milligrams is it?', DOSES]], checklist: ['Find the prescription and refills left', 'Show the pickup time in writing'] },
    { id: 'pickup', label: 'Prescription pickup', match: /\b(?:pick ?up|picking up|ready)\b/i, ask: [NAME, DOB], checklist: ['Find the order', 'Show the price in writing'] },
    { id: 'cost', label: 'Cost or insurance', match: /\b(?:cost|price|insurance|copay|expensive|pay)\b/i, ask: [['Can you show me your insurance card?', /\binsurance card\b/i]], checklist: ['Show the price in writing', 'Check for a cheaper generic'] },
    { id: 'medicine-question', label: 'Question about a medicine', match: /\b(?:how (?:many|often|much)|take (?:it|this)|safe|(?:take|mix)\b.{0,80}?\btogether|with food)\b/i, ask: [['Which medicine is it?', MEDICINE]], checklist: ['Get the pharmacist', 'Write the instructions down'] },
  ],
  clinic: [
    { id: 'check-in', label: 'Check in for an appointment', match: /\b(?:appointment|check(?:ing)? in|here to see)\b/i, ask: [NAME, DOB], checklist: ['Find the appointment', 'Agree how to get their attention: do not call out the name'] },
    { id: 'symptom', label: 'New symptom', match: /\b(?:pain|hurts?|sick|fever|dizzy|rash|bleeding|breathe|breathing|cough|tight)\b/i, ask: [['When did it start?', /\b(?:since|for|ago|yesterday|today)\b/i], NAME, DOB], checklist: ['Tell a nurse about the symptom'] },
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
  const sentences = splitSentences(text);
  const details: Detail[] = [];
  const add = (label: string, value: string, from: number, critical = true) => {
    if (!details.some((d) => d.label === label && d.value.toLowerCase() === value.toLowerCase())) {
      details.push({ label, value, from, critical });
    }
  };

  let urgency: Intake['urgency'] = { level: 'routine', reason: 'No danger words found. Please read the message.', from: null };
  const denials = sentences.map((sentence, index) => isPlainDenial(sentence, sentences[index + 1]));
  const scan = (rules: [RegExp, string][], level: Urgency, deniable = true) => {
    sentences.forEach((sentence, from) => {
      for (const [pattern, reason] of rules) {
        if (!pattern.test(sentence)) continue;
        if (deniable && denials[from]) add('Customer says', quote(sentence), from);
        else if (urgency.level === 'routine') urgency = { level, reason, from };
      }
    });
  };
  scan(/\bpregnan/i.test(text) ? [...EMERGENCY, BLEEDING] : EMERGENCY, 'emergency');
  scan([LOW_SUPPLY], 'urgent', false);
  scan(URGENT, 'urgent');

  sentences.forEach((sentence, from) => {
    /** Takes the first match whose own clause has no "not" in it. A negated one is quoted. */
    const grab = (label: string, pattern: RegExp, critical = true) => {
      for (const match of sentence.matchAll(new RegExp(pattern.source, pattern.ignoreCase ? 'gi' : 'g'))) {
        const end = match.index + match[0].length;
        const before = sentence.slice(0, match.index).split(CLAUSE).at(-1) ?? '';
        const after = sentence.slice(end).split(CLAUSE)[0] ?? '';
        if (!NEGATION.test(before + ' ' + after)) return add(label, (match[1] ?? match[0]).trim(), from, critical);
        add('Customer says', quote(sentence), from);
      }
    };

    if (/\ballerg/i.test(sentence)) {
      const only = ONLY_ALLERGY.exec(sentence)?.[1];
      if (NO_ALLERGY.test(sentence)) add('Customer says', quote(sentence), from);
      else add('Allergy', only?.trim() ?? quote(sentence), from);
    } else {
      if (sentence.length > MAX_SENTENCE) return;
      const facts = ([['Medicine', MEDICINE], ['Symptom', SYMPTOMS], ['Dose', DOSES]] as const)
        .flatMap(([label, pattern]) => [...sentence.matchAll(pattern)].map(([word]) => ({ label, word })));
      const clear = isUnderstood(sentence) && facts.filter((fact) => fact.label === 'Dose').length <= 1;
      if (facts.length > 0 && !clear) add('Customer says', quote(sentence), from);
      if (clear) for (const { label, word } of facts) add(label, word, from);
    }
    if (sentence.length > MAX_SENTENCE) return;
    grab('Supply left', SUPPLY);
    grab('Name', /\b[Mm]y name is ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*)/);
    grab('Date of birth', /\b(?:born(?: on)?|birthday is|date of birth is)\s+([a-z]+ \d{1,2}(?:,? \d{4})?|\d{1,4}[/-]\d{1,2}[/-]\d{1,4})/i);
    grab('Appointment with', /\b(Dr\.? [A-Z][\w'-]+)/);
    grab('Time', /\b(?:at|by|around) (\d{1,2}(?::\d{2})?(?: ?[ap]\.?m\.?)?)(?![\d/])/i);
    grab('How long', new RegExp(`\\b(?:for|since) ((?:about |over )?${NUMBER} (?:hours?|days?|weeks?|months?|years?)|yesterday|last (?:night|week|month))`, 'i'));
    grab('Pain level', /\b((?:10|\d)(?: out of |\/)10)\b/i);
    grab('Going to', /\b(?:train|bus|ticket|trip|go|going|get) to ([A-Z]\w+(?: [A-Z]\w+)*)/);
    grab('Platform or gate', /\b((?:platform|track|gate) (?:\d+\w?|[A-Z]))\b/);
    // Getting an interpreter nobody wanted costs little. Missing a request costs a lot.
    if (/\b(?:do not|don't|dont) (?:need|want) (?:an? |the )?(?:ASL )?interpreter\b|\bno interpreter (?:needed|please)\b/i.test(sentence)) add('Customer says', quote(sentence), from);
    else if (/\binterpreter\b/i.test(sentence)) add('Asked for', 'ASL interpreter', from, false);
    for (const clause of sentence.split(/[,;]/)) {
      const contact = /\b(text|e-?mail) me\b/i.exec(clause);
      if (!contact) continue;
      if (NEGATION.test(clause)) add('Customer says', quote(sentence), from);
      else add('Contact by', /text/i.test(contact[0]) ? 'Text message' : 'Email', from, false);
    }
  });

  for (const { question, answer } of answers) {
    const label = ANSWER_LABEL[question];
    const readable = !(label === 'Date of birth' || label === 'Dose') || /\d/.test(answer);
    if (label && readable && !details.some((detail) => detail.label === label)) {
      add(label, answer.replace(/\.$/, ''), Math.max(0, sentences.indexOf(splitSentences(answer)[0] ?? '')));
    }
  }

  const asked = (rule: Intent, sentence: string) =>
    [...sentence.matchAll(new RegExp(rule.match.source, 'gi'))].some((match) => !JUST_NEGATED.test(sentence.slice(Math.max(0, match.index - 40), match.index)));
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
      .filter(([question, known]) => !new RegExp(known.source, 'i').test(text) && !answers.some((item) => item.question === question))
      .map(([question]) => question),
    checklist,
  };
}

/** Words the signer should check twice: medicines, doses, names, dates, numbers. */
export function criticalWords(text: string, place: Place): string[] {
  const { details, sentences } = buildIntake(text, place);
  const facts = details.filter((detail) => detail.critical && detail.value !== quote(sentences[detail.from] ?? '')).map((detail) => detail.value);
  return [...facts, ...[MEDICINE, DOSES, SYMPTOMS].flatMap((pattern) => [...text.matchAll(pattern)].map(([word]) => word))];
}

/** Problems that make a reply harder to read for someone whose first language is ASL. */
export function checkReply(text: string): string[] {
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
