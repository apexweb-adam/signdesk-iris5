export type Place = 'pharmacy' | 'clinic' | 'transit';

export const PLACES: Record<Place, { label: string; staff: string; hint: string }> = {
  pharmacy: {
    label: 'Pharmacy',
    staff: 'Pharmacist',
    hint: 'A Deaf customer at a pharmacy counter: prescriptions, refills, medication names, doses, allergies.',
  },
  clinic: {
    label: 'Clinic',
    staff: 'Front desk',
    hint: 'A Deaf patient checking in at a medical clinic: appointments, symptoms, medication, ASL interpreter.',
  },
  transit: {
    label: 'Transit',
    staff: 'Station staff',
    hint: 'A Deaf traveler at a train or bus station help desk: trains, platforms, delays, emergencies.',
  },
};

export interface Scenario {
  id: string;
  place: Place;
  title: string;
  /** What the signer says. Simulated in demo mode; signed by the avatar when a key is live. */
  sentences: string[];
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'pharmacy-refill',
    place: 'pharmacy',
    title: 'Refill before it runs out',
    sentences: [
      'Hi, I am Deaf.',
      'I need to refill my lisinopril, 10 milligrams.',
      'I have two pills left.',
      'I am allergic to penicillin.',
      'Please text me when it is ready.',
    ],
  },
  {
    id: 'clinic-intake',
    place: 'clinic',
    title: 'Check in with a symptom',
    sentences: [
      'I have an appointment at 2:30 with Dr. Rivera.',
      'My chest has felt tight for three days.',
      'I do not have a fever.',
      'I take metformin.',
      'I want an ASL interpreter for the visit.',
    ],
  },
  {
    id: 'transit-help',
    place: 'transit',
    title: 'Missed the announcement',
    sentences: [
      'My train to Albany was canceled.',
      'I did not hear the announcement.',
      'My mother is in the hospital there.',
      'I need to arrive tonight.',
      'Which platform do I go to now?',
    ],
  },
];

/** Real signers, openly licensed. SignDesk never claims to know what IRIS 5 will say about these. */
export interface RealClip {
  id: string;
  title: string;
  file: string;
  signer: string;
  credit: string;
  license: string;
  source: string;
  /** English published by the clip's own author, when there is one. */
  published: string | null;
}

export const REAL_CLIPS: RealClip[] = [
  {
    id: 'real-book',
    title: 'Reading with my daughter',
    file: 'samples/real-book.mp4',
    signer: 'Richard Goodrow',
    credit: 'Richard Goodrow, Wikimedia Commons',
    license: 'CC BY 3.0',
    source: 'https://commons.wikimedia.org/wiki/File:ASL_BOOK.ogv',
    published: 'BOOK. B-O-O-K. My daughter and I read everyday together. BOOK.',
  },
  {
    id: 'real-cdc',
    title: 'Public health message',
    file: 'samples/real-cdc.mp4',
    signer: 'Amy E. Peterson, M.Ed., Certified Deaf Interpreter',
    credit: 'Centers for Disease Control and Prevention',
    license: 'Public domain (US government)',
    source: 'https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_Parents_Supporting_Children.webm',
    published: null,
  },
];

export interface QuickReply {
  id: string;
  text: string;
}

const COMMON: QuickReply[] = [
  { id: 'wait', text: 'Please wait. I will be right back.' },
  { id: 'interpreter', text: 'I am getting an ASL interpreter for you.' },
];

export const QUICK_REPLIES: Record<Place, QuickReply[]> = {
  pharmacy: [
    { id: 'ready-20', text: 'Your refill will be ready in 20 minutes.' },
    { id: 'dob', text: 'What is your date of birth?' },
    { id: 'text-you', text: 'I will text you when it is ready.' },
    { id: 'pharmacist', text: 'The pharmacist wants to talk with you.' },
    ...COMMON,
  ],
  clinic: [
    { id: 'checked-in', text: 'You are checked in.' },
    { id: 'nurse-now', text: 'A nurse will see you now.' },
    { id: 'pain', text: 'Does it hurt right now?' },
    { id: 'dob', text: 'What is your date of birth?' },
    ...COMMON,
  ],
  transit: [
    { id: 'next-train', text: 'You can take the next train. I will write down the platform.' },
    { id: 'ticket-ok', text: 'Your ticket is still good. You do not pay again.' },
    { id: 'show-you', text: 'Follow me. I will show you.' },
    { id: 'help-coming', text: 'Help is coming now.' },
    ...COMMON,
  ],
};

/** Cards a signer can hold up without signing to the camera or typing. */
export const SIGNER_CARDS = [
  { id: 'emergency', label: 'Emergency', text: 'EMERGENCY. I am Deaf. Please call 911 for me now.' },
  { id: 'interpreter', label: 'I want an interpreter', text: 'I am Deaf. I want a qualified ASL interpreter for this conversation.' },
] as const;

export const SIGNER_ANSWERS = ['Yes', 'No', 'I do not understand. Please say it another way.'] as const;
