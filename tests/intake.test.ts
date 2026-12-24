import { describe, expect, it } from 'vitest';
import { buildIntake, checkReply, criticalParts, splitSentences } from '../shared/intake.ts';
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
      'Medicine: lisinopril', 'Dose: 10 milligrams', 'Supply left: two pills left', 'Allergy: penicillin', 'Contact by: Text message',
    ]);
    expect(intake.ask).toEqual(['What is your full name?', 'What is your date of birth?']);
    expect(intake.checklist[0]).toBe('Check the allergy: penicillin');
  });
  it('clinic intake', () => {
    const intake = byId('clinic-intake');
    expect(intake.intent.id).toBe('check-in');
    expect(intake.urgency).toMatchObject({ level: 'emergency', reason: 'chest pain or tightness', from: 1 });
    const details = intake.details.map((d) => `${d.label}: ${d.value}`);
    expect(details).toEqual(expect.arrayContaining(['Appointment with: Dr. Rivera', 'Time: 2:30', 'Customer says: My chest has felt tight for three days', 'Customer says: I do not have a fever', 'Medicine: metformin', 'Asked for: ASL interpreter']));
    expect(intake.checklist[0]).toBe('Get medical or emergency help now');
    expect(intake.checklist[1]).toMatch(/interpreter/);
  });
  it('transit help', () => {
    const intake = byId('transit-help');
    expect(intake.intent.id).toBe('disruption');
    expect(intake.urgency.level).toBe('urgent');
    expect(intake.details).toContainEqual({ label: 'Going to', value: 'Albany', from: 0, critical: true });
    expect(intake.details.map((d) => d.value)).toContain('I did not hear the announcement');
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

  it('always shows the sentence behind an alert, and one that may take a denial back', () => {
    expect(pairs('Someone is unconscious.')).toEqual(['Customer says: Someone is unconscious']);
    expect(pairs('I do not have chest pain. Only when I walk.')).toEqual(['Customer says: I do not have chest pain', 'Customer says: Only when I walk']);
  });

  it('shows a denial to staff word for word', () => {
    expect(pairs('I do not have chest pain or trouble breathing.')).toEqual(['Customer says: I do not have chest pain or trouble breathing']);
  });
});

