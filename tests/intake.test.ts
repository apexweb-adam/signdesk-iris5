import { describe, expect, it } from 'vitest';
import { buildIntake, checkReply, splitSentences } from '../shared/intake.ts';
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
    expect(details).toEqual(expect.arrayContaining(['Appointment with: Dr. Rivera', 'Time: 2:30', 'How long: three days', 'Customer says: no fever', 'Medicine: metformin', 'Asked for: ASL interpreter']));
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
    "I can't walk without chest pain.", 'I am pregnant and bleeding.', "My face is numb and I can't move my arm.",
    'My child is missing.', 'I lost my son.', "I can't find my daughter.",
  ])('flags: %s', (text) => expect(level(text)).toBe('emergency'));

  it.each([
    'I do not have chest pain.', 'No chest pain.', 'I have no trouble breathing.', 'I never had a seizure.', 'I do not have chest pain or trouble breathing.',
    'I need a checkup.', 'I am pregnant.', 'My son lost his ticket.',
  ])('does not flag: %s', (text) => expect(level(text)).toBe('routine'));

  it('shows a denial to staff instead of dropping it', () => {
    expect(pairs('I do not have chest pain or trouble breathing.')).toEqual(['Customer says: no chest pain', 'Customer says: no trouble breathing']);
  });
});

describe('details', () => {
  it('keeps an allergy apart from a medicine', () => {
    expect(pairs('I take aspirin. I am allergic to penicillin and sulfa.', 'pharmacy')).toEqual(['Medicine: aspirin', 'Allergy: penicillin and sulfa']);
    expect(pairs('I am not allergic to penicillin.', 'pharmacy')).toEqual(['Customer says: no allergy to penicillin']);
    expect(pairs('I have no allergies.', 'pharmacy')).toEqual(['Customer says: no allergies']);
    expect(pairs('I do not take warfarin.', 'pharmacy')).toEqual(['Customer says: I do not take warfarin']);
    expect(pairs('I stopped taking lisinopril.', 'pharmacy')).toEqual(['Customer says: I stopped taking lisinopril']);
    expect(pairs('I stopped lisinopril and started metformin.', 'pharmacy')).toEqual(['Customer says: I stopped lisinopril and started metformin', 'Medicine: metformin']);
  });
  it('does not reverse a refusal or a denial', () => {
    expect(pairs("I don't need an interpreter.")).toEqual(['Customer says: no interpreter needed']);
    expect(pairs('I cannot understand without an interpreter.')).toEqual(['Asked for: ASL interpreter']);
    expect(card('I am not lost.', 'transit').intent.id).toBe('general');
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
  it.each(['', '   ', '....', '((((', 'a'.repeat(20_000), 'no '.repeat(4000)])('survives odd input %#', (text) => {
    expect(() => card(text)).not.toThrow();
  });
});

it('keeps "Dr. Rivera" in one sentence', () => {
  expect(splitSentences('I see Dr. Rivera. At 2 p.m. Thanks!')).toEqual(['I see Dr. Rivera.', 'At 2 p.m.', 'Thanks!']);
});

describe('checkReply', () => {
  it('accepts a short plain reply', () => expect(checkReply('Your refill will be ready in 20 minutes.')).toEqual([]));
  it.each([
    ['We will call your name.', /hearing/], ['Please call us tomorrow.', /hearing/], ['It needs prior authorization.', /prior authorization/],
    ['Because your insurance has not answered us yet we are not able to give you the medicine until some time tomorrow.', /Long sentence/],
  ])('warns about: %s', (text, note) => expect(checkReply(text).join()).toMatch(note));
});
