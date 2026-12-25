import { describe, expect, it } from 'vitest';
import { buildIntake, checkReply, EMERGENCY, criticalParts, splitSentences } from '../shared/intake.ts';
import { SCENARIOS, type Place } from '../shared/scenarios.ts';

const card = (text: string, place: Place = 'clinic') => buildIntake(text, place);
const pairs = (text: string, place?: Place) => card(text, place).details.map((detail) => `${detail.label}: ${detail.value}`);
const level = (text: string, place?: Place) => card(text, place).urgency.level;

describe('bundled scenarios', () => {
  const byId = (id: string) => {
    const scenario = SCENARIOS.find((item) => item.id === id)!;
    return buildIntake(scenario.sentences.join(' '), scenario.place);
  };
  it('pharmacy refill', () => {
    const intake = byId('pharmacy-refill');
    expect(intake.intent.id).toBe('refill');
    expect(intake.urgency).toMatchObject({ level: 'urgent', from: 2 });
    expect(intake.details.map((d) => `${d.label}: ${d.value}`)).toEqual([
      'Medicine: I need to refill my lisinopril, 10 milligrams.', 'Medicine: I have two pills left.', 'Allergies: I am allergic to penicillin.', 'Contact: Please text me when it is ready.',
    ]);
    expect(intake.ask).toEqual(['What is your full name?', 'What is your date of birth?']);
    expect(intake.checklist[0]).toMatch(/allergies/);
    expect(intake.checklist.at(-1)).toMatch(/^Agree in writing/);
  });
  it('clinic intake', () => {
    const intake = byId('clinic-intake');
    expect(intake.intent.id).toBe('check-in');
    expect(intake.urgency).toMatchObject({ level: 'emergency', reason: 'Mentions chest pain or tightness', from: 1 });
    expect(intake.details.map((d) => `${d.label}: ${d.value}`)).toEqual([
      'Appointment: I have an appointment at 2:30 with Dr. Rivera.', 'Health: My chest has felt tight for three days.', 'Health: I do not have a fever.', 'Medicine: I take metformin.', 'Interpreter: I want an ASL interpreter for the visit.',
    ]);
    expect(intake.checklist[0]).toBe('Get medical or emergency help now');
    expect(intake.checklist[1]).toMatch(/interpreter/);
  });
  it('transit help', () => {
    const intake = byId('transit-help');
    expect(intake.intent.id).toBe('disruption');
    expect(intake.urgency.level).toBe('urgent');
    expect(intake.details[0]).toEqual({ label: 'Trip', value: 'My train to Albany was canceled.', from: 0 });
    expect(intake.details).toHaveLength(5);
  });
});

