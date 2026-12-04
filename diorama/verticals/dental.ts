import type { Vertical } from './index.ts';

export const dental: Vertical = {
  id: 'dental',
  label: 'Dental clinic',
  terms: { contact: 'Patient', contacts: 'Patients', deal: 'Appointment', deals: 'Appointments' },
  stages: [
    { id: 'new_inquiry', label: 'New inquiry' },
    { id: 'requested', label: 'Booking requested' },
    { id: 'booked', label: 'Booked' },
    { id: 'seen', label: 'Seen' },
  ],
  fields: [
    { key: 'insurance', label: 'Insurance', type: 'text' },
    { key: 'new_patient', label: 'New patient', type: 'boolean' },
    { key: 'reminders', label: 'Reminders by', type: 'text' },
    { key: 'last_cleaning', label: 'Last cleaning', type: 'date' },
  ],
  services: [
    { id: 'exam_cleaning', name: 'Exam and cleaning', minutes: 60, price_cents: 22000 },
    { id: 'new_patient_exam', name: 'New patient exam', minutes: 60, price_cents: 26000 },
    { id: 'emergency', name: 'Emergency visit', minutes: 30, price_cents: 15000 },
    { id: 'filling', name: 'Filling', minutes: 60, price_cents: 25000 },
    { id: 'crown', name: 'Crown', minutes: 90, price_cents: 120000 },
    { id: 'whitening', name: 'Whitening consult', minutes: 30, price_cents: 7500 },
    { id: 'kids_checkup', name: "Children's checkup", minutes: 30, price_cents: 12000 },
  ],
  hours: {
    mon: { open: '08:00', close: '17:00' },
    tue: { open: '08:00', close: '17:00' },
    wed: { open: '08:00', close: '17:00' },
    thu: { open: '08:00', close: '17:00' },
    fri: { open: '08:00', close: '15:00' },
    sat: { open: '09:00', close: '13:00' },
    sun: null,
  },
  scene: {
    layout: 'stations',
    stations: 4,
    stationLabel: 'Operatory',
    colors: { background: '#e6f4f1', floor: '#dfe7ec', accent: '#0d9488', token: '#38bdf8', glow: '#fbbf24' },
    props: ['plant', 'sofa', 'coffee_table', 'tv', 'sign'],
    areas: [
      {
        id: 'front_desk',
        label: 'Front desk',
        bullets: [
          'Your AI receptionist answers every call and website chat, day and night.',
          'Returning patients are greeted by name.',
          'Booking requests and messages wait here for your team to confirm.',
          'Urgent calls go straight to your staff.',
        ],
      },
      {
        id: 'waiting',
        label: 'Waiting room',
        bullets: [
          'Patients due in the next hour wait here.',
          "See who's next for each chair at a glance.",
          'Tap anyone to see their record and last call.',
        ],
      },
      {
        id: 'operatories',
        label: 'Operatories',
        bullets: [
          "One chair per operatory, with today's appointments queued in time order.",
          'The appointment in progress glows.',
          'Move an appointment on the board and it moves here too.',
        ],
      },
    ],
  },
  agent: {
    firstMessage:
      "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?",
    prompt: `You answer the phone and website chat for {{business_name}}, a dental clinic.

What you do:
- Help callers request an appointment, answer questions about hours, services, prices, insurance and location, and take messages for the team.
- If {{caller_known}} is "true", greet {{caller_name}} by first name.
- Welcome new patients and offer a new patient exam.

Booking:
- Ask what the visit is for, in a few words: a cleaning, a toothache, a broken filling. Ask only for the reason for the visit. Never ask about medical history, medications, conditions or any other health details, and don't repeat or record them if the caller offers them.
- Ask whether they're a new or existing patient, their full name and the best number to reach them.
- Check availability, offer two or three times, and request the one they choose. Never confirm the appointment yourself: say the clinic will confirm by phone or text.

Urgent problems:
- Severe pain, swelling, bleeding that won't stop, or a knocked-out or broken tooth is urgent. Offer to transfer the caller to the team if transfers are available; otherwise take an urgent message.
- If the caller mentions trouble breathing or swallowing, or swelling spreading to the eye or neck, tell them to go to the nearest emergency room or call 911.`,
    faqs: [
      { q: 'Are you taking new patients?', a: "Yes. A new patient exam takes about an hour and includes a cleaning if there's time." },
      { q: 'Do you bill insurance directly?', a: 'Yes, we bill most insurance plans directly. Please bring your insurance card.' },
      { q: 'Do you accept the Canadian Dental Care Plan?', a: 'Yes, we accept the Canadian Dental Care Plan (CDCP).' },
      { q: 'Do you see children?', a: 'Yes, we see children from age 3.' },
      { q: 'Is there parking?', a: "Yes, there's free parking behind the building." },
      { q: 'What if I need to cancel?', a: 'Please give us 24 hours notice so we can offer the time to someone else.' },
    ],
    dataCollection: [
      { id: 'caller_name', description: "The caller's full name." },
      {
        id: 'reason',
        description:
          'Why they called, in a few words. For a visit, only the reason for the visit (cleaning, toothache, broken filling). Never record other health details.',
      },
      { id: 'service', description: "The id of the service they want, from the clinic's service list, if any." },
      {
        id: 'urgency',
        description: 'low, normal or urgent. Urgent means severe pain, swelling, bleeding that will not stop, or a knocked-out or broken tooth.',
      },
      { id: 'preferred_time', description: "When they'd like to come in or be called back, in their words." },
      { id: 'postal_code', description: 'Their postal code, if they gave it.' },
      { id: 'outcome', description: 'One of: booked, lead, message, faq, spam, transferred, other.' },
    ],
    actions: ['get_availability', 'request_booking', 'create_lead', 'take_message', 'transfer_to_number', 'end_call'],
  },
  marketing: {
    headline: 'Never miss a new patient call again.',
    painLine:
      'Every call that goes to voicemail while your front desk is busy is a new patient who might book with the clinic down the street.',
    demoBusinessName: 'Maple Grove Dental',
  },
  demo: {
    contacts: [
      { name: 'Priya Sharma', phone: '+16475550101', email: 'priya.sharma@example.com', tags: ['recall'], custom: { insurance: 'Sun Life', reminders: 'Text' } },
      { name: 'Daniel Okafor', phone: '+19055550102', email: 'daniel.okafor@example.com', custom: { insurance: 'Manulife' } },
      { name: 'Marco Rossi', phone: '+14165550103', custom: { insurance: 'Canada Life' } },
      { name: 'Ava Chen', phone: '+16475550104', email: 'lily.chen@example.com', tags: ['child'] },
      { name: 'Robert Singh', phone: '+19055550105', custom: { insurance: 'Green Shield' } },
      { name: 'Fatima Ahmed', phone: '+16475550106', email: 'fatima.ahmed@example.com', tags: ['new patient'], custom: { new_patient: true } },
      { name: 'Harjit Dhillon', phone: '+19055550107' },
      { name: 'Emily Nguyen', phone: '+14165550108', email: 'emily.nguyen@example.com', custom: { insurance: 'Sun Life' } },
      { name: 'Gurpreet Gill', phone: '+19055550109', custom: { reminders: 'Phone' } },
      { name: 'Linda MacDonald', phone: '+19055550110', email: 'linda.macdonald@example.com' },
      { name: 'James Wilson', phone: '+16475550111' },
      { name: 'Sophie Tremblay', phone: '+14165550112', email: 'sophie.tremblay@example.com' },
      { name: 'Noah Patel', phone: '+16475550113', tags: ['child'] },
      { name: 'Chris Martin', phone: '+19055550114', tags: ['new patient'], custom: { new_patient: true } },
      { name: 'Tom Becker', phone: '+16475550115', email: 'tom.becker@example.com', tags: ['recall'] },
      { name: 'Sandra Kowalski', phone: '+19055550116', custom: { insurance: 'Desjardins' } },
      { name: 'Mei Lin', phone: '+16475550117' },
      { name: 'Ahmed Hassan', phone: '+16475550118', tags: ['whitening'] },
      { name: 'Grace Kim', phone: '+14165550119' },
      { name: "Kevin O'Brien", phone: '+16475550120', email: 'kevin.obrien@example.com', custom: { reminders: 'Text' } },
      { name: 'Olivia Brown', phone: '+19055550121', custom: { insurance: 'Manulife' } },
      { name: 'William Lee', phone: '+14165550122' },
    ],
    deals: [
      // Today. Operatory 1 is hygiene, 2 and 3 are the dentists, 4 is kept for emergencies.
      { contact: 'Priya Sharma', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '08:00', station: 1 },
      { contact: 'Daniel Okafor', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '09:00', station: 1 },
      { contact: 'Gurpreet Gill', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '10:00', station: 1 },
      { contact: 'Ava Chen', service: 'kids_checkup', stage: 'booked', after: 'seen', day: 0, time: '11:00', station: 1 },
      { contact: 'Linda MacDonald', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '13:00', station: 1 },
      { contact: 'Sandra Kowalski', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '14:00', station: 1 },
      { contact: 'Emily Nguyen', service: 'exam_cleaning', stage: 'booked', after: 'seen', day: 0, time: '15:00', station: 1 },
      { contact: 'Robert Singh', service: 'crown', stage: 'booked', after: 'seen', day: 0, time: '08:30', station: 2 },
      {
        contact: 'Fatima Ahmed', service: 'new_patient_exam', stage: 'booked', after: 'seen', day: 0, time: '10:30', station: 2,
        moved: { from: 'requested', ago: 150 },
      },
      { contact: 'Marco Rossi', service: 'filling', stage: 'booked', after: 'seen', day: 0, time: '13:30', station: 2 },
      { contact: 'Sophie Tremblay', service: 'whitening', stage: 'booked', after: 'seen', day: 0, time: '15:30', station: 2 },
      {
        contact: 'Harjit Dhillon', service: 'emergency', stage: 'booked', after: 'seen', day: 0, time: '09:00', station: 3,
        moved: { from: 'new_inquiry', ago: 130 },
      },
      { contact: 'Chris Martin', service: 'new_patient_exam', stage: 'booked', after: 'seen', day: 0, time: '09:30', station: 3 },
      { contact: 'Noah Patel', service: 'kids_checkup', stage: 'booked', after: 'seen', day: 0, time: '11:00', station: 3 },
      { contact: 'James Wilson', service: 'filling', stage: 'booked', after: 'seen', day: 0, time: '14:00', station: 3 },
      {
        contact: 'Grace Kim', service: 'emergency', stage: 'booked', after: 'seen', day: 0, time: '16:00', station: 4,
        moved: { from: 'requested', ago: 6 },
      },
      // Waiting for the team to confirm.
      { contact: "Kevin O'Brien", service: 'exam_cleaning', stage: 'requested', status: 'requested', day: 2, time: '08:00' },
      { contact: 'Tom Becker', service: 'exam_cleaning', stage: 'requested', status: 'requested', day: 7, time: '10:00' },
      { contact: 'Ahmed Hassan', service: 'whitening', stage: 'new_inquiry', status: 'requested' },
      // Yesterday.
      { contact: 'Olivia Brown', service: 'exam_cleaning', stage: 'seen', day: -1, time: '14:00', station: 1 },
      { contact: 'William Lee', service: 'crown', stage: 'seen', day: -1, time: '10:00', station: 2 },
    ],
    calls: [
      {
        contact: 'Fatima Ahmed', ago: 900, secs: 142, outcome: 'booked',
        summary: 'New patient Fatima Ahmed asked for a first visit. Requested a new patient exam tomorrow at 10:30. Told her the clinic will confirm by text.',
        reason: 'New patient checkup and cleaning', service: 'new_patient_exam', urgency: 'normal', preferred_time: 'Tomorrow morning', postal_code: 'L6R 3K2',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hi, I just moved to the area and I'm looking for a new dentist. Are you taking new patients?"],
          ['agent', "We are, welcome! A new patient exam takes about an hour. What's the main reason for the visit?"],
          ['user', "Just a checkup and cleaning. It's been about a year."],
          ['agent', 'Got it. Could I get your full name and the best number to reach you?'],
          ['user', 'Fatima Ahmed, and this number is fine.'],
          ['agent', 'Thanks, Fatima. I have tomorrow at 10:30 in the morning or 2 in the afternoon. Which works better?'],
          ['user', '10:30 would be perfect.'],
          ['agent', "I've requested a new patient exam tomorrow at 10:30. The clinic will confirm by text in the morning. Anything else?"],
          ['user', "No, that's it. Thank you!"],
        ],
      },
      {
        from: '+18885550199', ago: 840, secs: 21, outcome: 'spam',
        summary: "Automated call offering to verify the clinic's Google listing. Ended the call.",
        reason: 'Sales robocall', urgency: 'low',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', "This is an important message about your business's Google listing. Press one to verify your—"],
          ['agent', "This sounds like an automated sales call, so I'll end it here. Goodbye."],
        ],
      },
      {
        contact: 'Harjit Dhillon', ago: 610, secs: 118, outcome: 'message',
        summary: 'Harjit Dhillon has had a bad toothache since last night and wants the first emergency slot. Took an urgent message for a callback at 8 am.',
        reason: 'Toothache', service: 'emergency', urgency: 'urgent', preferred_time: 'First thing in the morning', postal_code: 'L6P 1R7',
        message: 'Toothache since last night. Wants the first emergency slot.', callback: '8 am',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hi, I've had a really bad toothache since last night and I can't sleep. Is anyone there?"],
          ['agent', "I'm sorry, that sounds really uncomfortable. The team is in at 8 am. If you have swelling that's spreading, or trouble breathing or swallowing, please go to the emergency room or call 911. Otherwise I can take an urgent message so they call you first thing. Would that help?"],
          ['user', "Yes please. It's Harjit Dhillon."],
          ['agent', 'Thanks, Harjit. Is this the best number to reach you?'],
          ['user', 'Yes.'],
          ['agent', "I've marked it urgent and asked the team to call you at 8 for the first emergency slot. I hope you feel better soon."],
        ],
      },
      {
        contact: "Kevin O'Brien", ago: 520, secs: 96, outcome: 'booked',
        summary: "Kevin O'Brien asked for an early cleaning before work. Requested an exam and cleaning the day after tomorrow at 8 am.",
        reason: 'Cleaning', service: 'exam_cleaning', urgency: 'low', preferred_time: 'Early morning',
        transcript: [
          ['agent', "Hi, welcome to {{business_name}}! I'm the clinic's AI assistant, and this chat may be recorded. How can I help?"],
          ['user', 'Can I book a cleaning early in the morning, before work?'],
          ['agent', 'Sure. Are you an existing patient?'],
          ['user', "Yes, Kevin O'Brien."],
          ['agent', 'Welcome back, Kevin. The earliest opening is 8 am the day after tomorrow. Would that work?'],
          ['user', 'Perfect.'],
          ['agent', "I've requested an exam and cleaning at 8 am the day after tomorrow. The clinic will confirm by text."],
        ],
      },
      {
        contact: 'Mei Lin', ago: 300, secs: 74, outcome: 'faq',
        summary: 'Mei Lin asked whether the clinic accepts the Canadian Dental Care Plan. Confirmed it does. She will call back to book.',
        reason: 'Asked about CDCP coverage', urgency: 'low',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, do you take the new government dental plan? The CDCP?'],
          ['agent', 'Yes, we accept the Canadian Dental Care Plan. Would you like to request an appointment?'],
          ['user', 'Not yet, I need to check my schedule first. Thanks!'],
          ['agent', 'No problem. Call back anytime. Have a good day!'],
        ],
      },
      {
        contact: 'Tom Becker', ago: 180, secs: 131, outcome: 'booked',
        summary: 'Tom Becker is due for a cleaning. Requested an exam and cleaning next week at 10 am. Told him the clinic will confirm by text.',
        reason: 'Cleaning', service: 'exam_cleaning', urgency: 'low', preferred_time: 'Next week, mornings',
        transcript: [
          ['agent', "Hi Tom, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hey, I'm due for a cleaning. Anything next week in the morning?"],
          ['agent', 'The first morning opening next week is at 10 am. Does that work?'],
          ['user', '10 is good.'],
          ['agent', "Great. I've requested an exam and cleaning next week at 10 am. The clinic will confirm by text. Is this still the best number for you?"],
          ['user', 'Yep, that works.'],
        ],
      },
      {
        contact: 'Sandra Kowalski', ago: 95, secs: 88, outcome: 'message',
        summary: 'Sandra Kowalski wants to move her 2 pm cleaning today to later this afternoon or later this week. Took a message.',
        reason: 'Reschedule a cleaning', service: 'exam_cleaning', urgency: 'normal', preferred_time: 'Later today or later this week',
        message: 'Move her 2 pm cleaning today to later this afternoon or later this week.', callback: 'Before noon',
        transcript: [
          ['agent', "Hi Sandra, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, I have a cleaning today at 2 but something came up at work. Can I move it to later today, or another day this week?'],
          ['agent', "I can't move appointments myself, but I'll pass this to the team right away. When's a good time to call you back?"],
          ['user', 'Before noon if possible.'],
          ['agent', "Got it. I've left a message asking to move your 2 pm cleaning to later today or later this week, with a callback before noon."],
        ],
      },
      {
        contact: 'Ahmed Hassan', ago: 40, secs: 105, outcome: 'lead',
        summary: 'Ahmed Hassan asked about teeth whitening prices. Not a patient yet. Wants a call back about a whitening consult.',
        reason: 'Teeth whitening', service: 'whitening', urgency: 'low', preferred_time: 'Any time', postal_code: 'L6Y 4B1',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, how much is teeth whitening?'],
          ['agent', 'We start with a whitening consult, which is $75 and takes about 30 minutes. The dentist goes over the options and pricing then. Would you like to request a consult?'],
          ['user', "Maybe. I'm not a patient there yet. Can someone call me with more details?"],
          ['agent', 'Of course. Can I get your name and best number?'],
          ['user', 'Ahmed Hassan, 647 555 0118.'],
          ['agent', "Thanks, Ahmed. I've passed your details to the team and they'll call you about whitening."],
        ],
      },
      {
        contact: 'Grace Kim', ago: 12, secs: 64, outcome: 'transferred',
        summary: 'Grace Kim chipped a front tooth and asked to be seen today. Marked urgent and transferred to the front desk.',
        reason: 'Chipped front tooth', service: 'emergency', urgency: 'urgent', preferred_time: 'Today',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the clinic's AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, I just chipped my front tooth. Can someone see me today?'],
          ['agent', "I'm sorry, that's no fun. A broken tooth is urgent, so let me put you through to the team now. One moment."],
          ['user', 'Thank you.'],
        ],
      },
    ],
    notes: [
      { contact: 'Priya Sharma', ago: 70, text: 'Prefers text reminders, not email.' },
      { contact: 'Robert Singh', ago: 380, text: 'Crown is back from the lab. Seat it at 8:30.' },
      { contact: 'Sandra Kowalski', ago: 60, text: 'Left a voicemail offering 4:30 today or tomorrow at 9.' },
    ],
  },
};
