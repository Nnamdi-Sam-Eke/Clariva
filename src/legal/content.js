/**
 * Terms of Service and Privacy Policy text.
 *
 * THIS IS A DRAFT, NOT LEGAL ADVICE. It describes what Clariva actually does today, but a qualified
 * lawyer must review it before real users rely on it. Everything still to decide is written in
 * [square brackets]; `placeholdersIn()` lists them, and a test refuses to let LEGAL_IS_DRAFT be
 * switched off while any remain.
 */

/** Set to false only after a lawyer has reviewed the text and every [placeholder] is filled in. */
export const LEGAL_IS_DRAFT = true;

/** Bump when the meaning of either document changes; it is saved with each new account's acceptance. */
export const LEGAL_VERSION = '2026-12-draft';
export const LEGAL_UPDATED = '7 December 2026';

export const COMPANY = '[Company name]';
export const SUPPORT_EMAIL = '[support email address]';
export const GOVERNING_LAW = '[governing law and courts, for example the laws of the Federal Republic of Nigeria]';
export const DATA_REGION = '[Google Cloud region where the data is stored]';

export const LEGAL_PAGES = {
  terms: {
    title: 'Terms of Service',
    intro: `These terms are an agreement between you and ${COMPANY} ("Clariva", "we", "us"). They cover your use of Clariva, a tool for managing rental properties and booking requests.`,
    sections: [
      {
        heading: 'Agreeing to these terms',
        body: [
          'By creating an account or using Clariva you agree to these terms and to our Privacy Policy. If you do not agree, please do not use Clariva.',
          'The offline demo lets you try Clariva without an account. It keeps its data in your browser only and is for trying things out, not for running a real business.',
        ],
      },
      {
        heading: 'Who can use Clariva',
        body: [
          'You must be at least 18 years old and able to enter a binding agreement.',
          'Give accurate information, keep your password private, and confirm your email address when asked. You are responsible for what happens under your account. Tell us at once if you think someone else has used it.',
        ],
      },
      {
        heading: 'Owners, agents, guests and on-site staff',
        body: [
          'Clariva has four kinds of user. Owners list and manage properties. Agents manage properties on behalf of owners and can work with partner agents. Guests browse stays and send booking requests. On-site staff receive and complete jobs such as cleaning and maintenance.',
          'People who work together on a property or booking can see the information they need to do it. Clariva is a tool for that work; we are not a party to any agreement between the people who use it.',
        ],
      },
      {
        heading: 'Bookings and money',
        body: [
          'A booking request is not confirmed until the owner or agent accepts it, except for listings that confirm instantly. Prices shown are estimates until the host confirms them.',
          'Clariva does not take payment, hold deposits, issue refunds or pay anyone out. Guests and hosts settle payment between themselves, outside Clariva. Where Clariva records an amount, it is a record only.',
          'Each listing is priced in Nigerian naira or US dollars, as its host chooses. Clariva never converts between currencies, and totals in different currencies are shown separately.',
          'Cancellation terms are set by each host and shown to the guest before a request is sent. Any refund is a matter between the guest and the host. Fees or commission between owners and agents, including the markup a partner agent adds with the owner’s approval, are arranged between them.',
        ],
      },
      {
        heading: 'Listings, photos and other content',
        body: [
          'You keep ownership of what you put into Clariva, such as listings, photos, messages and reviews. You give us permission to store it, process it and show it to the people it is meant for, so that we can provide the service.',
          'A catalogue link you share can be opened by anyone who has the link, without signing in. It shows your listing details, not guest information.',
          'You are responsible for your content. It must be accurate, lawful, and yours to share, including the right to use any photos you upload.',
        ],
      },
      {
        heading: 'Using Clariva properly',
        body: [
          'Do not use Clariva to break the law, deceive or harass anyone, pretend to be someone else, send spam, upload harmful code, collect other people’s information, or interfere with how the service works.',
          'We may remove content or limit an account that breaks these terms.',
        ],
      },
      {
        heading: 'Ending your use',
        body: [
          'You can stop using Clariva at any time. Settings includes a download of your data. To have your account and data deleted, contact us (see Contact) and see the Privacy Policy.',
          'We may suspend or close an account that seriously or repeatedly breaks these terms, or if we have to by law. [Describe notice and what happens to data when an account is closed.]',
        ],
      },
      {
        heading: 'The service as it is',
        body: [
          'We work to keep Clariva available and accurate, but it is provided “as is”. It may be interrupted, and features may change or be removed. Calendars, prices and availability depend on information people enter, which may be out of date.',
        ],
      },
      {
        heading: 'Our responsibility',
        body: [
          'We are not responsible for stays, properties, payments or the behaviour of the people who use Clariva, or for losses that come from relying on information others entered.',
          'To the extent the law allows, our total responsibility to you for any claim is limited to [amount or basis, to be set with a lawyer]. Nothing in these terms limits responsibility that cannot legally be limited.',
        ],
      },
      {
        heading: 'Changes to these terms',
        body: [
          'We may update these terms. The date at the top shows the latest version. If a change is significant we will tell you in Clariva or by email. Using Clariva after a change means you accept it.',
        ],
      },
      {
        heading: 'Governing law',
        body: [`These terms are governed by ${GOVERNING_LAW}.`],
      },
      {
        heading: 'Contact',
        body: [`Questions about these terms: ${SUPPORT_EMAIL}.`],
      },
    ],
  },

  privacy: {
    title: 'Privacy Policy',
    intro: `This policy explains what personal information Clariva collects, why, who sees it, and the choices you have. ${COMPANY} is responsible for the information described here.`,
    sections: [
      {
        heading: 'What we collect',
        body: [
          'Information you give us:',
          {
            list: [
              'Account: your name, email address and role (owner, agent, guest or on-site staff). Your password is handled by our sign-in provider and is never visible to us.',
              'Profile: a photo, bio, location and, for agents, a headline, service areas, languages and years of experience.',
              'Properties and bookings: listings, photos, prices, house details, reservations (dates, guest, channel, status and amounts recorded), jobs and tasks, reviews and notices.',
              'Messages: chats between guests, owners, agents and on-site staff.',
              'Settings: notification choices, saved listings, default listing settings and your progress in the setup guide.',
            ],
          },
          'Technical information: our service providers may log technical details such as your IP address and device type to keep the service secure and working.',
        ],
      },
      {
        heading: 'How we use it',
        body: [
          'We use your information to run Clariva: to create and secure your account, verify your email, reset passwords, show the right information to the right people, send the notifications you ask for, fix problems and keep the service safe, and meet legal obligations.',
          'We do not sell your personal information and we do not show advertising.',
        ],
      },
      {
        heading: 'Who can see it',
        body: [
          'People you work with: owners, agents, guests and on-site staff who are involved in the same property or booking can see the information they need to do that work, such as names, dates, messages and job details. Agents and owners can also see each other’s public profiles.',
          'Anyone with a link: a catalogue link you share shows your listing details to anyone who has the link. It does not show guest information.',
          'Our service providers: Clariva runs on Google’s Firebase services (sign-in, database, file storage and background functions). They process information for us under their own terms.',
          'Legal requests: we may share information when the law requires it or to protect people’s safety or rights.',
        ],
      },
      {
        heading: 'Where it is stored',
        body: [
          `Your information is stored with Google Cloud in ${DATA_REGION}. It may be processed in other countries. [Describe the safeguards used for transfers outside Nigeria.]`,
        ],
      },
      {
        heading: 'Cookies and browser storage',
        body: [
          'Clariva does not use advertising or tracking cookies. It uses your browser’s storage to keep you signed in, remember your settings, and run the offline demo. In the offline demo, everything you enter stays in your browser on your device only.',
        ],
      },
      {
        heading: 'How long we keep it',
        body: [
          'We keep your information while your account is active. Records of bookings may be kept for as long as they are needed for the people involved or for legal reasons. [State retention periods.]',
        ],
      },
      {
        heading: 'Your choices and rights',
        body: [
          'You can see and update your profile and settings in Clariva, and download a copy of your data from Settings.',
          `To ask for your information to be corrected or deleted, or to object to how it is used, email ${SUPPORT_EMAIL}. [Confirm how and how quickly deletion requests are handled.]`,
          'Depending on where you live, you may have further rights under data protection law, such as the Nigeria Data Protection Act 2023, including the right to complain to the regulator. [Confirm the laws that apply with a lawyer.]',
        ],
      },
      {
        heading: 'Security',
        body: [
          'Information travels over secure connections and access to it is limited by rules about who may read and change it. No system is completely secure, so please use a strong password and keep it private.',
        ],
      },
      {
        heading: 'Children',
        body: ['Clariva is not for anyone under 18, and we do not knowingly collect information from children.'],
      },
      {
        heading: 'Changes to this policy',
        body: ['We may update this policy. The date at the top shows the latest version, and we will tell you in Clariva or by email about significant changes.'],
      },
      {
        heading: 'Contact',
        body: [`Questions about privacy: ${SUPPORT_EMAIL}.`],
      },
    ],
  },
};

/** Every [bracketed] item still to be decided across both documents, plus the settings above. */
export function placeholdersIn(pages = LEGAL_PAGES) {
  const found = new Set();
  const scan = (text) => (String(text).match(/\[[^\]]+\]/g) || []).forEach((item) => found.add(item));
  Object.values(pages).forEach((page) => {
    scan(page.intro);
    page.sections.forEach((section) => section.body.forEach((block) => {
      if (typeof block === 'string') scan(block);
      else block.list.forEach(scan);
    }));
  });
  return [...found];
}