describe('danger words', () => {
  it.each([
    'I have chest pain.', 'My chest really hurts.', "I can't breathe.", 'I cannot breathe well.', 'My throat is swelling.', 'I took too many pills.',
    'Someone is unconscious.', 'Please call 911.', 'I want to hurt myself.',
    // A denial about something else must not hide the danger.
    'I do not feel well, my chest hurts.', 'I do not feel good I have chest pain.', "I can't sleep because of chest pain.",
    'I do not know if it is chest pain.', 'It is not just chest pain.', 'No fever but I have trouble breathing.',
    'I had no chest pain yesterday, today I have chest pain.', 'I could not sleep and have chest pain.',
    'No, I have chest pain.', 'The chest pain does not stop.', 'I have not eaten and there is chest pressure.',
    "I can't walk without chest pain.", 'I cannot take a deep breath without chest pain.', 'No relief from chest pain.', 'No relief from fever or chest pain.', 'I do not want to wait or chest pain.', 'Never had this before chest pain.',
    'Pain in chest.', 'I am not able to breathe.', 'My lips are swelling and I need my EpiPen.', 'No fever chest pain.', 'I do not have a fever chest pain.', 'No rash chest is tight.', 'No trouble sleeping hard to breathe.',
    // Phones type a curly apostrophe, and pasted text can hide characters.
    'I can’t breathe.', 'She isn’t breathing.', 'My arm isn’t moving.', 'I canʼt find my son.', 'I cant breathe.', 'He isnt breathing.', 'chest pa​in',
    'I do not have pain but tight chest.', 'I do not have pain and tight chest.', 'I have no fever or pain but tight chest.', 'It is not hard but short breath.',
    'I do not have face but tongue swelling.', 'No fever, trouble breathing.', 'There is no ambulance.',
    'My chest, it hurts.', 'I have pain in the left side of my chest.', 'I want to die.', 'I have seizures.', 'She keeps passing out.', 'He is fainting.', 'I have taken too many pills.',
    'I am pregnant and bleeding.', "My face is numb and I can't move my arm.",
    'My child is missing.', 'My child is not missing.', 'I lost my son.', "I can't find my daughter.",
  ])('flags: %s', (text) => expect(level(text)).toBe('emergency'));

  it.each([
    'I do not have chest pain.', 'No chest pain.', 'I have no trouble breathing.', 'I have no seizures.', 'I don’t have chest pain.', 'I do not have chest pain or trouble breathing.',
    "I'm not having chest pain.", "I don't have any chest pain.", 'No chest pain today.', 'No fever or cough or chest pain.',
    'I do not have chest pain. I take metformin.', 'I do not have chest pain. No fever.', 'No chest pain. Hello.',
  ])('lowers a plain denial to Check, never to No alert: %s', (text) => expect(level(text)).toBe('check'));

  it.each([
    'My chest x-ray is ready.', 'I need a checkup.', 'I am pregnant.', 'My son lost his ticket.',
  ])('does not flag: %s', (text) => expect(level(text)).toBe('routine'));

  it.each([
    'I did not have chest pain yesterday, today I do.', 'I never had chest pain, now I do.', 'I have never had a seizure, I am having one now.',
    "I didn't have chest pain yesterday but now I do.", "I didn't have chest pain today until an hour ago.", 'I do not have chest pain, wait yes I do.',
    'I had no chest pain yesterday.', 'I never had chest pain. Now I do.', 'I do not have chest pain. Wait, yes.', "No can't breathe.",
    'I am not bleeding heavily, I am pregnant.', 'I never had a seizure.',
    'I do not have chest pain. Yesterday I did.', 'I do not have chest pain. Only when I walk.', 'I did not have chest pain. This morning it started.', 'I do not have chest pain. That is wrong.',
    'I am pregnant. I am bleeding.', "He isn't breathing.", 'My arm is not moving.',
  ])('one word beyond a plain denial keeps the alert: %s', (text) => expect(level(text)).toBe('emergency'));

  it.each(['I have no insulin left.', 'I do not have any pills left.', 'I do not have two pills left, I have none.'])(
    'never talks down a low supply: %s', (text) => expect(level(text, 'pharmacy')).toBe('urgent'));

  it('does not call a large supply low', () => {
    for (const text of ['I have twenty-two pills left.', 'I have twenty two pills left.', 'I have 1,2 pills.']) expect(level(text, 'pharmacy')).toBe('routine');
  });

  it('shows the sentence behind an alert, and one that may take a denial back', () => {
    expect(pairs('Someone is unconscious.')).toEqual(['Danger word: Someone is unconscious.']);
    expect(pairs('I do not have chest pain. Only when I walk.')).toEqual(['Health: I do not have chest pain.', 'Customer says: Only when I walk.']);
  });

  const DANGERS = [
    'chest pain', 'chest pressure', 'trouble breathing', 'a seizure', 'a stroke', 'a heart attack', 'heavy bleeding', 'an overdose', 'slurred speech', 'swelling of my face', 'numbness in my arm', 'a swollen tongue', 'suicidal thoughts', 'shortness of breath',
  ];
  const NOS = ['I do not have X.', "I don't have X.", 'I don\u2019t have X.', 'I dont have X.', 'No X.', 'I have no X.', "I haven't had X.", 'I never had X.', 'There is no X.', "It isn't X.", 'It is really not X.', 'X? No.', 'Not X.', 'I am without X.', 'No sign of X today.', "I wouldn't say X."];
  it.each(DANGERS)('no wording of a denial hides: %s', (danger) => {
    for (const no of NOS) expect(level(no.replace('X', danger)), no).not.toBe('routine');
  });
  const CLAUSES: [string, string, string][] = [
    ['My chest', 'is', 'hurting'], ['He', 'is', 'choking'], ['My throat', 'is', 'closing'], ['She', 'is', 'overdosing'], ['He', 'is', 'having a seizure'], ['He', 'is', 'unconscious'], ['He', 'is', 'passing out'], ['She', 'is', 'bleeding heavily'],
    ['My arm', 'is', 'numb'], ['My speech', 'is', 'slurred'], ['My child', 'is', 'missing'], ['My mom', 'is', 'lost'], ['I', 'am', 'suicidal'], ['I', 'am', 'hurting myself'], ['This', 'is', 'an emergency'], ['I', 'am', 'being followed'], ['I', 'was', 'attacked'],
    ['My child', 'has', 'gone missing'], ['He', 'has', 'a gun'], ['He', 'has', 'a knife'], ['The pain', 'is', 'getting worse'], ['My mother', 'is', 'in the hospital'],
  ];
  const TURNS = ['S A not R.', "S isn't R.", 'S isn\u2019t R.', 'S A never R.', 'S A no longer R.', 'S A not really R.', 'S A not getting R.', 'I do not think S A R.', 'It is not true that S A R.', 'S A R? No.', 'S did not say S A R.', 'S does not have R.', "S doesn't have R.", 'S has no R.'];
  it('has a denied example for every emergency rule', () => {
    const said = [...DANGERS, ...CLAUSES.map((clause) => clause.join(' '))];
    for (const [pattern, name] of EMERGENCY) expect(said.some((text) => pattern.test(text)), name).toBe(true);
  });
  it.each(CLAUSES)('no wording of a denial hides: %s %s %s', (subject, verb, rest) => {
    for (const turn of TURNS) {
      const text = turn.replaceAll('S ', `${subject} `).replace(/\bA\b/, verb).replace(/\bR\b/, rest);
      expect(level(text), text).not.toBe('routine');
    }
  });
  it.each(['My mom never went missing.', 'My dad did not go missing.', 'He does not have a gun.', 'It is not getting any worse.', "I'm not hurting myself.", 'I did not lose my insulin.'])('no wording of a denial hides: %s', (text) => expect(level(text)).not.toBe('routine'));
  it('says what the words mention, never that it is true', () => {
    expect(card('My mother is not in the hospital.').urgency.reason).toBe('Mentions the hospital');
    expect(card('I need to reschedule. I do not want an interpreter.').checklist.join()).not.toMatch(/Book/);
  });

  it.each([
    "My throat isn't swelling.", 'My throat isn\u2019t swelling.', "My lips aren't swollen.", "My throat isn't closing.", "My tongue doesn't feel swollen.", "My face isn't numb.", "My face isn't drooping.", "My arm isn't paralyzed.",
    'My throat is really not swelling.', "My child hasn't gone missing.", "My child wasn't missing.", "I didn't faint.", "I didn't lose my son.", "I'm not suicidal.", "She hasn't been bleeding.", 'I did not pass out.', "I didn't choke.",
  ])('no wording of a denial hides: %s', (text) => expect(level(text)).not.toBe('routine'));
  it.each(["My arm's numb.", "My throat's swelling.", 'I do not have chest pain. I take metformin. Oops, yes I do.'])('flags: %s', (text) => expect(level(text)).toBe('emergency'));
});

