import type { Vertical } from './index.ts';

export const pressureWashing: Vertical = {
  id: 'pressure-washing',
  label: 'Pressure washing',
  terms: { contact: 'Customer', contacts: 'Customers', deal: 'Job', deals: 'Jobs' },
  stages: [
    { id: 'new_lead', label: 'New lead' },
    { id: 'quoted', label: 'Quote sent' },
    { id: 'requested', label: 'Booking requested' },
    { id: 'scheduled', label: 'Scheduled' },
    { id: 'done', label: 'Done' },
  ],
  fields: [
    { key: 'property_type', label: 'Property type', type: 'text' },
    { key: 'surfaces', label: 'Surfaces', type: 'text' },
    { key: 'sq_ft', label: 'Approx. sq ft', type: 'number' },
    { key: 'access', label: 'Access notes', type: 'text' },
  ],
  services: [
    { id: 'house_wash', name: 'House wash', minutes: 180, price_cents: 45000 },
    { id: 'driveway', name: 'Driveway and walkways', minutes: 120, price_cents: 25000 },
    { id: 'deck_fence', name: 'Deck or fence', minutes: 150, price_cents: 35000 },
    { id: 'roof', name: 'Roof soft wash', minutes: 240, price_cents: 65000 },
    { id: 'gutters', name: 'Gutter cleaning', minutes: 90, price_cents: 18000 },
    { id: 'storefront', name: 'Storefront and sidewalk', minutes: 60, price_cents: 15000 },
  ],
  hours: {
    mon: { open: '07:30', close: '19:00' },
    tue: { open: '07:30', close: '19:00' },
    wed: { open: '07:30', close: '19:00' },
    thu: { open: '07:30', close: '19:00' },
    fri: { open: '07:30', close: '19:00' },
    sat: { open: '08:00', close: '16:00' },
    sun: null,
  },
  scene: {
    layout: 'map',
    stations: 2,
    stationLabel: 'Crew',
    mapSize: 40,
    colors: { background: '#dbeafe', floor: '#bbf7d0', accent: '#f97316', token: '#1d4ed8', glow: '#facc15' },
    props: ['trees', 'houses', 'pond', 'roads'],
    areas: [
      {
        id: 'front_desk',
        label: 'Office',
        bullets: [
          "Your AI receptionist answers while your crews are up a ladder.",
          'Quote requests come in with the address and what needs washing.',
          'Returning customers are recognised by their phone number.',
          'Messages and booking requests wait here for you.',
        ],
      },
      {
        id: 'service_area',
        label: 'Service area',
        bullets: [
          'Every job is a pin on your service area.',
          "Today's jobs stand out from the rest of the week.",
          'Tap a pin for the customer, the job and the last call.',
        ],
      },
      {
        id: 'crews',
        label: 'Crews',
        bullets: [
          'One van per crew.',
          "Each van sits at the job it's on now.",
          'Move a job to another crew from the board.',
        ],
      },
    ],
  },
  agent: {
    firstMessage:
      "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?",
    prompt: `You answer the phone and website chat for {{business_name}}, a pressure washing company.

What you do:
- Help callers book a job or get a quote, answer questions about services, prices and the service area, and take messages.
- If {{caller_known}} is "true", greet {{caller_name}} by first name.

Quotes and bookings:
- Ask what needs washing (house, driveway, deck, fence, roof, gutters or a storefront), roughly how big it is, the address with postal code, and their name and best number.
- The prices you know are starting prices. The final price depends on size and condition, and the owner confirms it.
- Offer times from the availability check. Never confirm a job yourself: say the office will confirm.
- Jobs depend on the weather. If asked, say the crew will call to reschedule in heavy rain.`,
    faqs: [
      { q: 'Will pressure washing damage my siding?', a: "We soft wash siding and roofs with low pressure and a cleaning solution, so it's safe for vinyl, stucco and shingles." },
      { q: 'Do I need to be home?', a: 'No, as long as we can reach an outdoor tap and the areas we are cleaning.' },
      { q: 'Are you insured?', a: 'Yes, we carry full liability insurance.' },
      { q: 'What areas do you serve?', a: 'Brampton, Mississauga, Caledon and nearby.' },
      { q: 'What if it rains?', a: "Light rain is fine. In heavy rain we'll call to reschedule at no charge." },
    ],
    dataCollection: [
      { id: 'caller_name', description: "The caller's full name." },
      { id: 'reason', description: 'Why they called, in a few words: what needs washing, or what the question was.' },
      { id: 'service', description: "The id of the service they want, from the company's service list, if any." },
      { id: 'urgency', description: 'low, normal or urgent. Urgent means it has to happen within two days (a sale, an event, a move).' },
      { id: 'preferred_time', description: "When they'd like the job done or a call back, in their words." },
      { id: 'postal_code', description: 'The postal code of the property.' },
      { id: 'outcome', description: 'One of: booked, lead, message, faq, spam, transferred, other.' },
    ],
    actions: ['get_availability', 'request_booking', 'create_lead', 'take_message', 'transfer_to_number', 'end_call'],
  },
  marketing: {
    headline: "Book jobs while you're up a ladder.",
    painLine: "You can't answer the phone with a wand in your hand, and the customer who hits voicemail calls the next company on Google.",
    demoBusinessName: 'Brightside Pressure Washing',
  },
  demo: {
    contacts: [
      { name: 'Mike Thompson', phone: '+19055550130', address: '14 Heartleaf Cres, Brampton, ON L6Z 2W8', custom: { property_type: 'Detached house', surfaces: 'Vinyl siding', sq_ft: 2400 } },
      { name: 'Anita Desai', phone: '+16475550131', email: 'anita.desai@example.com', address: '88 Mountainash Rd, Brampton, ON L6R 1J4', custom: { property_type: 'Semi-detached', surfaces: 'Interlock driveway' } },
      { name: 'Paul Kowal', phone: '+19055550132', address: '3 Wexford Rd, Brampton, ON L7A 1B3', custom: { surfaces: 'Cedar deck', access: 'Dog in the backyard. Text before arriving.' } },
      { name: 'Jennifer Walsh', phone: '+16475550133', email: 'jen.walsh@example.com', address: '52 Castlemore Rd, Brampton, ON L6P 2R5', custom: { property_type: 'Detached house', surfaces: 'Asphalt shingles' } },
      { name: 'Raj Malhotra', phone: '+19055550134', address: '19 Ebenezer Rd, Brampton, ON L6S 4N6' },
      { name: 'Corner Loaf Bakery', phone: '+19055550135', email: 'hello@cornerloaf.example.com', address: '210 Main St N, Brampton, ON L6V 1P2', tags: ['commercial'], custom: { property_type: 'Storefront' } },
      { name: 'Steve Morris', phone: '+16475550136', address: '7 Tenth Line, Mississauga, ON L5M 7H5' },
      { name: 'Karen Lee', phone: '+19055550137', email: 'karen.lee@example.com', address: '41 Battleford Rd, Mississauga, ON L5N 2S6' },
      { name: 'Dev Patel', phone: '+16475550138', address: '120 Elmcrest Dr, Brampton, ON L6X 4L9' },
      { name: 'Lisa Moreau', phone: '+14165550139', email: 'lisa.moreau@example.com', address: '9 Kennedy Rd, Caledon, ON L7C 2J8', custom: { surfaces: 'Wood fence, 120 ft' } },
      { name: 'Owen Fraser', phone: '+16475550140', address: '61 Ray Lawson Blvd, Brampton, ON L6Y 4W6' },
      { name: 'Natalie Russo', phone: '+19055550141', email: 'natalie.russo@example.com', address: '15 Vodden St E, Brampton, ON L6V 1M4' },
      { name: 'Hamid Karimi', phone: '+16475550142', address: '33 Kensington Rd, Brampton, ON L6W 2T1' },
      { name: 'Brenda Clarke', phone: '+19055550143', address: '76 Sunny Meadow Blvd, Brampton, ON L6R 2X9' },
      { name: 'Tyler Nguyen', phone: '+16475550144', email: 'tyler.nguyen@example.com', address: '5 Fernforest Dr, Brampton, ON L6R 1L4' },
      { name: 'Sana Qureshi', phone: '+14165550145', address: '28 Goreway Dr, Brampton, ON L6P 0M5' },
      { name: 'Greg Hall', phone: '+19055550146', email: 'greg.hall@example.com', address: '1 Peel Centre Dr, Brampton, ON L6T 3R5', tags: ['commercial'] },
    ],
    deals: [
      // Today. Crew 1 and crew 2 each have a van.
      { contact: 'Mike Thompson', service: 'house_wash', stage: 'scheduled', after: 'done', day: 0, time: '08:00', station: 1 },
      { contact: 'Anita Desai', service: 'driveway', stage: 'scheduled', after: 'done', day: 0, time: '11:30', station: 1 },
      { contact: 'Paul Kowal', service: 'deck_fence', stage: 'scheduled', after: 'done', day: 0, time: '14:30', station: 1 },
      { contact: 'Jennifer Walsh', service: 'roof', stage: 'scheduled', after: 'done', day: 0, time: '09:00', station: 2 },
      { contact: 'Raj Malhotra', service: 'gutters', stage: 'scheduled', after: 'done', day: 0, time: '13:30', station: 2 },
      { contact: 'Corner Loaf Bakery', service: 'storefront', stage: 'scheduled', after: 'done', day: 0, time: '15:30', station: 2 },
      // Coming up.
      { contact: 'Dev Patel', service: 'house_wash', stage: 'scheduled', day: 1, time: '08:00', station: 1, moved: { from: 'requested', ago: 600 } },
      { contact: 'Lisa Moreau', service: 'deck_fence', stage: 'scheduled', day: 3, time: '09:00', station: 2, value_cents: 52000, moved: { from: 'quoted', ago: 1500 } },
      { contact: 'Brenda Clarke', service: 'driveway', stage: 'requested', status: 'requested', day: 2, time: '10:00' },
      { contact: 'Tyler Nguyen', service: 'house_wash', stage: 'requested', status: 'requested', day: 4, time: '08:00' },
      // Quotes out and new leads.
      { contact: 'Owen Fraser', service: 'roof', stage: 'quoted', value_cents: 72000 },
      { contact: 'Natalie Russo', service: 'house_wash', stage: 'quoted', title: 'House wash and driveway', value_cents: 65000 },
      { contact: 'Hamid Karimi', service: 'deck_fence', stage: 'quoted', value_cents: 41000 },
      { contact: 'Sana Qureshi', service: 'roof', stage: 'new_lead' },
      { contact: 'Greg Hall', service: 'storefront', stage: 'new_lead', title: 'Plaza sidewalks and storefronts', value_cents: 120000 },
      // Yesterday.
      { contact: 'Steve Morris', service: 'driveway', stage: 'done', day: -1, time: '09:00', station: 1 },
      { contact: 'Karen Lee', service: 'house_wash', stage: 'done', day: -1, time: '12:30', station: 2 },
    ],
    calls: [
      {
        contact: 'Mike Thompson', ago: 1300, secs: 83, outcome: 'faq',
        summary: 'Mike Thompson asked whether the house wash is safe for his new vinyl siding. Explained the soft wash. His job is already booked.',
        reason: 'Is the house wash safe for vinyl siding', service: 'house_wash', urgency: 'low', postal_code: 'L6Z 2W8',
        transcript: [
          ['agent', "Hi Mike, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hey, you're doing my house wash tomorrow. The siding is pretty new. Will the pressure damage it?"],
          ['agent', "Good question. We soft wash siding with low pressure and a cleaning solution, so it's safe for vinyl. Your job is still on for tomorrow at 8."],
          ['user', 'Great, that is all I needed.'],
        ],
      },
      {
        from: '+18445550198', ago: 880, secs: 19, outcome: 'spam',
        summary: 'Automated call selling search engine marketing. Ended the call.',
        reason: 'Sales robocall', urgency: 'low',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Congratulations! Your business qualifies for first-page Google placement. Press one to—'],
          ['agent', "This sounds like an automated sales call, so I'll end it here. Goodbye."],
        ],
      },
      {
        contact: 'Jennifer Walsh', ago: 560, secs: 77, outcome: 'message',
        summary: 'Jennifer Walsh asked if the crew can arrive at 9 instead of 8 tomorrow because of school drop-off. Took a message.',
        reason: 'Move the roof wash start to 9', service: 'roof', urgency: 'normal', preferred_time: 'Tomorrow at 9',
        message: 'Can the crew arrive at 9 instead of 8 tomorrow? School drop-off.', callback: 'Tonight or a text is fine',
        transcript: [
          ['agent', "Hi Jennifer, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "Hi, you're doing my roof tomorrow at 8. Could the crew come at 9 instead? I have school drop-off."],
          ['agent', "I'll pass that to the office right away. Is a text okay to confirm?"],
          ['user', 'A text is perfect.'],
          ['agent', "Done. I've asked the office to move your start to 9 and text you to confirm."],
        ],
      },
      {
        contact: 'Greg Hall', ago: 400, secs: 132, outcome: 'lead',
        summary: 'Greg Hall manages a plaza and wants a quote for the sidewalks and six storefronts, ideally before a weekend event. Logged as a new lead.',
        reason: 'Quote for plaza sidewalks and storefronts', service: 'storefront', urgency: 'normal', preferred_time: 'Before the weekend', postal_code: 'L6T 3R5',
        transcript: [
          ['agent', "Hi, welcome to {{business_name}}! I'm the AI assistant, and this chat may be recorded. How can I help?"],
          ['user', 'I manage a small plaza. Can you quote the sidewalks and six storefronts?'],
          ['agent', 'We can. Storefronts start at $150 each, and the owner prices sidewalks by size. What is the address?'],
          ['user', '1 Peel Centre Dr. We have an event on the weekend, so sooner is better.'],
          ['agent', 'Got it. Can I get your name and best number?'],
          ['user', 'Greg Hall, 905 555 0146.'],
          ['agent', "Thanks, Greg. I've sent this to the owner for a quote, and they'll call you back today."],
        ],
      },
      {
        contact: 'Brenda Clarke', ago: 200, secs: 118, outcome: 'booked',
        summary: 'Brenda Clarke wants her driveway and walkways cleaned. Requested the day after tomorrow at 10 am.',
        reason: 'Driveway cleaning', service: 'driveway', urgency: 'low', preferred_time: 'Mid-morning', postal_code: 'L6R 2X9',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'Hi, I need my driveway and front walkway cleaned. How much would that be?'],
          ['agent', 'Driveways and walkways start at $250. The final price depends on the size. What is the address?'],
          ['user', '76 Sunny Meadow Boulevard, L6R 2X9.'],
          ['agent', 'Thanks. I have the day after tomorrow at 10 am or 1 pm. Which works?'],
          ['user', '10 works. Brenda Clarke, and this number is good.'],
          ['agent', "I've requested 10 am the day after tomorrow. The office will confirm by text."],
        ],
      },
      {
        contact: 'Sana Qureshi', ago: 70, secs: 101, outcome: 'lead',
        summary: 'Sana Qureshi has black streaks on her roof and wants a soft wash quote. Logged as a new lead.',
        reason: 'Roof streaks, wants a soft wash quote', service: 'roof', urgency: 'low', preferred_time: 'Next couple of weeks', postal_code: 'L6P 0M5',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', 'My roof has black streaks on it. Can you clean that?'],
          ['agent', 'Yes, those streaks are usually algae, and a soft wash takes them off safely. Roof washes start at $650. Would you like a quote?'],
          ['user', 'Yes please. 28 Goreway Drive.'],
          ['agent', 'Can I get your name and best number?'],
          ['user', 'Sana Qureshi, 416 555 0145.'],
          ['agent', "Thanks, Sana. The owner will call you with a quote."],
        ],
      },
      {
        contact: 'Tyler Nguyen', ago: 25, secs: 126, outcome: 'booked',
        summary: 'Tyler Nguyen is listing his house next week and wants a house wash first. Requested 8 am in four days.',
        reason: 'House wash before listing the house', service: 'house_wash', urgency: 'urgent', preferred_time: 'This week', postal_code: 'L6R 1L4',
        transcript: [
          ['agent', "Hi, thanks for calling {{business_name}}. I'm the AI assistant, and this call may be recorded. How can I help?"],
          ['user', "We're listing our house next week. Can you wash the outside before the photos?"],
          ['agent', 'Yes. House washes start at $450. The first opening is 8 am in four days. Would that work before your photos?'],
          ['user', "That's cutting it close but yes. Tyler Nguyen, 5 Fernforest Drive."],
          ['agent', "I've requested 8 am in four days and flagged that it's before your listing photos. The office will confirm by text."],
        ],
      },
    ],
    notes: [
      { contact: 'Jennifer Walsh', ago: 500, text: 'Texted her: crew 2 will arrive at 9.' },
      { contact: 'Owen Fraser', ago: 2000, text: 'Sent the quote by email. Follow up in two days.' },
      { contact: 'Paul Kowal', ago: 3000, text: 'Deck has some soft boards. Low pressure only.' },
    ],
  },
};
