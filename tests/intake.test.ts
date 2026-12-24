import { describe, expect, it } from 'vitest';
import { buildIntake, checkReply, criticalWords, splitSentences } from '../shared/intake.ts';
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
    expect(details).toEqual(expect.arrayContaining(['Appointment with: Dr. Rivera', 'Time: 2:30', 'How long: three days', 'Customer says: I do not have a fever', 'Medicine: metformin', 'Asked for: ASL interpreter']));
    expect(intake.checklist[0]).toBe('Get medical or emergency help now');
    expect(intake.checklist[1]).toMatch(/interpreter/);
  });
  it('transit help', () => {
    const intake = byId('transit-help');
    expect(intake.intent.id).toBe('disruption');
    expect(intake.urgency.level).toBe('urgent');
    expect(intake.details).toContainEqual({ label: 'Going to', value: 'Albany', from: 0, critical: true });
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
    'I am pregnant and bleeding.', "My face is numb and I can't move my arm.",
    'My child is missing.', 'I lost my son.', "I can't find my daughter.",
  ])('flags: %s', (text) => expect(level(text)).toBe('emergency'));

  it.each([
    'I do not have chest pain.', 'No chest pain.', 'I have no trouble breathing.', 'I never had a seizure.', 'I do not have chest pain or trouble breathing.',
    "I'm not having chest pain.", "I don't have any chest pain.", 'No chest pain today.', 'My chest x-ray is ready.',
    'No fever or cough or chest pain.',
    'I need a checkup.', 'I am pregnant.', 'My son lost his ticket.',
  ])('does not flag: %s', (text) => expect(level(text)).toBe('routine'));

  it.each([
    'I did not have chest pain yesterday, today I do.', 'I never had chest pain, now I do.', 'I have never had a seizure, I am having one now.',
    "I didn't have chest pain yesterday but now I do.", "I didn't have chest pain today until an hour ago.", 'I do not have chest pain, wait yes I do.',
    'I had no chest pain yesterday.', 'I never had chest pain. Now I do.', 'I do not have chest pain. Wait, yes.', "No can't breathe.",
    'I am not bleeding heavily, I am pregnant.', 'I am pregnant. I am bleeding.', "He isn't breathing.", 'My arm is not moving.',
  ])('one word beyond a plain denial keeps the alert: %s', (text) => expect(level(text)).toBe('emergency'));

  it.each(['I have no insulin left.', 'I do not have any pills left.', 'I do not have two pills left, I have none.'])(
    'never talks down a low supply: %s', (text) => expect(level(text, 'pharmacy')).toBe('urgent'));

  it('shows a denial to staff word for word', () => {
    expect(pairs('I do not have chest pain or trouble breathing.')).toEqual(['Customer says: I do not have chest pain or trouble breathing']);
  });
});

