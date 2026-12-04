import type { Vertical } from './index.ts';

export const contractor: Vertical = {
  id: 'contractor',
  label: 'General contractor',
  terms: { contact: 'Client', contacts: 'Clients', deal: 'Project', deals: 'Projects' },
  stages: [
    { id: 'new_lead', label: 'New lead' },
    { id: 'requested', label: 'Visit requested' },
    { id: 'site_visit', label: 'Site visit' },
    { id: 'quoted', label: 'Quote sent' },
    { id: 'in_progress', label: 'In progress' },
    { id: 'complete', label: 'Complete' },
  ],
  fields: [
    { key: 'project_type', label: 'Project type', type: 'text' },
    { key: 'budget', label: 'Budget ($)', type: 'number' },
    { key: 'permit', label: 'Permit needed', type: 'boolean' },
    { key: 'start_window', label: 'Start window', type: 'text' },
  ],
  // minutes is the length of the estimate visit the agent can book, not the project.
  services: [
    { id: 'site_visit', name: 'Site visit and estimate', minutes: 60, price_cents: 0 },
    { id: 'kitchen', name: 'Kitchen renovation', minutes: 60, price_cents: 4500000 },
    { id: 'bathroom', name: 'Bathroom renovation', minutes: 60, price_cents: 2200000 },
    { id: 'basement', name: 'Basement finishing', minutes: 60, price_cents: 3800000 },
    { id: 'deck', name: 'Deck build', minutes: 60, price_cents: 1400000 },
    { id: 'repairs', name: 'Repairs and small jobs', minutes: 120, price_cents: 60000 },
  ],
  hours: {
    mon: { open: '07:00', close: '17:00' },
    tue: { open: '07:00', close: '17:00' },
    wed: { open: '07:00', close: '17:00' },
    thu: { open: '07:00', close: '17:00' },
    fri: { open: '07:00', close: '17:00' },
    sat: { open: '08:00', close: '12:00' },
    sun: null,
  },
  scene: {
    layout: 'street',
    stations: 0,
    stationLabel: 'Crew',
    colors: { background: '#e0e7ff', floor: '#cbd5e1', accent: '#ea580c', token: '#0f172a', glow: '#facc15' },
    props: ['trees', 'lamps', 'truck', 'cones'],
    areas: [
      {
        id: 'front_desk',
        label: 'Office',
        bullets: [
          "Your AI receptionist answers while you're on a job site.",
          'New leads come in with the project, budget and address.',
          'Site visit requests wait here for you to confirm.',
        ],
      },
      {
        id: 'pipeline',
        label: 'Main street',
        bullets: [
          'One building per stage, from new lead to complete.',
          'Each client stands outside the building for their stage.',
          'Move a project on the board and its client walks down the street.',
        ],
      },
      {
        id: 'job_sites',
        label: 'Job sites',
        bullets: [
          'Projects in progress, with their start dates.',
          'Tap a project for the client, the quote and the last call.',
          'Finished projects collect at the end of the street.',
        ],
      },
    ],
  },
  agent: {
    firstMessage:
      "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?",
    prompt: `You answer the phone and website chat for {{business_name}}, a general contractor doing home renovations.

What you do:
- Help callers book a free site visit and estimate, answer questions about services and the service area, and take messages.
- If {{caller_known}} is "true", greet {{caller_name}} by first name. If they're calling about a project in progress, take a message for the project lead.

New projects:
- Ask what they want done, the address with postal code, a rough budget if they have one, when they'd like to start, and their name and best number.
- Don't quote prices for projects. Every project gets a written quote after the site visit.
- Offer site visit times from the availability check. Never confirm a visit yourself: say the office will confirm.`,
    faqs: [
      { q: 'Do you give free estimates?', a: 'Yes, site visits and estimates are free.' },
      { q: 'Do you handle permits?', a: 'Yes, we pull the permits and book the inspections for you.' },
      { q: 'Are you insured?', a: 'Yes, we carry liability insurance and WSIB coverage.' },
      { q: 'How long does a kitchen renovation take?', a: 'Most kitchens take 4 to 8 weeks once work starts, depending on the design and materials.' },
      { q: 'Do you offer a warranty?', a: 'Yes, our workmanship is covered for 2 years.' },
    ],
    dataCollection: [
      { id: 'caller_name', description: "The caller's full name." },
      { id: 'reason', description: 'Why they called, in a few words: the project, or the question.' },
      { id: 'service', description: "The id of the service they want, from the company's service list, if any." },
      { id: 'urgency', description: 'low, normal or urgent. Urgent means active damage, like a leak, or a safety problem.' },
      { id: 'preferred_time', description: 'When they want the site visit, the project start, or a call back, in their words.' },
      { id: 'postal_code', description: 'The postal code of the property.' },
      { id: 'outcome', description: 'One of: booked, lead, message, faq, spam, transferred, other.' },
    ],
    actions: ['get_availability', 'request_booking', 'create_lead', 'take_message', 'transfer_to_number', 'end_call'],
  },
  marketing: {
    headline: 'Win the job before the next contractor calls back.',
    painLine: "Homeowners call three contractors and hire the first one who picks up. You can't pick up from a roof.",
    demoBusinessName: 'Northline Renovations',
  },
  demo: {
    contacts: [
      { name: 'Alex Morgan', phone: '+19055550150', email: 'alex.morgan@example.com', address: '22 Lacewood Cres, Brampton, ON L6Z 3M4', custom: { project_type: 'Kitchen', budget: 50000, permit: false } },
      { name: 'Diane Fischer', phone: '+16475550151', address: '5 Tribune Dr, Brampton, ON L7A 4K3', custom: { project_type: 'Basement', budget: 40000, permit: true } },
      { name: 'Ben Carter', phone: '+16475550152', email: 'ben.carter@example.com', address: '47 Brickstone Cir, Brampton, ON L6R 3C5', custom: { project_type: 'Kitchen', start_window: 'Spring' } },
      { name: 'Rhea Kapoor', phone: '+19055550153', address: '11 Lockwood Rd, Brampton, ON L6P 2W1', custom: { project_type: 'Bathroom', budget: 25000 } },
      { name: 'Jason Liu', phone: '+14165550154', email: 'jason.liu@example.com', address: '302 Thomas St, Mississauga, ON L5M 1Y8', custom: { project_type: 'Deck' } },
      { name: 'Monica Silva', phone: '+19055550155', email: 'monica.silva@example.com', address: '64 Conestoga Dr, Brampton, ON L6Z 4N5', custom: { project_type: 'Bathroom' } },
      { name: "Frank O'Neill", phone: '+16475550156', address: '9 Royal Palm Dr, Brampton, ON L6Z 1P8', custom: { project_type: 'Deck', permit: true } },
      { name: 'Leila Haddad', phone: '+16475550157', email: 'leila.haddad@example.com', address: '18 Cedarbrook Rd, Brampton, ON L6S 2W2', custom: { project_type: 'Basement', budget: 45000 } },
      { name: 'Erin Walsh', phone: '+19055550158', address: '31 Botavia Downs Dr, Brampton, ON L6X 4N3' },
      { name: 'Victor Chen', phone: '+16475550159', address: '2 Kingknoll Dr, Brampton, ON L6Y 5A2' },
      { name: 'Hannah Brooks', phone: '+19055550160', email: 'hannah.brooks@example.com', address: '57 Trailside Walk, Brampton, ON L6S 6H6', custom: { project_type: 'Bathroom' } },
      { name: 'Sam Okoye', phone: '+16475550161', email: 'sam.okoye@example.com', address: '8 Pathway Dr, Brampton, ON L6T 2T6', custom: { project_type: 'Basement' } },
      { name: 'Nadia Rahman', phone: '+16475550162', address: '40 Sky Harbour Dr, Brampton, ON L6Y 0C5', custom: { project_type: 'Kitchen', budget: 50000, start_window: 'After the holidays' } },
      { name: 'Luis Ortega', phone: '+19055550163', address: '13 Dawnridge Trl, Brampton, ON L6Z 1Y2', custom: { project_type: 'Repairs' } },
      { name: 'Peter Novak', phone: '+16475550164', address: '72 Leander St, Brampton, ON L6S 3M1', custom: { project_type: 'Deck', start_window: 'Spring' } },
    ],
    deals: [
      // Site visits.
      { contact: 'Ben Carter', service: 'kitchen', stage: 'site_visit', day: 0, time: '10:00', title: 'Kitchen renovation' },
      { contact: 'Rhea Kapoor', service: 'bathroom', stage: 'site_visit', day: 0, time: '15:00', title: 'Main bathroom remodel' },
      { contact: 'Jason Liu', service: 'deck', stage: 'site_visit', day: 1, time: '09:00', title: 'Backyard deck' },
      // Waiting for the office to confirm a visit.
      { contact: 'Hannah Brooks', service: 'bathroom', stage: 'requested', status: 'requested', day: 2, time: '08:00', title: 'Ensuite bathroom' },
      { contact: 'Sam Okoye', service: 'basement', stage: 'requested', status: 'requested', day: 3, time: '16:00', title: 'Basement finishing' },
      // New leads.
      { contact: 'Nadia Rahman', service: 'kitchen', stage: 'new_lead', title: 'Kitchen and pantry' },
      { contact: 'Luis Ortega', service: 'repairs', stage: 'new_lead', title: 'Drywall patch and two doors' },
      { contact: 'Peter Novak', service: 'deck', stage: 'new_lead', title: 'Deck replacement' },
      // Quotes out.
      { contact: 'Monica Silva', service: 'bathroom', stage: 'quoted', title: 'Bathroom with walk-in shower', value_cents: 2450000, moved: { from: 'site_visit', ago: 1440 } },
      { contact: "Frank O'Neill", service: 'deck', stage: 'quoted', title: 'Two-level deck', value_cents: 1650000 },
      { contact: 'Leila Haddad', service: 'basement', stage: 'quoted', title: 'Basement with rec room and bath', value_cents: 4200000 },
      // Under way and finished. scheduled_at is the start date.
      { contact: 'Alex Morgan', service: 'kitchen', stage: 'in_progress', day: -14, time: '08:00', title: 'Kitchen renovation', value_cents: 4800000, moved: { from: 'quoted', ago: 20160 } },
      { contact: 'Diane Fischer', service: 'basement', stage: 'in_progress', day: -21, time: '08:00', title: 'Basement finishing', value_cents: 3600000 },
      { contact: 'Erin Walsh', service: 'deck', stage: 'complete', day: -30, time: '08:00', title: 'Cedar deck', value_cents: 1300000 },
      { contact: 'Victor Chen', service: 'repairs', stage: 'complete', day: -6, time: '13:00', title: 'Railing and stair repair', value_cents: 85000 },
    ],
    calls: [
      {
        contact: 'Peter Novak', ago: 1100, secs: 97, outcome: 'lead',
        summary: 'Peter Novak wants to replace his old deck in the spring. Logged as a new lead for a site visit later in the season.',
        reason: 'Deck replacement', service: 'deck', urgency: 'low', preferred_time: 'Spring', postal_code: 'L6S 3M1',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "My deck is falling apart. I want to replace it in the spring. Is it too early to call?"],
          ['agent', 'Not at all, spring books up early. Can I get the address and your name?'],
          ['user', 'Peter Novak, 72 Leander Street.'],
          ['agent', "Thanks, Peter. I've added you as a new lead, and the office will reach out to set up a site visit closer to spring."],
        ],
      },
      {
        from: '+18555550197', ago: 820, secs: 17, outcome: 'spam',
        summary: 'Automated call about duct cleaning. Ended the call.',
        reason: 'Sales robocall', urgency: 'low',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hello! This is a courtesy call about your home air ducts—'],
          ['agent', "This sounds like an automated sales call, so I'll end it here. Goodbye."],
        ],
      },
      {
        contact: 'Sam Okoye', ago: 700, secs: 140, outcome: 'booked',
        summary: 'Sam Okoye wants to finish his basement. Requested a site visit in three days at 4 pm, after work.',
        reason: 'Basement finishing', service: 'basement', urgency: 'low', preferred_time: 'After work', postal_code: 'L6T 2T6',
        transcript: [
          ['agent', "Hi, welcome to {{business_name}}! I'm the AI assistant, and this chat may be recorded. How can I help?"],
          ['user', "I'd like to finish my basement. Can someone come take a look?"],
          ['agent', 'Sure, site visits and estimates are free. What time of day suits you?'],
          ['user', 'After work, around 4.'],
          ['agent', 'I have 4 pm in three days. Can I get your name, number and address?'],
          ['user', 'Sam Okoye, 647 555 0161, 8 Pathway Drive.'],
          ['agent', "Thanks, Sam. I've requested a site visit in three days at 4 pm. The office will confirm by text."],
        ],
      },
      {
        contact: 'Alex Morgan', ago: 380, secs: 71, outcome: 'message',
        summary: 'Alex Morgan, whose kitchen is in progress, asked whether the countertop install is still on for this week. Took a message for the project lead.',
        reason: 'Countertop install date', service: 'kitchen', urgency: 'normal', preferred_time: 'Today',
        message: 'Is the countertop install still on for this week?', callback: 'Any time today',
        transcript: [
          ['agent', "Hi Alex, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, just checking the countertop install is still happening this week.'],
          ['agent', "I don't have the install schedule, but I'll pass this to your project lead right now. When's a good time to call you back?"],
          ['user', 'Any time today.'],
          ['agent', "Done. They'll call you back today about the countertops."],
        ],
      },
      {
        contact: 'Luis Ortega', ago: 300, secs: 88, outcome: 'lead',
        summary: 'Luis Ortega needs a drywall patch and two interior doors replaced. Logged as a new lead.',
        reason: 'Drywall patch and two doors', service: 'repairs', urgency: 'low', preferred_time: 'Next two weeks', postal_code: 'L6Z 1Y2',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Do you do small jobs? I have a hole in the drywall and two doors that need replacing.'],
          ['agent', 'We do. Can I get your name, address and best number?'],
          ['user', 'Luis Ortega, 13 Dawnridge Trail, 905 555 0163.'],
          ['agent', "Thanks, Luis. I've passed this on, and the office will call you to set up a time."],
        ],
      },
      {
        contact: "Frank O'Neill", ago: 260, secs: 66, outcome: 'faq',
        summary: "Frank O'Neill asked whether his two-level deck needs a permit and who gets it. Explained that the company pulls permits.",
        reason: 'Permit for the deck', service: 'deck', urgency: 'low',
        transcript: [
          ['agent', "Hi Frank, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'About the deck quote: does a two-level deck need a permit, and do I have to get it?'],
          ['agent', 'We pull the permits and book the inspections for you, so you do not have to. The owner can tell you if your design needs one.'],
          ['user', 'Okay, good to know. Thanks.'],
        ],
      },
      {
        contact: 'Hannah Brooks', ago: 150, secs: 124, outcome: 'booked',
        summary: 'Hannah Brooks wants her ensuite bathroom redone. Requested a site visit the day after tomorrow at 8 am.',
        reason: 'Ensuite bathroom renovation', service: 'bathroom', urgency: 'low', preferred_time: 'Early morning', postal_code: 'L6S 6H6',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "We want to redo our ensuite bathroom. Could someone come by early, before I leave for work?"],
          ['agent', 'Of course. Site visits are free. I have 8 am the day after tomorrow. Does that work?'],
          ['user', 'Yes. Hannah Brooks, 57 Trailside Walk.'],
          ['agent', "Thanks, Hannah. I've requested a site visit at 8 am the day after tomorrow. The office will confirm by text."],
        ],
      },
      {
        contact: 'Nadia Rahman', ago: 45, secs: 151, outcome: 'lead',
        summary: 'Nadia Rahman wants a new kitchen and pantry after the holidays, budget about $50,000. Logged as a new lead.',
        reason: 'Kitchen and pantry renovation', service: 'kitchen', urgency: 'low', preferred_time: 'After the holidays', postal_code: 'L6Y 0C5',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hi, we're thinking about redoing our kitchen and adding a pantry. How much does that cost?"],
          ['agent', 'Every kitchen is different, so the owner gives a written quote after a free site visit. Do you have a rough budget in mind?'],
          ['user', 'Around fifty thousand. We want to start after the holidays.'],
          ['agent', 'That helps. Can I get your name, address and best number?'],
          ['user', 'Nadia Rahman, 40 Sky Harbour Drive, 647 555 0162.'],
          ['agent', "Thanks, Nadia. I've passed this on, and the office will call you to book a site visit."],
        ],
      },
    ],
    notes: [
      { contact: 'Alex Morgan', ago: 1000, text: 'Cabinets delivered. Countertop template this week.' },
      { contact: 'Diane Fischer', ago: 300, text: 'Drywall done. Inspection booked.' },
      { contact: 'Rhea Kapoor', ago: 240, text: 'Wants a walk-in shower instead of a tub. Bring tile samples.' },
    ],
  },
};