describe('the card only repeats the customer', () => {
  it.each([
    ['I am allergic to penicillin and I take metformin.', 'Allergies'], ['I have a penicillin allergy.', 'Allergies'], ['I am allergic to none.', 'Allergies'], ['I am not allergic to penicillin.', 'Allergies'],
    ['I do not take warfarin.', 'Medicine'], ['My doctor discontinued lisinopril.', 'Medicine'], ['Not 20 mg, 10 mg.', 'Medicine'], ['I take 2\u00BD mg warfarin.', 'Medicine'],
    ['My son has a fever.', 'Health'], ['I am pregnant.', 'Health'], ['Penicillin gives me a rash.', 'Health'], ['MY NAME IS NOT JOHN.', 'Name'], ['I was not born on 8/10/1990.', 'Date of birth'],
    ['My appointment is not at 2:30, it is at 3:30.', 'Appointment'], ["Please don't text me.", 'Contact'], ['My train to Boston is late.', 'Trip'], ['Not 2:30.', 'Customer says'],
  ])('files a sentence under its topic, word for word: %s', (text, topic) => expect(pairs(text, 'pharmacy')).toEqual([`${topic}: ${text}`]));

  it('keeps every sentence and its order, so a correction is always read after what it corrects', () => {
    const facts = ['I take metformin 500 mg.', 'My appointment is at 2:30.', 'I am allergic to egg.', 'My name is Sam.', 'I am going to Rye.', 'Please text me.', 'I want an ASL interpreter.', 'I have two pills left.', 'I have a high fever.'];
    const later = ['Not 500 mg.', 'Not 2:30.', 'Not egg.', 'Not Sam, Dan.', 'Not Rye, Yonkers.', 'Email only.', 'I brought my own.', 'Sorry, twenty.', 'No fever.', 'That was last year.', 'They are for my father.', 'Yes.', 'No.'];
    for (const fact of facts) {
      for (const change of later) {
        const said = [fact, 'I need help.', change, fact];
        expect(card(said.join(' ')).details.map((detail) => detail.value)).toEqual(said);
      }
    }
  });

  it('changes no character of a quote, marked or not', () => {
    for (const text of ['I can\u2019t wait \u2014 my son\u2019s 10\u201320 mg.', 'Family: \u{1F468}\u200D\u{1F469}\u200D\u{1F467} need  help.', 'I do n\u200Bot take warf\u00ADarin.', 'Me llamo Jos\u00E9.']) {
      expect(card(text).details.map((detail) => detail.value).join(' ')).toBe(text);
      expect(criticalParts(text).join('')).toBe(text);
    }
    expect(criticalParts('I do n\u200Bot')[1]).toBe('n\u200Bot');
  });

  it('leaves off only a greeting', () => {
    expect(pairs('Hi, I am Deaf. Thank you. Yes. Hello!')).toEqual(['Customer says: Yes.']);
  });

  it.each(['No interpreter.', "I don't want any interpreter.", 'No interpreter, thank you.', 'I do not need your interpreter.', 'Please cancel the interpreter.', 'I already have an interpreter.', 'I cannot understand without an interpreter.'])(
    'does not turn it into a request for an interpreter: %s', (text) => {
      expect(pairs(text)).toEqual([`Interpreter: ${text}`]);
      expect(card(text).checklist[0]).toMatch(/^If they want an interpreter/);
    });
  it('does not reverse a contact choice, a refusal or a request', () => {
    expect(card('Please don\u2019t text me.', 'pharmacy').checklist.join()).toMatch(/Agree in writing/);
    expect(card('I do not want to cancel.').intent.id).toBe('general');
    expect(card('I am not lost.', 'transit').intent.id).toBe('general');
    expect(card('I do not have a reaction.', 'pharmacy').intent.id).toBe('general');
    expect(card('My child is missing.', 'transit').intent.id).toBe('lost');
    expect(card('I have no pills left.', 'pharmacy').intent.id).toBe('refill');
  });
  it('stops asking for what was already said', () => {
    expect(card('My name is Ana Lopez and I need a refill of my 20 mg pills. I was born May 4, 1988.', 'pharmacy').ask).toEqual([]);
  });
  it('never invents a request it did not see', () => {
    const intake = card('BOOK. My daughter and I read everyday together.', 'pharmacy');
    expect(intake.intent.id).toBe('general');
    expect(intake.details.map((d) => `${d.label}: ${d.value}`)).toEqual(['Customer says: BOOK.', 'Customer says: My daughter and I read everyday together.']);
    expect(intake.urgency.level).toBe('routine');
  });
  it('is deterministic, and every detail points at a real sentence', () => {
    for (const { sentences, place } of SCENARIOS) {
      const text = sentences.join(' ');
      const intake = buildIntake(text, place);
      expect(buildIntake(text, place)).toEqual(intake);
      for (const detail of intake.details) expect(intake.sentences[detail.from]).toBe(detail.value);
    }
  });
  it.each(['', '   ', '....', '((((', 'a'.repeat(20_000), 'no '.repeat(4000),
    `no ${'chest pain or '.repeat(1000)}chest pain`, 'pregnant '.repeat(15_000), 'bleeding '.repeat(15_000), 'take '.repeat(15_000), 'not at 2 '.repeat(15_000),
    `no ${'a or an or any or '.repeat(200)}chest pain`, `no ${'fever or '.repeat(500)}chest pain`, 'trouble '.repeat(3000), `1${'.'.repeat(60_000)}a`, `1${'!'.repeat(60_000)}a`, `I take ${'x'.repeat(60_000)}n't`, `My name is ${'Ana '.repeat(10_000)}`, 'My name is Ana. '.repeat(3000), 'I take metformin. '.repeat(3000), 'pregnant '.repeat(3000), `I am allergic to ${'penicillin, '.repeat(500)}but no`,
  ])('survives odd input %#', (text) => {
    const started = performance.now();
    expect(() => [card(text), card(text, 'pharmacy'), criticalParts(text), checkReply(text)]).not.toThrow();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

it('has staff read the allergies whenever they come up', () => {
  for (const text of ['I have a penicillin allergy.', 'I am not allergic to latex.', 'I have no allergies.', 'I am allergic to penicillin.']) expect(card(text, 'pharmacy').checklist[0]).toMatch(/allergies/);
});

it('keeps "Dr. Rivera" in one sentence', () => {
  expect(splitSentences('I see Dr. Rivera. At 2 p.m. Thanks!')).toEqual(['I see Dr. Rivera.', 'At 2 p.m.', 'Thanks!']);
});

it.each([
  ['I cannot take ibuprofen 200 mg.', ['cannot', 'ibuprofen', '200 mg']],
  ['I need 30 pills.', ['30']],
  ["I didn't take it.", ["didn't"]],
  ['I can\u2019t take 1,000 mg.', ['can\u2019t', '1,000 mg']],
  ['My name is Ana Lopez and I took it twice.', ['Ana Lopez', 'twice']],
  ['I have zero pills left.', ['zero']],
  ['My name is Ana Lopez.', ['Ana Lopez']],
  ['I have twenty-two pills left.', ['twenty', 'two']],
])('marks what the signer should check twice: %s', (text, expected) => {
  const parts = criticalParts(text);
  expect(parts.filter((_, index) => index % 2)).toEqual(expected);
  expect(parts.join('')).toBe(text);
});

describe('checkReply', () => {
  it('accepts a short plain reply', () => expect(checkReply('Your refill will be ready in 20 minutes.')).toEqual([]));
  it.each([
    ['We will call your name.', /hearing/], ['Please call us tomorrow.', /hearing/], ['It needs prior authorization.', /prior authorization/],
    ['Because your insurance has not answered us yet we are not able to give you the medicine until some time tomorrow.', /Long sentence/],
  ])('warns about: %s', (text, note) => expect(checkReply(text).join()).toMatch(note));
});