describe('details', () => {
  it.each([
    ['I take aspirin. I am allergic to penicillin and sulfa.', ['Medicine: aspirin', 'Allergy: penicillin and sulfa']],
    ['I am allergic to penicillin, aspirin, and ibuprofen.', ['Allergy: penicillin, aspirin, and ibuprofen']],
    ['I have a penicillin allergy.', ['Allergy: I have a penicillin allergy']],
    ['My allergy is amoxicillin.', ['Allergy: My allergy is amoxicillin']],
    ['I am allergic to penicillin and I take metformin.', ['Allergy: I am allergic to penicillin and I take metformin']],
    ["I don't know if I have any allergies.", ["Allergy: I don't know if I have any allergies"]],
    ['I am not allergic to penicillin but I am allergic to sulfa.', ['Allergy: I am not allergic to penicillin but I am allergic to sulfa']],
    ['I am not allergic to penicillin.', ['Customer says: I am not allergic to penicillin']],
    ['I have no allergies.', ['Customer says: I have no allergies']],
  ])('never lists an allergy as a medicine: %s', (text, expected) => expect(pairs(text, 'pharmacy')).toEqual(expected));

  it.each([
    'I do not take warfarin', 'I cannot take ibuprofen', 'I stopped taking lisinopril', "I can't live without insulin", 'Penicillin gives me a rash',
    'Amoxicillin caused a rash', 'I had a bad reaction to amoxicillin', 'My doctor discontinued lisinopril', 'I avoid ibuprofen', 'My son has a fever',
    'I do not have two pills left, I have twenty',
    'Not 20 mg, 10 mg', 'Change from 10 mg to 20 mg', "I don't need an interpreter",
  ])('quotes instead of taking apart: %s', (text) => expect(pairs(`${text}.`, 'pharmacy')).toEqual([`Customer says: ${text}`]));

  it('takes the time and the place that were not ruled out', () => {
    expect(pairs('My appointment is not at 2:30, it is at 3:30.')).toContain('Time: 3:30');
    expect(pairs('My appointment is not at 2:30, it is at 3:30.')).not.toContain('Time: 2:30');
    expect(pairs('I am not going to Albany, I am going to Boston.', 'transit')).toEqual(['Customer says: I am not going to Albany, I am going to Boston', 'Going to: Boston']);
  });

  it('does not reverse a contact choice, a refusal or a lost report', () => {
    expect(pairs('Do not text me, email me.', 'pharmacy')).toEqual(['Customer says: Do not text me, email me', 'Contact by: Email']);
    expect(pairs('I cannot understand without an interpreter.')).toEqual(['Asked for: ASL interpreter']);
    expect(card('I am not lost.', 'transit').intent.id).toBe('general');
    expect(card('I do not have a reaction.', 'pharmacy').intent.id).toBe('general');
    expect(card('My child is missing.', 'transit').intent.id).toBe('lost');
  });
  it('reads name, birth date, pain and platform', () => {
    expect(pairs('My name is Ana Lopez. My date of birth is May 4, 1988. Pain is 7 out of 10.')).toEqual(['Name: Ana Lopez', 'Date of birth: May 4, 1988', 'Pain level: 7 out of 10']);
    expect(pairs('Is the bus to New York at platform 4?', 'transit')).toEqual(expect.arrayContaining(['Going to: New York', 'Platform or gate: platform 4']));
  });
  it('stops asking for what was already said', () => {
    expect(card('My name is Ana Lopez and I need a refill of my 20 mg pills. I was born May 4, 1988.', 'pharmacy').ask).toEqual([]);
  });
  it('never invents a request it did not see', () => {
    const intake = card('BOOK. My daughter and I read everyday together.', 'pharmacy');
    expect(intake.intent.id).toBe('general');
    expect(intake.details).toEqual([]);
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
    `no ${'a or an or any or '.repeat(200)}chest pain`, `no ${'fever or '.repeat(500)}chest pain`, 'trouble '.repeat(3000), 'pregnant '.repeat(3000), `I am allergic to ${'penicillin, '.repeat(500)}but no`,
  ])('survives odd input %#', (text) => {
    const started = performance.now();
    expect(() => [card(text), card(text, 'pharmacy')]).not.toThrow();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

it('keeps "Dr. Rivera" in one sentence', () => {
  expect(splitSentences('I see Dr. Rivera. At 2 p.m. Thanks!')).toEqual(['I see Dr. Rivera.', 'At 2 p.m.', 'Thanks!']);
});

it('marks the medicine and the dose for the signer, not a whole quoted sentence', () => {
  expect(criticalWords('I cannot take ibuprofen 200 mg.', 'pharmacy')).toEqual(['ibuprofen', '200 mg']);
});

describe('checkReply', () => {
  it('accepts a short plain reply', () => expect(checkReply('Your refill will be ready in 20 minutes.')).toEqual([]));
  it.each([
    ['We will call your name.', /hearing/], ['Please call us tomorrow.', /hearing/], ['It needs prior authorization.', /prior authorization/],
    ['Because your insurance has not answered us yet we are not able to give you the medicine until some time tomorrow.', /Long sentence/],
  ])('warns about: %s', (text, note) => expect(checkReply(text).join()).toMatch(note));
});
