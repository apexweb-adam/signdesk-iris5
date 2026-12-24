/**
 * Turns the signer's approved English into a card staff can act on.
 *
 * Rules only, no model: the same words always give the same card, every line
 * points at the sentence it came from, and nothing is inferred beyond the words.
 * When a rule is unsure about danger it flags it.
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
  [/\bchest\b(?:\s+\w+){0,3}\s+(?:pain|pressure|tight(?:ness)?|hurts?)\b|\bchest (?:pain|pressure|tightness)\b|\b(?:pain|pressure|tightness) in my chest\b/i, 'chest pain or tightness'],
  [/\b(?:can ?not|can't|cant) breathe\b|\b(?:trouble|difficulty|hard time) breathing\b|\bhard to breathe\b|\bshort(?:ness)? of breath\b|\bchoking\b/i, 'trouble breathing'],
  [/\b(?:throat|tongue|face)\b(?:\s+\w+){0,2}\s+(?:closing|swelling|swollen)\b/i, 'swelling of the face or throat'],
  [/\b(?:overdose|overdosed|took too many)\b/i, 'possible overdose'],
  [/\b(?:stroke|seizure|heart attack|unconscious|passed out|fainted|not breathing)\b/i, 'medical emergency'],
  [/\bbleeding (?:a lot|badly|heavily)\b|\b(?:heavy|severe) bleeding\b/i, 'heavy bleeding'],
  [/\bpregnan\w*\b.*\bbleed\w*|\bbleed\w*\b.*\bpregnan\w*/i, 'bleeding in pregnancy'],
  [/\b(?:face|arm|leg|side)\b(?:\s+\w+){0,3}\s+(?:numb|droop\w*|paraly[sz]ed)\b|\bnumb(?:ness)? (?:in|on) (?:my|one|the)\b|\b(?:can ?not|can't|cant) (?:move|feel) (?:my|one)\b|\bslurred\b/i, 'possible stroke signs'],
  [/\blost my (?:child|kids?|son|daughter|baby)\b|\b(?:child|kids?|son|daughter|baby|boy|girl|wife|husband|mother|father|mom|dad)\b (?:is|are|has gone|have gone|went) (?:missing|lost)\b|\b(?:can ?not|can't|cant) find my (?:child|kids?|son|daughter|baby|wife|husband|mother|father|mom|dad)\b/i, 'a person is missing'],
  [/\b(?:kill|hurt) myself\b|\bsuicid\w*/i, 'risk of self-harm'],
  [/\b(?:call 911|ambulance|emergency)\b/i, 'asked for emergency help'],
  [/\b(?:attacked|being followed|has a (?:gun|knife))\b/i, 'personal danger'],
];

const URGENT: [RegExp, string][] = [
  [/\b(?:no|zero|one|two|three|[0-3]) (?:more )?(?:pills?|tablets?|doses?)(?: left)?\b|\b(?:ran|run|running) out\b|\blast (?:pill|dose)\b/i, 'medicine is about to run out'],
  [/\b(?:in|at|to) the (?:hospital|emergency room|ER)\b/i, 'someone is in the hospital'],
  [/\b(?:getting|got) worse\b|\bsevere\b|\bhigh fever\b/i, 'symptom is severe or getting worse'],
  [/\b(?:rash|hives|side effects?|(?:bad|allergic) reaction)\b/i, 'possible reaction'],
  [/\blost my (?:medication|medicine|pills|insulin)\b/i, 'medicine is lost'],
  [/\b(?:right now|immediately|urgent(?:ly)?|as soon as possible|asap|tonight)\b/i, 'needed soon'],
];

const MEDICINES =
  'acetaminophen albuterol alprazolam amlodipine amoxicillin aspirin atorvastatin azithromycin benadryl bupropion cetirizine citalopram clonazepam clopidogrel duloxetine eliquis epinephrine epipen escitalopram fluoxetine furosemide gabapentin hydrochlorothiazide hydrocodone ibuprofen insulin levothyroxine lisinopril loratadine losartan meloxicam metformin metoprolol montelukast naproxen omeprazole oxycodone pantoprazole penicillin prednisone rosuvastatin semaglutide sertraline simvastatin tamsulosin tramadol trazodone tylenol warfarin xarelto zoloft'.split(' ');
const MEDICINE = new RegExp(`\\b(?:${MEDICINES.join('|')})\\b`, 'gi');
const DOSE = /\b\d+(?:\.\d+)?\s*(?:mg|milligrams?|mcg|micrograms?|ml|milliliters?|units?)\b/i;
const SYMPTOMS =
  /\b(?:fever|cough|rash|hives|dizz(?:y|iness)|nausea|vomiting|headache|migraine|sore throat|diarrhea|swelling|(?:stomach|back|ear|tooth|knee|neck|shoulder) ?(?:pain|ache))\b/gi;
const NUMBER = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)';

/**
 * True when the match is denied: "I do not have chest pain". A new subject
 * between the denial and the match ends its reach, so "I do not feel well, my
 * chest hurts" still flags.
 */
function isDenied(sentence: string, index: number): boolean {
  const clause = sentence.slice(0, index).split(/[,;:]|\bbut\b/i).at(-1) ?? '';
  const denial = /\b(?:no|not|never|without|don't|doesn't|didn't|isn't|haven't|hasn't|dont)\b(?!\s+(?:sure|know|only|just))/gi;
  const last = [...clause.matchAll(denial)].at(-1);
  if (!last) return false;
  // "I can't walk without chest pain" says there is pain.
  if (/without/i.test(last[0]) && /\b(?:can ?not|can't|cant|couldn't|not|never|no|hard|unable)\b/i.test(clause.slice(0, last.index))) return false;
  const between = clause.slice(last.index + last[0].length);
  return !/\b(?:I|my|it|he|she|we|they|there|because|and|if|know|sure|stop|sleep)\b/i.test(between) && between.split(/\s+/).length <= 8;
}

/** "I stopped taking lisinopril", but not "I stopped lisinopril and started metformin". */
function isStopped(sentence: string, index: number): boolean {
  const between = /\b(?:stopped|quit|used to|(?:took|taken) (?:me )?off)\b((?:(?!\b(?:stopped|quit|started?|now|but|switched)\b).)*)$/i.exec(sentence.slice(0, index));
  return between !== null && !/\b(?:I|because)\b/i.test(between[1] ?? '');
}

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
    { id: 'refill', label: 'Prescription refill', match: /\b(?:refill|running out|ran out|pills? left|more (?:pills|medicine|medication))\b/i, ask: [NAME, DOB, ['How many milligrams is it?', DOSE]], checklist: ['Find the prescription and refills left', 'Show the pickup time in writing'] },
    { id: 'pickup', label: 'Prescription pickup', match: /\b(?:pick ?up|picking up|ready)\b/i, ask: [NAME, DOB], checklist: ['Find the order', 'Show the price in writing'] },
    { id: 'cost', label: 'Cost or insurance', match: /\b(?:cost|price|insurance|copay|expensive|pay)\b/i, ask: [['Can you show me your insurance card?', /\binsurance card\b/i]], checklist: ['Show the price in writing', 'Check for a cheaper generic'] },
    { id: 'medicine-question', label: 'Question about a medicine', match: /\b(?:how (?:many|often|much)|take (?:it|this)|safe|(?:take|mix)\b.*\btogether|with food)\b/i, ask: [['Which medicine is it?', MEDICINE]], checklist: ['Get the pharmacist', 'Write the instructions down'] },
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
    { id: 'lost', label: 'Lost item or person', match: /\b(?:(?<!\bnot )lost|missing|left my|forgot|stolen)\b/i, ask: [['What does it look like?', /\b(?:black|blue|red|green|white|brown|small|big)\b/i]], checklist: ['File a lost report', 'Take a text or email contact, not a phone number to call'] },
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
  const scan = (rules: [RegExp, string][], level: Urgency) => {
    sentences.forEach((sentence, from) => {
      for (const [pattern, reason] of rules) {
        // Every occurrence counts: "no chest pain yesterday, chest pain now" must flag.
        for (const match of sentence.matchAll(new RegExp(pattern.source, 'gi'))) {
          if (isDenied(sentence, match.index)) add('Customer says', `no ${match[0]}`, from);
          else if (urgency.level === 'routine') urgency = { level, reason, from };
        }
      }
    });
  };
  scan(EMERGENCY, 'emergency');
  scan(URGENT, 'urgent');

  sentences.forEach((sentence, from) => {
    const grab = (label: string, pattern: RegExp, critical = true) => {
      const match = pattern.exec(sentence);
      if (match) add(label, (match[1] ?? match[0]).trim(), from, critical);
    };

    const allergy = /\ballerg(?:ic to|y to|ies to)\s+([^.,;!?]+)/i.exec(sentence);
    if (allergy?.[1]) {
      const denied = isDenied(sentence, allergy.index);
      add(denied ? 'Customer says' : 'Allergy', denied ? `no allergy to ${allergy[1]}` : allergy[1], from);
    } else if (/\b(?:no|any) (?:known )?allergies\b/i.test(sentence)) {
      add('Customer says', 'no allergies', from);
    }
    const allergyEnd = allergy ? allergy.index + allergy[0].length : -1;
    for (const match of sentence.matchAll(MEDICINE)) {
      if (allergy && match.index >= allergy.index && match.index < allergyEnd) continue;
      // Quoted, not reworded: "did not get", "do not take" and "stopped" need different action.
      if (isDenied(sentence, match.index) || isStopped(sentence, match.index)) add('Customer says', sentence.replace(/\.$/, ''), from);
      else add('Medicine', match[0], from);
    }
    for (const match of sentence.matchAll(SYMPTOMS)) {
      if (isDenied(sentence, match.index)) add('Customer says', `no ${match[0]}`, from);
      else add('Symptom', match[0], from);
    }
    grab('Dose', DOSE);
    grab('Supply left', new RegExp(`\\b((?:no|zero|${NUMBER}) (?:more )?(?:pills?|tablets?|doses?) left)\\b`, 'i'));
    grab('Name', /\b[Mm]y name is ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*)/);
    grab('Date of birth', /\b(?:born(?: on)?|birthday is|date of birth is)\s+([a-z]+ \d{1,2}(?:,? \d{4})?|\d{1,4}[/-]\d{1,2}[/-]\d{1,4})/i);
    grab('Appointment with', /\b(Dr\.? [A-Z][\w'-]+)/);
    grab('Time', /\b(?:at|by|around) (\d{1,2}(?::\d{2})?(?: ?[ap]\.?m\.?)?)(?![\d/])/i);
    grab('How long', new RegExp(`\\b(?:for|since) ((?:about |over )?${NUMBER} (?:hours?|days?|weeks?|months?|years?)|yesterday|last (?:night|week|month))`, 'i'));
    grab('Pain level', /\b((?:10|\d)(?: out of |\/)10)\b/i);
    grab('Going to', /\b(?:train|bus|ticket|trip|go|going|get) to ([A-Z]\w+(?: [A-Z]\w+)*)/);
    grab('Platform or gate', /\b((?:platform|track|gate) (?:\d+\w?|[A-Z]))\b/);
    if (/\b(?:do not|don't|dont) (?:need|want) (?:an? |the )?(?:ASL )?interpreter\b|\bno interpreter (?:needed|please)\b/i.test(sentence)) add('Customer says', 'no interpreter needed', from);
    else if (/\binterpreter\b/i.test(sentence)) add('Asked for', 'ASL interpreter', from, false);
    if (/\btext me\b/i.test(sentence)) add('Contact by', 'Text message', from, false);
    if (/\bemail me\b/i.test(sentence)) add('Contact by', 'Email', from, false);
  });

  for (const { question, answer } of answers) {
    const label = ANSWER_LABEL[question];
    if (label && !details.some((detail) => detail.label === label)) {
      add(label, answer.replace(/\.$/, ''), Math.max(0, sentences.indexOf(splitSentences(answer)[0] ?? '')));
    }
  }

  const intent = INTENTS[place].find((rule) => rule.match.test(text)) ?? GENERAL;
  const checklist = [...intent.checklist];
  const has = (label: string) => details.find((detail) => detail.label === label);
  const allergy = has('Allergy');
  if (allergy) checklist.unshift(`Check the allergy: ${allergy.value}`);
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