describe('details', () => {
  it.each([
    ['I take aspirin. I am allergic to penicillin and sulfa.', ['Medicine: aspirin', 'Allergy: penicillin and sulfa']],
    ['I am allergic to penicillin, aspirin, and ibuprofen.', ['Allergy: penicillin, aspirin, and ibuprofen']],
    ...['none', "penicillin, wait, that isn't right", 'penicillin, actually wrong', 'penicillin, sorry false alarm', 'something in soap'].map((text): [string, string[]] => [`I am allergic to ${text}.`, [`Customer says: I am allergic to ${text}`]]),
    ['I am allergic to peanuts, shellfish, and latex.', ['Allergy: peanuts, shellfish, and latex']],
    ['I have a penicillin allergy.', ['Customer says: I have a penicillin allergy']],
    ['My allergy is amoxicillin.', ['Customer says: My allergy is amoxicillin']],
    ['I am allergic to penicillin and I take metformin.', ['Customer says: I am allergic to penicillin and I take metformin']],
    ["I don't know if I have any allergies.", ["Customer says: I don't know if I have any allergies"]],
    ['I am not allergic to penicillin but I am allergic to sulfa.', ['Customer says: I am not allergic to penicillin but I am allergic to sulfa']],
    ['I am not allergic to penicillin.', ['Customer says: I am not allergic to penicillin']],
    ["I'm not allergic to anything except penicillin.", ["Customer says: I'm not allergic to anything except penicillin"]],
    ['I have no allergies.', ['Customer says: I have no allergies']],
  ])('never lists an allergy as a medicine: %s', (text, expected) => expect(pairs(text, 'pharmacy')).toEqual(expected));

  it.each([
    'I do not take warfarin', 'I cannot take ibuprofen', 'I stopped taking lisinopril', "I can't live without insulin", 'Penicillin gives me a rash',
    'Amoxicillin caused a rash', 'I had a bad reaction to amoxicillin', 'My doctor discontinued lisinopril', 'I avoid ibuprofen', 'My son has a fever',
    'I do not have two pills left, I have twenty',
    'Not 20 mg, 10 mg', 'Change from 10 mg to 20 mg', "I don't need an interpreter",
    'I take .5 mg clonazepam', 'I take 5-10 mg oxycodone', 'I take 2 1/2 mg warfarin', 'I take 2½ mg warfarin', 'I have twenty-two pills left', 'I take ten milligrams of warfarin',
    "Please don't text me", "I don't want to go to Albany", "I can't come at 2:30", "I don't have two pills left", 'My appointment is not at 2:30, it is at 3:30',
    'I do not want to get on the bus and go to Boston', 'I do not want to cancel and come at 5', 'I am not going to Albany, I am going to Boston', 'Do not text me, email me',
    'My name is Ana and I need help', 'MY NAME IS NOT JOHN', 'MY TRAIN TO NOT ALBANY WAS CANCELED', 'I WANT TO GO TO BED', 'My name is Ana Or Maria', 'I have an appointment with Dr. Not Rivera',
  ])('quotes instead of taking apart: %s', (text) => expect(pairs(`${text}.`, 'pharmacy')).toEqual([`Customer says: ${text}`]));

  it.each([
    ['I take metformin 1,000 mg.', ['Medicine: metformin', 'Dose: 1,000 mg']],
    ['I use 1,500 units insulin.', ['Dose: 1,500 units', 'Medicine: insulin']],
    ['I take aspirin and metformin.', ['Medicine: aspirin', 'Medicine: metformin']],
    ['I have a fever and a cough since yesterday.', ['Symptom: fever', 'Symptom: cough', 'How long: yesterday']],
    ['I am going to Boston.', ['Going to: Boston']],
    ['My name is Jos\u00E9 N\u00FA\u00F1ez.', ['Name: Jos\u00E9 N\u00FA\u00F1ez']],
    ['I was born on 8/10/1990.', ['Date of birth: 8/10/1990']],
    ['Please email me when it is ready.', ['Contact by: Email']],
  ])('lists the facts of a sentence it fully understands: %s', (text, expected) => expect(pairs(text)).toEqual(expected));

  it.each([
    ['My name is Ana Lopez. Sorry, Maria Lopez.', ['Customer says: My name is Ana Lopez', 'Customer says: Sorry, Maria Lopez']],
    ['I take metformin. That was last year.', ['Customer says: I take metformin', 'Customer says: That was last year']],
    ['I am allergic to penicillin. I mean sulfa.', ['Customer says: I am allergic to penicillin', 'Customer says: I mean sulfa']],
    ['My name is Ana Lopez. My name is Maria Lopez.', ['Customer says: My name is Ana Lopez', 'Customer says: My name is Maria Lopez']],
    ['My appointment is at 2:30. My appointment is at 3:30.', ['Customer says: My appointment is at 2:30', 'Customer says: My appointment is at 3:30']],
    ['I take metformin 500 mg. I take lisinopril 10 mg.', ['Customer says: I take metformin 500 mg', 'Customer says: I take lisinopril 10 mg']],
    ['I take warfarin. I have a cough. They are for my father.', ['Customer says: I take warfarin', 'Customer says: I have a cough', 'Customer says: They are for my father']],
    ['I take metformin. My name is Ana Lopez. That was my old medicine.', ['Customer says: I take metformin', 'Customer says: My name is Ana Lopez', 'Customer says: That was my old medicine']],
    ['I take metformin. I am pregnant. My metformin is finished.', ['Customer says: I take metformin', 'Customer says: I am pregnant', 'Customer says: My metformin is finished']],
    ['I am allergic to penicillin, never mind.', ['Customer says: I am allergic to penicillin, never mind']],
    ['I am allergic to penicillin. I have no allergies.', ['Customer says: I am allergic to penicillin', 'Customer says: I have no allergies']],
    ['I have a high fever. No fever.', ['Customer says: I have a high fever', 'Customer says: No fever']],
    ['My chest hurts. I take metformin. No chest pain.', ['Customer says: My chest hurts', 'Medicine: metformin', 'Customer says: No chest pain']],
  ])('lists no fact that the next sentence may take back: %s', (text, expected) => expect(pairs(text)).toEqual(expected));

  it.each([
    ['My appointment is tomorrow at 2:30.', ['Day: tomorrow', 'Time: 2:30']],
    ['I take 10mg lisinopril twice a day.', ['Dose: 10mg', 'Medicine: lisinopril', 'How often: twice a day']],
    ['I have a high fever.', ['Symptom: high fever']],
    ['My chest hurts.', ['Symptom: chest hurts']],
    ['I am pregnant.', ['Customer says: I am pregnant']],
  ])('drops no word that matters: %s', (text, expected) => expect(pairs(text)).toEqual(expected));

  it.each(['No interpreter.', "I don't want any interpreter.", 'No interpreter, thank you.', 'I do not need your interpreter.', 'Please cancel the interpreter.', 'I already have an interpreter.', 'I cannot understand without an interpreter.'])(
    'does not turn it into a request for an interpreter: %s', (text) => {
      expect(pairs(text)).toEqual([`Customer says: ${text.replace(/\.$/, '')}`]);
      expect(card(text).checklist[0]).toBe('Ask in writing if they want an ASL interpreter');
    });
  it.each(['I want an ASL interpreter for the visit.', 'I am Deaf. I want a qualified ASL interpreter for this conversation.', 'Can I have an interpreter?'])(
    'gets an interpreter: %s', (text) => {
      expect(pairs(text)).toEqual(['Asked for: ASL interpreter']);
      expect(card(text).checklist[0]).toMatch(/^Get a qualified/);
    });

  it('does not reverse a contact choice, a refusal or a request', () => {
    expect(card('Please don\u2019t text me.', 'pharmacy').checklist.join()).not.toMatch(/text message/);
    expect(card('I do not want to cancel.').intent.id).toBe('general');
    expect(card('I am not lost.', 'transit').intent.id).toBe('general');
    expect(card('I do not have a reaction.', 'pharmacy').intent.id).toBe('general');
    expect(card('My child is missing.', 'transit').intent.id).toBe('lost');
    expect(card('I have no pills left.', 'pharmacy').intent.id).toBe('refill');
  });
  it('reads name, birth date, pain and platform', () => {
    expect(pairs('My name is Ana Lopez. My date of birth is May 4, 1988. Pain is 7 out of 10.')).toEqual(['Name: Ana Lopez', 'Date of birth: May 4, 1988', 'Pain level: 7 out of 10']);
    expect(pairs('Is the bus to New York at platform 4?', 'transit')).toEqual(['Customer says: Is the bus to New York at platform 4?']);
  });
  it('stops asking for what was already said', () => {
    expect(card('My name is Ana Lopez and I need a refill of my 20 mg pills. I was born May 4, 1988.', 'pharmacy').ask).toEqual([]);
  });
  it('never invents a request it did not see', () => {
    const intake = card('BOOK. My daughter and I read everyday together.', 'pharmacy');
    expect(intake.intent.id).toBe('general');
    expect(intake.details.map((d) => `${d.label}: ${d.value}`)).toEqual(['Customer says: BOOK', 'Customer says: My daughter and I read everyday together']);
    expect(intake.urgency.level).toBe('routine');
  });
  it('is deterministic, and every detail points at a real sentence', () => {
    for (const { sentences, place } of SCENARIOS) {
      const text = sentences.join(' ');
      const intake = buildIntake(text, place);
      expect(buildIntake(text, place)).toEqual(intake);
      for (const detail of intake.details) expect(intake.sentences[detail.from]).toBeDefined();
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

it('asks about allergies whenever they come up and none is listed', () => {
  for (const text of ['I have a penicillin allergy.', 'I am not allergic to latex.', 'I have no allergies.']) expect(card(text, 'pharmacy').checklist).toContain('Ask in writing about allergies');
  expect(card('I am allergic to penicillin.', 'pharmacy').checklist[0]).toBe('Check the allergy: penicillin');
});

it('keeps "Dr. Rivera" in one sentence', () => {
  expect(splitSentences('I see Dr. Rivera. At 2 p.m. Thanks!')).toEqual(['I see Dr. Rivera.', 'At 2 p.m.', 'Thanks!']);
});

it.each([
  ['I cannot take ibuprofen 200 mg.', ['cannot', 'ibuprofen', '200 mg']],
  ['I need 30 pills.', ['30']],
  ["I didn't take it.", ["didn't"]],
  ['I can\u2019t take 1,000 mg.', ["can't", '1,000 mg']],
  ['My name is Ana Lopez and I took it twice.', ['Ana Lopez', 'twice']],
  ['I have zero pills left.', ['zero']],
  ['My name is Ana Lopez.', ['Ana Lopez']],
  ['I have twenty-two pills left.', ['twenty', 'two']],
])('marks what the signer should check twice: %s', (text, expected) => {
  const parts = criticalParts(text);
  expect(parts.filter((_, index) => index % 2)).toEqual(expected);
  expect(parts.join('')).toBe(text.replace('\u2019', "'"));
});

describe('checkReply', () => {
  it('accepts a short plain reply', () => expect(checkReply('Your refill will be ready in 20 minutes.')).toEqual([]));
  it.each([
    ['We will call your name.', /hearing/], ['Please call us tomorrow.', /hearing/], ['It needs prior authorization.', /prior authorization/],
    ['Because your insurance has not answered us yet we are not able to give you the medicine until some time tomorrow.', /Long sentence/],
  ])('warns about: %s', (text, note) => expect(checkReply(text).join()).toMatch(note));
});
